import { useState, useRef, useEffect, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import { api, TOKEN_KEY, setUnauthorizedHandler } from './api.js';
import AuthForm from './components/AuthForm.jsx';
import HistorySidebar from './components/HistorySidebar.jsx';
import TableChartViewer from './components/TableChartViewer.jsx';
import AnalyticsModal from './components/AnalyticsModal.jsx';

const WELCOME = {
  sender: 'ai',
  text: 'Hello! Enter a website URL above and click **Scrape**. Then ask me anything about it, or any general question.',
};

const CACHE_LABELS = {
  redis: '⚡ Redis Cache',
  postgres: '🗄️ Neon DB Cache',
  live: '🌐 Live Scrape',
};

export default function App() {
  // ---------- Auth State ----------
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);

  // ---------- History & Collections ----------
  const [sessions, setSessions] = useState([]);
  const [sessionId, setSessionId] = useState(null);
  const [collections, setCollections] = useState([]);
  const [activeCollectionId, setActiveCollectionId] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [historySearch, setHistorySearch] = useState('');

  // ---------- Workspace State ----------
  const [url, setUrl] = useState('https://en.wikipedia.org/wiki/Web_scraping');
  const [page, setPage] = useState(null);
  const [dataTab, setDataTab] = useState('overview'); // 'overview' | 'media' | 'tables'
  const [cacheSource, setCacheSource] = useState(null);
  const [sources, setSources] = useState([]);
  const [scraping, setScraping] = useState(false);
  const [loadingLink, setLoadingLink] = useState(null);
  const [error, setError] = useState('');

  const [messages, setMessages] = useState([WELCOME]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const chatEnd = useRef(null);

  const [chatWidth, setChatWidth] = useState(40);
  const [dragging, setDragging] = useState(false);
  const workspace = useRef(null);

  const fetchCollections = useCallback(async () => {
    try {
      const res = await api.get('/workspace/collections');
      setCollections(res.data.collections || []);
    } catch {
      // ignore
    }
  }, []);

  const fetchSessions = useCallback(async (q = '', colId = activeCollectionId) => {
    try {
      const params = {};
      if (q) params.q = q;
      if (colId) params.collectionId = colId;
      const res = await api.get('/sessions', { params });
      setSessions(res.data.sessions || []);
    } catch {
      // ignore transient errors
    }
  }, [activeCollectionId]);

  const clearAuth = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setUser(null);
    setSessions([]);
    setCollections([]);
    setActiveCollectionId(null);
    setSessionId(null);
    setPage(null);
    setCacheSource(null);
    setSources([]);
    setMessages([WELCOME]);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clearAuth);
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      setAuthChecking(false);
      return;
    }
    api
      .get('/auth/me')
      .then((res) => {
        setUser(res.data.user);
        if (res.data.user?.preferences?.chatWidth) {
          setChatWidth(res.data.user.preferences.chatWidth);
        }
        fetchCollections();
        fetchSessions();
      })
      .catch(() => clearAuth())
      .finally(() => setAuthChecking(false));
  }, [clearAuth, fetchCollections, fetchSessions]);

  useEffect(() => {
    if (!user) return;
    const t = setTimeout(() => fetchSessions(historySearch, activeCollectionId), 220);
    return () => clearTimeout(t);
  }, [historySearch, activeCollectionId, user, fetchSessions]);

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const handleAuth = (loggedInUser) => {
    setUser(loggedInUser);
    if (loggedInUser?.preferences?.chatWidth) {
      setChatWidth(loggedInUser.preferences.chatWidth);
    }
    fetchCollections();
    fetchSessions();
  };

  const logout = async () => {
    await api.post('/auth/logout').catch(() => {});
    clearAuth();
  };

  // ---------- History & Collection Actions ----------
  const startNewSession = () => {
    setSessionId(null);
    setPage(null);
    setDataTab('overview');
    setCacheSource(null);
    setSources([]);
    setMessages([WELCOME]);
    setError('');
  };

  const loadSession = async (id) => {
    setError('');
    try {
      const res = await api.get(`/sessions/${id}`);
      setSessionId(id);
      setPage(res.data.primaryPage);
      setDataTab('overview');
      if (res.data.primaryPage?.url) setUrl(res.data.primaryPage.url);
      setCacheSource('postgres');
      setSources(res.data.sources || []);
      setMessages(res.data.messages?.length ? res.data.messages : [WELCOME]);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    }
  };

  const deleteSession = async (id) => {
    try {
      await api.delete(`/sessions/${id}`);
      if (id === sessionId) startNewSession();
      fetchSessions(historySearch, activeCollectionId);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    }
  };

  const renameSession = async (id, title) => {
    try {
      await api.patch(`/sessions/${id}`, { title });
      fetchSessions(historySearch, activeCollectionId);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    }
  };

  const createCollection = async (name) => {
    try {
      await api.post('/workspace/collections', { name });
      fetchCollections();
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    }
  };

  const assignCollection = async (colId, sid) => {
    try {
      await api.post(`/workspace/collections/${colId}/sessions`, { sessionId: sid });
      fetchSessions(historySearch, activeCollectionId);
      fetchCollections();
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    }
  };

  // ---------- Scraping ----------
  const scrape = async (targetUrl, mode, { forceRefresh = false, targetSessionId = null } = {}) => {
    mode === 'replace' ? setScraping(true) : setLoadingLink(targetUrl);
    setError('');
    try {
      const sid = mode === 'append' ? sessionId : targetSessionId;
      const res = await api.post('/scrape', {
        url: targetUrl,
        mode,
        sessionId: sid,
        forceRefresh,
      });
      setSessionId(res.data.sessionId);
      if (mode === 'replace') {
        setPage(res.data.data);
        setDataTab('overview');
        setCacheSource(res.data.cacheSource);
        if (!targetSessionId) {
          setMessages([WELCOME, { sender: 'ai', text: res.data.statusMessage }]);
        } else {
          setMessages((m) => [...m, { sender: 'ai', text: res.data.statusMessage }]);
        }
      } else {
        setMessages((m) => [...m, { sender: 'ai', text: res.data.statusMessage }]);
      }
      setSources(res.data.sources);
      fetchSessions(historySearch, activeCollectionId);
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
      const res = await api.post('/chat', { message: text, sessionId });
      if (!sessionId && res.data.sessionId) {
        setSessionId(res.data.sessionId);
      }
      setMessages((m) => [
        ...m,
        {
          sender: 'ai',
          text: res.data.reply,
          usedSources: res.data.usedSources,
          citations: res.data.citations || [],
          modelUsed: res.data.modelUsed,
          latencyMs: res.data.latencyMs,
        },
      ]);
      fetchSessions(historySearch, activeCollectionId);
    } catch (err) {
      setMessages((m) => [...m, { sender: 'ai', text: '❌ ' + (err.response?.data?.error || err.message) }]);
    } finally {
      setSending(false);
    }
  };

  const clearChat = async () => {
    if (sessionId) {
      await api.delete(`/sessions/${sessionId}/messages`).catch(() => {});
    }
    setMessages([WELCOME]);
  };

  // ---------- Resizable chat panel ----------
  const saveWidthPref = (w) => {
    api.patch('/auth/preferences', { chatWidth: Math.round(w) }).catch(() => {});
  };

  const onDrag = (e) => {
    if (!dragging) return;
    const box = workspace.current.getBoundingClientRect();
    const percent = ((box.right - e.clientX) / box.width) * 100;
    setChatWidth(Math.min(70, Math.max(20, percent)));
  };

  if (authChecking) {
    return (
      <div className="auth-shell">
        <div className="empty">Loading session…</div>
      </div>
    );
  }

  if (!user) {
    return <AuthForm onAuth={handleAuth} />;
  }

  const totalChunks = sources.reduce((sum, s) => sum + s.chunkCount, 0);
  const images = page?.images || [];
  const tables = page?.tables || [];
  const stats = page && [
    ['Paragraphs', page.stats?.paragraphCount ?? 0],
    ['Headings', page.stats?.headingCount ?? 0],
    ['Images', images.length],
    ['Tables', tables.length],
    ['RAG chunks', totalChunks],
  ];
  const suggestions = ['Summarize this website', 'What are the key topics?', 'Give me 3 interesting facts'];

  return (
    <div className="app">
      {/* ---------- Top bar ---------- */}
      <header className="topbar">
        <button className="btn small" onClick={() => setHistoryOpen((v) => !v)} title="Toggle history">
          {historyOpen ? '◀ History' : '▶ History'}
        </button>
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
        <button className="btn small" onClick={() => setAnalyticsOpen(true)}>
          📊 Analytics
        </button>
        <div className="user-pill">
          <span>@{user.username}</span>
          <button className="btn small" onClick={logout}>
            Logout
          </button>
        </div>
      </header>
      {error && <div className="error">{error}</div>}

      {/* ---------- Workspace: history | data | divider | chat ---------- */}
      <main className={`workspace ${dragging ? 'dragging' : ''}`} ref={workspace} style={{ '--chat-width': `${chatWidth}%` }}>
        <HistorySidebar
          open={historyOpen}
          sessions={sessions}
          activeSessionId={sessionId}
          collections={collections}
          activeCollectionId={activeCollectionId}
          onCollectionFilter={setActiveCollectionId}
          onCreateCollection={createCollection}
          onAssignCollection={assignCollection}
          search={historySearch}
          onSearchChange={setHistorySearch}
          onSelect={loadSession}
          onNew={startNewSession}
          onDelete={deleteSession}
          onRename={renameSession}
        />

        <section className="panel data-panel">
          {!page ? (
            <div className="empty">
              <div className="empty-icon">🔍</div>
              <p>No website scraped yet</p>
              <small>Enter a URL above or pick a session from History</small>
            </div>
          ) : (
            <div className="scroll">
              <div className="page-header-row">
                <h2>{page.title}</h2>
                <div className="cache-controls">
                  {cacheSource && <span className={`cache-badge ${cacheSource}`}>{CACHE_LABELS[cacheSource]}</span>}
                  <button
                    className="btn small"
                    disabled={scraping}
                    onClick={() => scrape(page.url, 'replace', { forceRefresh: true, targetSessionId: sessionId })}
                    title="Bypass cache and re-scrape live page"
                  >
                    ↻ Re-scrape
                  </button>
                </div>
              </div>
              <a href={page.url} target="_blank" rel="noreferrer" className="page-url">
                {page.url}
              </a>
              {page.metaDescription && <p className="meta">{page.metaDescription}</p>}

              <div className="data-tabs">
                <button className={`data-tab ${dataTab === 'overview' ? 'active' : ''}`} onClick={() => setDataTab('overview')}>
                  Overview
                </button>
                <button className={`data-tab ${dataTab === 'media' ? 'active' : ''}`} onClick={() => setDataTab('media')}>
                  Media & SVGs ({images.length})
                </button>
                <button className={`data-tab ${dataTab === 'tables' ? 'active' : ''}`} onClick={() => setDataTab('tables')}>
                  Tables & Graphs ({tables.length})
                </button>
              </div>

              {dataTab === 'overview' && (
                <>
                  <div className="stats">
                    {stats.map(([label, value]) => (
                      <div className="stat" key={label}>
                        <b>{value}</b>
                        <span>{label}</span>
                      </div>
                    ))}
                  </div>

                  <h3>Headings</h3>
                  {(page.headings || []).map((h, i) => (
                    <div className="heading-row" key={i}>
                      <span className="tag">{h.tag}</span> {h.text}
                    </div>
                  ))}

                  <h3>Paragraphs</h3>
                  {(page.paragraphs || []).slice(0, 6).map((p, i) => (
                    <p className="paragraph" key={i}>
                      {p}
                    </p>
                  ))}

                  <h3>Links</h3>
                  {(page.links || []).map((link) => {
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
                </>
              )}

              {dataTab === 'media' && (
                images.length === 0 ? (
                  <div className="empty-sub">No images or SVG charts extracted from this page.</div>
                ) : (
                  <div className="media-grid">
                    {images.map((img, i) => (
                      <div className="media-card" key={img.id || i}>
                        {img.mediaType === 'svg_chart' && img.svgMarkup ? (
                          <img
                            className="media-img"
                            src={`data:image/svg+xml;utf8,${encodeURIComponent(img.svgMarkup)}`}
                            alt={img.altText}
                          />
                        ) : (
                          <img
                            className="media-img"
                            src={img.imageUrl}
                            alt={img.altText}
                            loading="lazy"
                            onError={(e) => { e.currentTarget.style.display = 'none'; }}
                          />
                        )}
                        <div className="media-meta">
                          {img.isHero && <span className="tag">HERO</span>}
                          {img.mediaType === 'svg_chart' && <span className="tag">SVG CHART</span>}
                          <span className="media-alt" title={img.altText}>{img.altText}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}

              {dataTab === 'tables' && <TableChartViewer tables={tables} />}
            </div>
          )}
        </section>

        <div
          className="divider"
          title="Drag to resize (double-click to reset)"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging(true);
          }}
          onPointerMove={onDrag}
          onPointerUp={() => {
            if (dragging) saveWidthPref(chatWidth);
            setDragging(false);
          }}
          onDoubleClick={() => {
            setChatWidth(40);
            saveWidthPref(40);
          }}
        />

        <section className="panel chat-panel">
          <div className="chat-header">
            💬 AI Chatbot
            <button className="btn small" onClick={clearChat}>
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

      <AnalyticsModal
        open={analyticsOpen}
        user={user}
        onUserUpdate={setUser}
        onClose={() => setAnalyticsOpen(false)}
      />
    </div>
  );
}
