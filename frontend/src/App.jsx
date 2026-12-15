import { useState, useRef, useEffect, useCallback } from 'react';
import { api } from './services/api.js';
import { useApp } from './context/AppContext.jsx';
import BrandLogo from './components/common/BrandLogo.jsx';
import Footer from './components/common/Footer.jsx';
import SeoInspectorModal from './components/common/SeoInspectorModal.jsx';
import LandingPage from './components/landing/LandingPage.jsx';
import PlanModal from './components/landing/PlanModal.jsx';
import AuthForm from './components/auth/AuthForm.jsx';
import ScrapedDataPanel from './components/workspace/ScrapedDataPanel.jsx';
import ChatPanel from './components/workspace/ChatPanel.jsx';
import HistoryAnalyticsPage from './components/pages/HistoryAnalyticsPage.jsx';
import SettingsPage from './components/pages/SettingsPage.jsx';

const WELCOME = {
  sender: 'ai',
  text: 'Hello! Enter a website URL above and click **Scrape**. Then ask me anything about it, or any general question.',
};

export default function App() {
  const {
    user,
    setUser,
    refreshProfile,
    authChecking,
    theme,
    toggleTheme,
    urlHistory,
    addUrlHistory,
    clearUrlHistory,
    clearAuth,
  } = useApp();

  const [authScreen, setAuthScreen] = useState(null);
  const [activePage, setActivePage] = useState('workspace');
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [seoOpen, setSeoOpen] = useState(false);
  const [planModal, setPlanModal] = useState(null);
  const [toast, setToast] = useState('');
  const urlInputRef = useRef(null);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2800);
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setConfirmLogout(false);
        setSeoOpen(false);
        setPlanModal(null);
      } else if (e.key === '/' && activePage === 'workspace' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        urlInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activePage]);

  const [sessions, setSessions] = useState([]);
  const [sessionId, setSessionId] = useState(null);
  const [collections, setCollections] = useState([]);
  const [activeCollectionId, setActiveCollectionId] = useState(null);
  const [historySearch, setHistorySearch] = useState('');

  const [url, setUrl] = useState('https://en.wikipedia.org/wiki/Web_scraping');
  const [page, setPage] = useState(null);
  const [highlightQuery, setHighlightQuery] = useState('');
  const [cacheSource, setCacheSource] = useState(null);
  const [sources, setSources] = useState([]);
  const [scraping, setScraping] = useState(false);
  const [loadingLink, setLoadingLink] = useState(null);
  const [error, setError] = useState('');

  const [messages, setMessages] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('webscraper_last_chat') || 'null');
      return Array.isArray(saved) && saved.length > 0 ? saved : [WELCOME];
    } catch {
      return [WELCOME];
    }
  });
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const [chatWidth, setChatWidth] = useState(() => {
    const saved = Number(localStorage.getItem('webscraper_chat_width'));
    return saved >= 20 && saved <= 70 ? saved : 40;
  });
  const [chatCollapsed, setChatCollapsed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const workspace = useRef(null);
  const scrapeAbortRef = useRef(null);
  const chatAbortRef = useRef(null);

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
    try {
      localStorage.setItem('webscraper_last_chat', JSON.stringify(messages.slice(-30)));
    } catch {
      // ignore quota errors
    }
  }, [messages]);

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

  const performLogout = async () => {
    setConfirmLogout(false);
    await api.post('/auth/logout').catch(() => {});
    setSessions([]);
    setCollections([]);
    setActiveCollectionId(null);
    setSessionId(null);
    setPage(null);
    setCacheSource(null);
    setSources([]);
    setMessages([WELCOME]);
    setAuthScreen(null);
    clearAuth();
  };

  const loadSession = async (id, searchHighlight = '') => {
    setError('');
    try {
      const res = await api.get(`/sessions/${id}`);
      setSessionId(id);
      setPage(res.data.primaryPage);
      setHighlightQuery(searchHighlight);
      if (res.data.primaryPage?.url) setUrl(res.data.primaryPage.url);
      setCacheSource('postgres');
      setSources(res.data.sources || []);
      setMessages(res.data.messages?.length ? res.data.messages : [WELCOME]);
      setActivePage('workspace');
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    }
  };

  const deleteSession = async (id) => {
    try {
      await api.delete(`/sessions/${id}`);
      if (id === sessionId) {
        setSessionId(null);
        setPage(null);
        setSources([]);
        setMessages([WELCOME]);
      }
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
    const controller = new AbortController();
    scrapeAbortRef.current = controller;
    try {
      const sid = mode === 'append' ? sessionId : targetSessionId;
      const res = await api.post(
        '/scrape',
        {
          url: targetUrl.trim(),
          mode,
          sessionId: sid,
          forceRefresh,
        },
        { signal: controller.signal }
      );
      setSessionId(res.data.sessionId);
      if (mode === 'replace') {
        setPage(res.data.data);
        setHighlightQuery('');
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
      addUrlHistory(targetUrl.trim());
      fetchSessions(historySearch, activeCollectionId);
      refreshProfile().catch(() => {});
      showToast(mode === 'replace' ? `Loaded: ${res.data.data.title}` : 'Page added to workspace');
    } catch (err) {
      if (err.name === 'CanceledError' || err.code === 'ERR_CANCELED') {
        showToast('Scrape stopped');
      } else {
        setError(err.response?.data?.error || err.message);
      }
    } finally {
      if (scrapeAbortRef.current === controller) scrapeAbortRef.current = null;
      setScraping(false);
      setLoadingLink(null);
    }
  };

  const stopScrape = () => {
    scrapeAbortRef.current?.abort();
  };

  const send = async (text, image = null) => {
    const cleanText = String(text || '').trim();
    if ((!cleanText && !image) || sending) return;
    setMessages((m) => [...m, { sender: 'user', text: cleanText || 'Analyze this image', image }]);
    setInput('');
    setSending(true);
    const controller = new AbortController();
    chatAbortRef.current = controller;
    try {
      const res = await api.post(
        '/chat',
        { message: cleanText, sessionId, image },
        { signal: controller.signal }
      );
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
      if (err.name === 'CanceledError' || err.code === 'ERR_CANCELED') {
        setMessages((m) => [...m, { sender: 'ai', text: '⏹ Generation stopped by user.' }]);
      } else {
        setMessages((m) => [...m, { sender: 'ai', text: '❌ ' + (err.response?.data?.error || err.message) }]);
      }
    } finally {
      if (chatAbortRef.current === controller) chatAbortRef.current = null;
      setSending(false);
    }
  };

  const stopChat = () => {
    chatAbortRef.current?.abort();
  };

  const clearChat = async () => {
    if (sessionId) {
      await api.delete(`/sessions/${sessionId}/messages`).catch(() => {});
    }
    setMessages([WELCOME]);
    localStorage.removeItem('webscraper_last_chat');
    showToast('Chat conversation cleared');
  };

  const saveWidthPref = (w) => {
    const rounded = Math.round(w);
    localStorage.setItem('webscraper_chat_width', String(rounded));
    api.patch('/auth/preferences', { chatWidth: rounded }).catch(() => {});
  };

  const onDrag = (e) => {
    if (!dragging) return;
    const box = workspace.current.getBoundingClientRect();
    const percent = ((box.right - e.clientX) / box.width) * 100;
    if (percent < 18) {
      setChatCollapsed(true);
      setDragging(false);
      return;
    }
    setChatCollapsed(false);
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
    if (!authScreen) {
      return <LandingPage onNavigateAuth={(mode) => setAuthScreen(mode)} />;
    }
    return (
      <AuthForm
        initialMode={authScreen}
        onAuth={(u) => {
          setUser(u);
          refreshProfile().catch(() => {});
        }}
        onBack={() => setAuthScreen(null)}
      />
    );
  }

  return (
    <div className="app">
      {/* Main Bar: Left ☰ hover menu | Center Brand | Right user & theme */}
      <header className="topbar main-bar">
        <div
          className="hamburger-wrap"
          onMouseEnter={() => setMenuOpen(true)}
          onMouseLeave={() => setMenuOpen(false)}
        >
          <button
            type="button"
            className="hamburger-btn"
            aria-label="Open menu"
            onClick={() => setMenuOpen((v) => !v)}
          >
            ☰
          </button>
          {menuOpen && (
            <div className="hamburger-menu">
              <button
                type="button"
                className={activePage === 'workspace' ? 'active' : ''}
                onClick={() => { setActivePage('workspace'); setMenuOpen(false); }}
              >
                🔍 Workspace
              </button>
              <button
                type="button"
                className={activePage === 'history' ? 'active' : ''}
                onClick={() => { setActivePage('history'); setMenuOpen(false); }}
              >
                🕘 History &amp; Analytics
              </button>
              <button
                type="button"
                className={activePage === 'settings' ? 'active' : ''}
                onClick={() => { setActivePage('settings'); setMenuOpen(false); }}
              >
                ⚙️ Settings
              </button>
              <div className="menu-divider" />
              <button
                type="button"
                onClick={() => { setSeoOpen(true); setMenuOpen(false); }}
              >
                🔎 SEO &amp; Link Inspector
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlanModal({ name: 'Pro', price: '$19/mo', limit: '250 scrapes / day' });
                  setMenuOpen(false);
                }}
              >
                💎 Paid Plans
              </button>
            </div>
          )}
        </div>

        <div className="topbar-center">
          <BrandLogo size={26} />
        </div>

        <div className="topbar-right">
          <button type="button" className="btn small" onClick={toggleTheme} title="Toggle dark/light mode">
            {theme === 'dark' ? '☀️' : '🌙'}
          </button>
          <div className="user-pill">
            <span className="user-avatar">{user.username[0]?.toUpperCase()}</span>
            <span>@{user.username}</span>
            <button type="button" className="btn small" onClick={() => setConfirmLogout(true)}>
              Logout
            </button>
          </div>
        </div>
      </header>

      {/* Secondary URL Scraping Bar */}
      {activePage === 'workspace' && (
        <div className="scrape-subbar">
          <div className="scrape-subbar-row">
            <form
              className="url-form"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                scrape(url, 'replace');
              }}
            >
              <input
                ref={urlInputRef}
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="Enter any website URL to scrape (press / to focus)"
              />
              <button className="btn primary" disabled={scraping}>
                {scraping ? 'Scraping…' : 'Scrape'}
              </button>
              {scraping && (
                <button
                  type="button"
                  className="btn stop-btn"
                  onClick={stopScrape}
                  title="Stop scraping"
                >
                  ⏹ Stop
                </button>
              )}
            </form>
            {chatCollapsed && (
              <button
                type="button"
                className="btn small primary"
                onClick={() => {
                  setChatCollapsed(false);
                  setChatWidth(38);
                }}
              >
                💬 Open Chat
              </button>
            )}
          </div>
          {urlHistory.length > 0 && (
            <div className="recent-urls-bar" aria-label="Recent website searches">
              <span className="recent-label">Recent:</span>
              <div className="recent-chips">
                {urlHistory.map((item) => {
                  let label = item;
                  try {
                    const u = new URL(item);
                    label = u.hostname.replace(/^www\./, '') + (u.pathname !== '/' ? u.pathname.slice(0, 18) : '');
                  } catch {
                    label = item.slice(0, 28);
                  }
                  return (
                    <button
                      key={item}
                      type="button"
                      className="recent-chip"
                      title={item}
                      disabled={scraping}
                      onClick={() => {
                        setUrl(item);
                        scrape(item, 'replace');
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="recent-clear-btn"
                onClick={clearUrlHistory}
                title="Clear recent website history"
              >
                Clear
              </button>
            </div>
          )}
        </div>
      )}

      {error && <div className="error">{error}</div>}

      {activePage === 'workspace' && (
        <main className={`workspace ${dragging ? 'dragging' : ''}`} ref={workspace} style={{ '--chat-width': `${chatWidth}%` }}>
          <ScrapedDataPanel
            key={page?.normalizedUrl || 'empty'}
            page={page}
            cacheSource={cacheSource}
            sources={sources}
            scraping={scraping}
            loadingLink={loadingLink}
            initialFilter={highlightQuery}
            onForceRefresh={() => scrape(page.url, 'replace', { forceRefresh: true, targetSessionId: sessionId })}
            onAppendLink={(href) => scrape(href, 'append')}
          />

          {!chatCollapsed && (
            <>
              <div
                className="divider"
                title="Drag to resize (drag far right to collapse)"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDragging(true);
                }}
                onPointerMove={onDrag}
                onPointerUp={() => {
                  if (dragging && !chatCollapsed) saveWidthPref(chatWidth);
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
                onStopChat={stopChat}
                onClearChat={clearChat}
              />
            </>
          )}
        </main>
      )}

      {activePage === 'history' && (
        <HistoryAnalyticsPage
          sessions={sessions}
          activeSessionId={sessionId}
          collections={collections}
          activeCollectionId={activeCollectionId}
          onCollectionFilter={setActiveCollectionId}
          onCreateCollection={createCollection}
          onAssignCollection={assignCollection}
          search={historySearch}
          onSearchChange={setHistorySearch}
          onSelectSession={(id) => loadSession(id)}
          onOpenSearchMatch={(id, q) => loadSession(id, q)}
          onDeleteSession={deleteSession}
          onRenameSession={renameSession}
        />
      )}

      {activePage === 'settings' && <SettingsPage />}

      {activePage !== 'workspace' && (
        <Footer
          onNavigate={setActivePage}
          onOpenSeo={() => setSeoOpen(true)}
          onOpenPlans={() => setPlanModal({ name: 'Pro', price: '$19/mo', limit: '250 scrapes / day' })}
        />
      )}

      {/* Confirm Logout Modal */}
      {confirmLogout && (
        <div className="modal-backdrop" onClick={() => setConfirmLogout(false)}>
          <div className="modal-card compact" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>Confirm Logout</h2>
              <button type="button" className="btn small" onClick={() => setConfirmLogout(false)}>Cancel</button>
            </div>
            <p className="page-sub">Are you sure you want to sign out of <strong>@{user.username}</strong>?</p>
            <div className="confirm-actions">
              <button type="button" className="btn" onClick={() => setConfirmLogout(false)}>Stay Signed In</button>
              <button type="button" className="btn primary" onClick={performLogout}>Yes, Logout</button>
            </div>
          </div>
        </div>
      )}

      <SeoInspectorModal open={seoOpen} page={page} onClose={() => setSeoOpen(false)} />
      <PlanModal plan={planModal} onClose={() => setPlanModal(null)} />
      {toast && <div className="toast-pill">{toast}</div>}
    </div>
  );
}
