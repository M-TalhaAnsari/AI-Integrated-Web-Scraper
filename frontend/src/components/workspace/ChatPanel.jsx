import { useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';

const SUGGESTIONS = ['Summarize this website', 'What are the key topics?', 'Give me 3 interesting facts'];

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

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  return (
    <section className="panel chat-panel">
      <div className="chat-header">
        💬 AI Chatbot
        <button className="btn small" onClick={onClearChat}>
          Clear chat
        </button>
      </div>

      <div className="messages">
        {messages.map((m, i) => (
          <div key={i} className={`bubble ${m.sender}`}>
            <ReactMarkdown>{m.text}</ReactMarkdown>
            {(m.usedSources || m.modelUsed) && (
              <div className="badge">
                {m.usedSources && '📚 Used scraped data'}
                {m.usedSources && m.modelUsed && ' · '}
                {m.modelUsed && `${m.modelUsed}${m.latencyMs ? ` (${m.latencyMs}ms)` : ''}`}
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

      {hasPage && (
        <div className="chips">
          {SUGGESTIONS.map((s) => (
            <button key={s} className="chip" onClick={() => onSend(s)}>
              {s}
            </button>
          ))}
        </div>
      )}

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
