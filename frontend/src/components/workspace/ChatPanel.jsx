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

export default function ChatPanel({
  messages,
  input,
  sending,
  hasPage,
  onInputChange,
  onSend,
  onClearChat,
}) {
  const chatEnd = useRef(null);
  const [copiedIdx, setCopiedIdx] = useState(null);

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const copyMessage = async (text, idx) => {
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx((curr) => (curr === idx ? null : curr)), 1600);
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
            <ReactMarkdown>{m.text}</ReactMarkdown>
            {m.sender === 'ai' && (
              <div className="bubble-footer">
                {(m.usedSources || m.modelUsed) ? (
                  <div className="badge">
                    {m.usedSources && '📚 Used scraped data'}
                    {m.usedSources && m.modelUsed && ' · '}
                    {m.modelUsed && `${m.modelUsed}${m.latencyMs ? ` (${m.latencyMs}ms)` : ''}`}
                  </div>
                ) : <span />}
                <button
                  type="button"
                  className="bubble-copy-btn"
                  onClick={() => copyMessage(m.text, i)}
                  title="Copy response"
                >
                  {copiedIdx === i ? '✓ Copied' : 'Copy'}
                </button>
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

      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          onSend(input);
        }}
      >
        <input
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          placeholder="Ask about the website or anything else…"
          disabled={sending}
        />
        <button className="btn primary" disabled={sending || !input.trim()}>
          Send
        </button>
      </form>
    </section>
  );
}
