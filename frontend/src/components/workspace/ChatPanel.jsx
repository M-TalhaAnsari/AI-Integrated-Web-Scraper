import { useRef, useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';

const PAGE_SUGGESTIONS = [
  'Summarize this website',
  'What are the key topics?',
  'Give me 3 interesting facts',
  'Extract key takeaways as bullets',
];

const GENERAL_SUGGESTIONS = [
  'How does WebScraper extract tables?',
  'What formats can I export?',
];

function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const maxDim = 1024;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export default function ChatPanel({
  messages,
  input,
  sending,
  hasPage,
  onInputChange,
  onSend,
  onStopChat,
  onClearChat,
}) {
  const chatEnd = useRef(null);
  const fileInputRef = useRef(null);
  const recognitionRef = useRef(null);
  const inputRef = useRef(input);
  inputRef.current = input;

  const [copiedIdx, setCopiedIdx] = useState(null);
  const [speakingIdx, setSpeakingIdx] = useState(null);
  const [attachedImage, setAttachedImage] = useState(null);
  const [listening, setListening] = useState(false);
  const [mediaNotice, setMediaNotice] = useState('');

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => () => {
    recognitionRef.current?.stop();
    window.speechSynthesis?.cancel();
  }, []);

  const copyMessage = async (text, idx) => {
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx((curr) => (curr === idx ? null : curr)), 1600);
  };

  const toggleSpeak = (text, idx) => {
    if (!window.speechSynthesis) {
      setMediaNotice('Text-to-speech is not supported in this browser.');
      return;
    }
    if (speakingIdx === idx) {
      window.speechSynthesis.cancel();
      setSpeakingIdx(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text.replace(/[*_`#>-]/g, ' '));
    utter.onend = () => setSpeakingIdx(null);
    utter.onerror = () => setSpeakingIdx(null);
    setSpeakingIdx(idx);
    window.speechSynthesis.speak(utter);
  };

  const handleImagePick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMediaNotice('');
    try {
      const dataUrl = await compressImageFile(file);
      setAttachedImage(dataUrl);
    } catch (err) {
      setMediaNotice(err.message);
    }
  };

  const toggleVoiceInput = () => {
    setMediaNotice('');
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setMediaNotice('Voice input requires Chrome, Edge, or Safari.');
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        const prefix = inputRef.current.trim();
        onInputChange(prefix ? `${prefix} ${transcript}` : transcript);
      }
    };
    rec.onerror = (event) => {
      setListening(false);
      if (event.error !== 'aborted') {
        setMediaNotice(`Mic error: ${event.error}`);
      }
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const submitChat = (e) => {
    e.preventDefault();
    if ((!input.trim() && !attachedImage) || sending) return;
    const imgToSend = attachedImage;
    setAttachedImage(null);
    onSend(input, imgToSend);
  };

  const suggestions = hasPage ? PAGE_SUGGESTIONS : GENERAL_SUGGESTIONS;

  return (
    <section className="panel chat-panel">
      <div className="chat-header">
        <div className="chat-header-title">
          <span>💬 AI Chatbot</span>
          <span className="chat-count-badge">{messages.length}</span>
        </div>
        <button
          type="button"
          className="btn small"
          onClick={onClearChat}
          disabled={sending || messages.length <= 1}
          title="Clear conversation history"
        >
          🗑 Clear chat
        </button>
      </div>

      <div className="messages">
        {messages.map((m, i) => (
          <div key={i} className={`bubble ${m.sender}`}>
            {m.image && (
              <img src={m.image} alt="Uploaded attachment" className="chat-bubble-img" />
            )}
            <ReactMarkdown>{m.text}</ReactMarkdown>
            {m.sender === 'ai' && (
              <div className="bubble-footer">
                {m.usedSources ? (
                  <div className="badge">📚 Based on scraped page</div>
                ) : <span />}
                <div className="bubble-actions">
                  <button
                    type="button"
                    className="bubble-copy-btn"
                    onClick={() => toggleSpeak(m.text, i)}
                    title={speakingIdx === i ? 'Stop reading' : 'Read aloud (free browser voice)'}
                  >
                    {speakingIdx === i ? '⏹ Stop' : '🔊'}
                  </button>
                  <button
                    type="button"
                    className="bubble-copy-btn"
                    onClick={() => copyMessage(m.text, i)}
                    title="Copy response"
                  >
                    {copiedIdx === i ? '✓ Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            )}
            {m.citations?.length > 0 && (
              <details className="citations">
                <summary>View {m.citations.length} cited chunk{m.citations.length > 1 ? 's' : ''}</summary>
                {m.citations.map((c) => (
                  <div className="citation-item" key={c.id}>
                    <a href={c.url} target="_blank" rel="noreferrer">{c.title}</a>
                    <p>{c.snippet}</p>
                  </div>
                ))}
              </details>
            )}
          </div>
        ))}
        {sending && (
          <div className="bubble ai typing">
            <span className="typing-dots" aria-label="AI is typing">
              <i /><i /><i />
            </span>
          </div>
        )}
        <div ref={chatEnd} />
      </div>

      <div className="chips">
        {suggestions.map((s) => (
          <button
            key={s}
            type="button"
            className="chip"
            disabled={sending}
            onClick={() => onSend(s)}
          >
            {s}
          </button>
        ))}
      </div>

      {mediaNotice && <div className="chat-media-notice">{mediaNotice}</div>}

      {attachedImage && (
        <div className="chat-img-preview">
          <img src={attachedImage} alt="Attachment preview" />
          <span>Image ready (Gemini free vision)</span>
          <button
            type="button"
            className="btn small"
            onClick={() => setAttachedImage(null)}
            title="Remove image"
          >
            ✕
          </button>
        </div>
      )}

      <form className="chat-input" onSubmit={submitChat}>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          hidden
          onChange={handleImagePick}
        />
        <button
          type="button"
          className="btn small chat-tool-btn"
          disabled={sending}
          onClick={() => fileInputRef.current?.click()}
          title="Attach picture (free via Gemini Vision)"
          aria-label="Attach picture"
        >
          🖼️
        </button>
        <button
          type="button"
          className={`btn small chat-tool-btn ${listening ? 'is-recording' : ''}`}
          disabled={sending}
          onClick={toggleVoiceInput}
          title={listening ? 'Stop voice recording' : 'Speak your question (free browser Speech-to-Text)'}
          aria-label={listening ? 'Stop voice recording' : 'Voice input'}
        >
          {listening ? '⏹' : '🎤'}
        </button>
        <input
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          placeholder={listening ? 'Listening… speak now' : 'Ask, attach a picture, or use voice…'}
          disabled={sending}
        />
        {sending ? (
          <button
            type="button"
            className="btn stop-btn"
            onClick={onStopChat}
            title="Stop generating response"
          >
            ⏹ Stop
          </button>
        ) : (
          <button className="btn primary" disabled={!input.trim() && !attachedImage}>
            Send
          </button>
        )}
      </form>
    </section>
  );
}
