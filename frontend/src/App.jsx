import { useState, useRef, useEffect, useCallback } from 'react';
import { api } from './services/api.js';
import { useApp } from './context/AppContext.jsx';
import AuthForm from './components/auth/AuthForm.jsx';
import HistorySidebar from './components/sidebar/HistorySidebar.jsx';
import ScrapedDataPanel from './components/workspace/ScrapedDataPanel.jsx';
import ChatPanel from './components/workspace/ChatPanel.jsx';
import AnalyticsModal from './components/analytics/AnalyticsModal.jsx';

const CHAT_CACHE_KEY = 'webscraper_last_chat';
const WELCOME = {
  sender: 'ai',
  text: 'Hello! Enter a website URL above and click **Scrape**. Then ask me anything about it, or any general question.',
};

function readCachedChat() {
  try {
    const raw = JSON.parse(localStorage.getItem(CHAT_CACHE_KEY) || 'null');
    return Array.isArray(raw) && raw.length ? raw : [WELCOME];
  } catch {
    return [WELCOME];
  }
}

export default function App() {
  const {
    user,
    setUser,
    authChecking,
    theme,
    toggleTheme,
    urlHistory,
    addUrlHistory,
    clearUrlHistory,
    clearAuth,
  } = useApp();

  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [sessionId, setSessionId] = useState(null);
  const [collections, setCollections] = useState([]);
  const [activeCollectionId, setActiveCollectionId] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [historySearch, setHistorySearch] = useState('');

  const [url, setUrl] = useState('https://en.wikipedia.org/wiki/Web_scraping');
  const [page, setPage] = useState(null);
  const [cacheSource, setCacheSource] = useState(null);
  const [sources, setSources] = useState([]);
  const [scraping, setScraping] = useState(false);
  const [loadingLink, setLoadingLink] = useState(null);
  const [error, setError] = useState('');

  const [messages, setMessages] = useState(readCachedChat);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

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
      // ignore
    }
  }, [activeCollectionId]);

  useEffect(() => {
    if (!user) return;
    if (user.preferences?.chatWidth) setChatWidth(user.preferences.chatWidth);
    fetchCollections();
    fetchSessions();
  }, [user, fetchCollections, fetchSessions]);

  useEffect(() => {
    if (!user) return;
    const t = setTimeout(() => fetchSessions(historySearch, activeCollectionId), 220);
    return () => clearTimeout(t);
  }, [historySearch, activeCollectionId, user, fetchSessions]);

  useEffect(() => {
    localStorage.setItem(CHAT_CACHE_KEY, JSON.stringify(messages.slice(-40)));
  }, [messages]);

  const handleAuth = (loggedInUser) => {
    setUser(loggedInUser);
  };

  const logout = async () => {
    await api.post('/auth/logout').catch(() => {});
    localStorage.removeItem(CHAT_CACHE_KEY);
    setSessions([]);
    setCollections([]);
    setActiveCollectionId(null);
    setSessionId(null);
    setPage(null);
    setCacheSource(null);
    setSources([]);
    setMessages([WELCOME]);
    clearAuth();
  };

  const startNewSession = () => {
    setSessionId(null);
    setPage(null);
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

  const validateUrlInput = (raw) => {
    try {
      const parsed = new URL(String(raw || '').trim());
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        return 'URL must start with http:// or https://';
      }
      return '';
    } catch {
      return 'Please enter a valid website URL (e.g. https://example.com).';
    }
  };

  const scrape = async (targetUrl, mode, { forceRefresh = false, targetSessionId = null } = {}) => {
    const validationErr = validateUrlInput(targetUrl);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    mode === 'replace' ? setScraping(true) : setLoadingLink(targetUrl);
    setError('');
    try {
      const sid = mode === 'append' ? sessionId : targetSessionId;
      const res = await api.post('/scrape', {
        url: targetUrl.trim(),
        mode,
        sessionId: sid,
        forceRefresh,
      });
      addUrlHistory(targetUrl.trim());
      setSessionId(res.data.sessionId);
      if (mode === 'replace') {
        setPage(res.data.data);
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

  const send = async (text) => {
    if (!text.trim() || sending) return;
    setMessages((m) => [...m, { sender: 'user', text }]);
    setInput('');
    setSending(true);
    try {
      const res = await api.post('/chat', { message: text, sessionId });
      if (!sessionId && res.data.sessionId) setSessionId(res.data.sessionId);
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
        <div className="empty">
          <div className="spinner" />
          <p>Loading session…</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthForm onAuth={handleAuth} />;
  }

  return (
    <div className="app">
      <header className="topbar">
        <button className="btn small" onClick={() => setHistoryOpen((v) => !v)} title="Toggle history">
          {historyOpen ? '◀ History' : '▶ History'}
        </button>
        <h1>🌐 WebScraper <span>AI</span></h1>
        <form
          className="url-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            scrape(url, 'replace');
          }}
        >
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com"
          />
          <button className="btn primary" disabled={scraping}>
            {scraping ? 'Scraping…' : 'Scrape'}
          </button>
        </form>
        <button className="btn small" onClick={() => setAnalyticsOpen(true)}>
          📊 Analytics
        </button>
        <button className="btn small" onClick={toggleTheme} title="Toggle dark/light mode">
          {theme === 'dark' ? '☀️ Light' : '🌙 Dark'}
        </button>
        <div className="user-pill">
          <span>@{user.username}</span>
          <button className="btn small" onClick={logout}>
            Logout
          </button>
        </div>
      </header>

      {urlHistory.length > 0 && (
        <div className="url-history-bar">
          <span className="uh-label">Recent URLs:</span>
          {urlHistory.map((item) => (
            <button
              key={item}
              type="button"
              className="uh-chip"
              title={item}
              onClick={() => {
                setUrl(item);
                scrape(item, 'replace');
              }}
            >
              {item.replace(/^https?:\/\//, '').slice(0, 34)}
            </button>
          ))}
          <button type="button" className="uh-clear" onClick={clearUrlHistory}>
            Clear
          </button>
        </div>
      )}

      {error && <div className="error">{error}</div>}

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

        <ScrapedDataPanel
          key={page?.normalizedUrl || 'empty'}
          page={page}
          cacheSource={cacheSource}
          sources={sources}
          scraping={scraping}
          loadingLink={loadingLink}
          onForceRefresh={() => scrape(page.url, 'replace', { forceRefresh: true, targetSessionId: sessionId })}
          onAppendLink={(href) => scrape(href, 'append')}
        />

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

        <ChatPanel
          messages={messages}
          input={input}
          sending={sending}
          hasPage={Boolean(page)}
          onInputChange={setInput}
          onSend={send}
          onClearChat={clearChat}
        />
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
