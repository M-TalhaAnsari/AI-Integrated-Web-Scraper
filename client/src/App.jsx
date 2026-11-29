import { useState, useRef, useEffect } from 'react';
import axios from 'axios';
import ReactMarkdown from 'react-markdown';

const API = 'http://localhost:5000/api';
const WELCOME = {
  sender: 'ai',
  text: 'Hello! Enter a website URL above and click **Scrape**. Then ask me anything about it, or any general question.',
};

export default function App() {
  // ---------- State ----------
  const [url, setUrl] = useState('https://en.wikipedia.org/wiki/Web_scraping');
  const [page, setPage] = useState(null);       // data of the scraped page
  const [sources, setSources] = useState([]);   // all pages the chatbot knows
  const [scraping, setScraping] = useState(false);
  const [loadingLink, setLoadingLink] = useState(null);
  const [error, setError] = useState('');

  const [messages, setMessages] = useState([WELCOME]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const chatEnd = useRef(null);

  const [chatWidth, setChatWidth] = useState(40); // chat panel width in %
  const [dragging, setDragging] = useState(false);
  const workspace = useRef(null);

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  // ---------- Scraping ----------
  // mode "replace" = new website, mode "append" = add a link to the chatbot's knowledge
  const scrape = async (targetUrl, mode) => {
    mode === 'replace' ? setScraping(true) : setLoadingLink(targetUrl);
    setError('');
    try {
      const res = await axios.post(`${API}/scrape`, { url: targetUrl, mode });
      if (mode === 'replace') setPage(res.data.data);
      setSources(res.data.sources);
      const note = mode === 'replace' ? 'Scraped' : 'Added';
      setMessages((m) => [...m, { sender: 'ai', text: `✅ **${note}:** ${res.data.data.title}\n\n${targetUrl}` }]);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setScraping(false);
      setLoadingLink(null);
    }
  };

  // ---------- Chat ----------
  const send = async (text) => {
    if (!text.trim() || sending) return;
    setMessages((m) => [...m, { sender: 'user', text }]);
    setInput('');
    setSending(true);
    try {
      const res = await axios.post(`${API}/chat`, { message: text });
      setMessages((m) => [...m, { sender: 'ai', text: res.data.reply, usedSources: res.data.usedSources }]);
    } catch (err) {
      setMessages((m) => [...m, { sender: 'ai', text: '❌ ' + (err.response?.data?.error || err.message) }]);
    } finally {
      setSending(false);
    }
  };

  const resetAll = async () => {
    await axios.post(`${API}/reset`);
    setPage(null);
    setSources([]);
    setMessages([WELCOME]);
  };

  // ---------- Resizable chat panel ----------
  // The divider "captures" the mouse/finger, so dragging keeps working even outside it
  const onDrag = (e) => {
    if (!dragging) return;
    const box = workspace.current.getBoundingClientRect();
    const percent = ((box.right - e.clientX) / box.width) * 100;
    setChatWidth(Math.min(70, Math.max(20, percent)));
  };

  const totalChunks = sources.reduce((sum, s) => sum + s.chunkCount, 0);
  const stats = page && [
    ['Paragraphs', page.stats.paragraphCount],
    ['Headings', page.stats.headingCount],
    ['Links', page.stats.linkCount],
    ['Words', page.stats.totalWords],
    ['RAG chunks', totalChunks],
  ];
  const suggestions = ['Summarize this website', 'What are the key topics?', 'Give me 3 interesting facts'];

  return (
    <div className="app">
      {/* ---------- Top bar ---------- */}
      <header className="topbar">
        <h1>🌐 WebScraper <span>AI</span></h1>
        <form
          className="url-form"
          onSubmit={(e) => {
            e.preventDefault();
            scrape(url, 'replace');
          }}
        >
          <input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com" />
          <button className="btn primary" disabled={scraping}>
            {scraping ? 'Scraping…' : 'Scrape'}
          </button>
        </form>
        {sources.length > 0 && (
          <button className="btn" onClick={resetAll}>
            Reset
          </button>
        )}
      </header>
      {error && <div className="error">{error}</div>}

      {/* ---------- Workspace: data | divider | chat ---------- */}
      <main className={`workspace ${dragging ? 'dragging' : ''}`} ref={workspace} style={{ '--chat-width': `${chatWidth}%` }}>
        {/* LEFT: scraped data */}
        <section className="panel data-panel">
          {!page ? (
            <div className="empty">
              <div className="empty-icon">🔍</div>
              <p>No website scraped yet</p>
              <small>Enter a URL above and click Scrape</small>
            </div>
          ) : (
            <div className="scroll">
              <h2>{page.title}</h2>
              <a href={page.url} target="_blank" rel="noreferrer" className="page-url">
                {page.url}
              </a>
              {page.metaDescription && <p className="meta">{page.metaDescription}</p>}

              <div className="stats">
                {stats.map(([label, value]) => (
                  <div className="stat" key={label}>
                    <b>{value}</b>
                    <span>{label}</span>
                  </div>
                ))}
              </div>

              <h3>Headings</h3>
              {page.headings.map((h, i) => (
                <div className="heading-row" key={i}>
                  <span className="tag">{h.tag}</span> {h.text}
                </div>
              ))}

              <h3>Paragraphs</h3>
              {page.paragraphs.slice(0, 6).map((p, i) => (
                <p className="paragraph" key={i}>
                  {p}
                </p>
              ))}

              <h3>Links</h3>
              {page.links.map((link) => {
                const added = sources.some((s) => s.url === link.href);
                return (
                  <div className="link-row" key={link.href}>
                    <a href={link.href} target="_blank" rel="noreferrer" title={link.href}>
                      {link.text}
                    </a>
                    <button className="btn small" disabled={added || loadingLink !== null} onClick={() => scrape(link.href, 'append')}>
                      {added ? '✓ Added' : loadingLink === link.href ? 'Adding…' : '+ Add to chat'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* DIVIDER: drag to resize the chat */}
        <div
          className="divider"
          title="Drag to resize (double-click to reset)"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging(true);
          }}
          onPointerMove={onDrag}
          onPointerUp={() => setDragging(false)}
          onDoubleClick={() => setChatWidth(40)}
        />

        {/* RIGHT: chatbot */}
        <section className="panel chat-panel">
          <div className="chat-header">
            💬 AI Chatbot
            <button className="btn small" onClick={() => setMessages([WELCOME])}>
              Clear chat
            </button>
          </div>

          <div className="messages">
            {messages.map((m, i) => (
              <div key={i} className={`bubble ${m.sender}`}>
                <ReactMarkdown>{m.text}</ReactMarkdown>
                {m.usedSources && <div className="badge">📚 Used scraped data</div>}
              </div>
            ))}
            {sending && <div className="bubble ai typing">Thinking…</div>}
            <div ref={chatEnd} />
          </div>

          {page && (
            <div className="chips">
              {suggestions.map((s) => (
                <button key={s} className="chip" onClick={() => send(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}

          <form
            className="chat-input"
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
          >
            <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about the website or anything else…" disabled={sending} />
            <button className="btn primary" disabled={sending || !input.trim()}>
              Send
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}