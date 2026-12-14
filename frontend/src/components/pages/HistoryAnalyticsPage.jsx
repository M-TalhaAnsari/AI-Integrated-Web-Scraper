import { useState, useEffect } from 'react';
import { api } from '../../services/api.js';
import { SimpleSvgChart, parseNum } from '../workspace/TableChartViewer.jsx';

function HighlightSnippet({ text }) {
  const parts = String(text || '').split(/(\[\[.*?\]\])/g);
  return (
    <div className="fts-snippet">
      {parts.map((part, i) =>
        part.startsWith('[[') && part.endsWith(']]') ? (
          <mark key={i}>{part.slice(2, -2)}</mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </div>
  );
}

export default function HistoryAnalyticsPage({
  sessions,
  activeSessionId,
  collections,
  activeCollectionId,
  onCollectionFilter,
  onCreateCollection,
  onAssignCollection,
  search,
  onSearchChange,
  onSelectSession,
  onOpenSearchMatch,
  onDeleteSession,
  onRenameSession,
}) {
  const [tab, setTab] = useState('history'); // 'history' | 'analytics'
  const [searchMode, setSearchMode] = useState('sessions'); // 'sessions' | 'content'
  const [ftsResults, setFtsResults] = useState([]);
  const [ftsLoading, setFtsLoading] = useState(false);

  const [menuOpenId, setMenuOpenId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [newColName, setNewColName] = useState('');
  const [showNewCol, setShowNewCol] = useState(false);
  const [pageNum, setPageNum] = useState(1);
  const PER_PAGE = 9;

  const [analytics, setAnalytics] = useState(null);
  const [charts, setCharts] = useState([]);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  useEffect(() => {
    if (searchMode !== 'content') return;
    const q = search.trim();
    if (q.length < 2) {
      setFtsResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setFtsLoading(true);
      try {
        const res = await api.get('/search', { params: { q } });
        setFtsResults(res.data.results || []);
      } catch {
        setFtsResults([]);
      } finally {
        setFtsLoading(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchMode, search]);

  useEffect(() => {
    if (tab !== 'analytics') return;
    setAnalyticsLoading(true);
    Promise.all([api.get('/workspace/analytics'), api.get('/workspace/charts')])
      .then(([aRes, cRes]) => {
        setAnalytics(aRes.data);
        setCharts(cRes.data.charts || []);
      })
      .catch(() => {})
      .finally(() => setAnalyticsLoading(false));
  }, [tab]);

  const commitRename = (id) => {
    const trimmed = draftTitle.trim();
    if (trimmed) onRenameSession(id, trimmed);
    setEditingId(null);
  };

  const submitCollection = (e) => {
    e.preventDefault();
    if (!newColName.trim()) return;
    onCreateCollection(newColName.trim());
    setNewColName('');
    setShowNewCol(false);
  };

  const deleteChart = async (id) => {
    await api.delete(`/workspace/charts/${id}`).catch(() => {});
    setCharts((prev) => prev.filter((c) => c.id !== id));
  };

  const totalPages = Math.max(1, Math.ceil(sessions.length / PER_PAGE));
  const safePage = Math.min(pageNum, totalPages);

  const cachePoints = (analytics?.cacheLayers || []).map((c) => ({ label: c.layer, value: c.count }));
  const domainPoints = (analytics?.topDomains || []).map((d) => ({ label: d.domain, value: d.count }));
  const modelPoints = (analytics?.models || []).map((m) => ({
    label: m.model.replace(/-versatile|-flash/g, ''),
    value: m.count,
  }));

  return (
    <div className="page-container" onClick={() => setMenuOpenId(null)}>
      <div className="page-top-bar">
        <div>
          <h2>History &amp; Analytics</h2>
          <p className="page-sub">Browse saved scrapes, search full-text content, and inspect database metrics.</p>
        </div>
        <div className="segmented-tabs">
          <button className={`seg-tab ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
            History &amp; Search
          </button>
          <button className={`seg-tab ${tab === 'analytics' ? 'active' : ''}`} onClick={() => setTab('analytics')}>
            Analytics &amp; Graphs
          </button>
        </div>
      </div>

      {tab === 'history' && (
        <div className="history-page-body">
          <div className="history-toolbar">
            <div className="collections-bar">
              <button
                type="button"
                className={`col-pill ${activeCollectionId === null ? 'active' : ''}`}
                onClick={() => { onCollectionFilter(null); setPageNum(1); }}
              >
                All Folders
              </button>
              {collections.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`col-pill ${activeCollectionId === c.id ? 'active' : ''}`}
                  onClick={() => { onCollectionFilter(c.id); setPageNum(1); }}
                >
                  {c.name} ({c.session_count})
                </button>
              ))}
              <button type="button" className="col-pill add" onClick={() => setShowNewCol((v) => !v)}>
                + New Folder
              </button>
            </div>

            <div className="history-search-row">
              <div className="sidebar-tabs">
                <button
                  type="button"
                  className={`sidebar-tab ${searchMode === 'sessions' ? 'active' : ''}`}
                  onClick={() => setSearchMode('sessions')}
                >
                  Sessions
                </button>
                <button
                  type="button"
                  className={`sidebar-tab ${searchMode === 'content' ? 'active' : ''}`}
                  onClick={() => setSearchMode('content')}
                >
                  Full-Text
                </button>
              </div>
              <input
                type="search"
                value={search}
                onChange={(e) => { onSearchChange(e.target.value); setPageNum(1); }}
                placeholder={searchMode === 'sessions' ? 'Search sessions (case-insensitive)…' : 'Search inside all scraped text…'}
              />
            </div>
          </div>

          {showNewCol && (
            <form className="col-form inline" onSubmit={submitCollection}>
              <input
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                placeholder="Folder name…"
                maxLength={60}
              />
              <button className="btn small primary">Create</button>
            </form>
          )}

          {searchMode === 'content' ? (
            search.trim().length < 2 ? (
              <div className="empty-sub">Type at least 2 characters to search across all scraped pages.</div>
            ) : ftsLoading ? (
              <div className="empty-sub"><div className="spinner" /><p>Searching saved pages…</p></div>
            ) : ftsResults.length === 0 ? (
              <div className="empty-sub">No matching content found.</div>
            ) : (
              <div className="cards-grid">
                {ftsResults.map((r, i) => (
                  <div
                    key={`${r.sessionId}-${i}`}
                    className="session-card clickable"
                    onClick={() => onOpenSearchMatch(r.sessionId, search.trim())}
                  >
                    <div className="session-card-title">{r.pageTitle}</div>
                    <div className="session-card-url">{r.url}</div>
                    <HighlightSnippet text={r.snippet} />
                    <span className="jump-hint">Click to view &amp; highlight in scraped content →</span>
                  </div>
                ))}
              </div>
            )
          ) : sessions.length === 0 ? (
            <div className="empty-sub">No saved scrape sessions yet.</div>
          ) : (
            <>
              <div className="cards-grid">
                {sessions.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE).map((s) => (
                  <div
                    key={s.id}
                    className={`session-card ${s.id === activeSessionId ? 'active' : ''}`}
                    onClick={() => editingId !== s.id && onSelectSession(s.id)}
                  >
                    <div className="session-card-top">
                      {editingId === s.id ? (
                        <input
                          className="history-rename"
                          autoFocus
                          value={draftTitle}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          onBlur={() => commitRename(s.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(s.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                        />
                      ) : (
                        <div className="session-card-title" title={s.title}>{s.title}</div>
                      )}

                      <div className="kebab-wrap" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="kebab-btn"
                          title="Actions"
                          onClick={() => setMenuOpenId(menuOpenId === s.id ? null : s.id)}
                        >
                          ⋮
                        </button>
                        {menuOpenId === s.id && (
                          <div className="kebab-menu">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(s.id);
                                setDraftTitle(s.title);
                                setMenuOpenId(null);
                              }}
                            >
                              Rename
                            </button>
                            {collections.length > 0 && (
                              <select
                                value=""
                                onChange={(e) => {
                                  if (e.target.value) {
                                    onAssignCollection(Number(e.target.value), s.id);
                                    setMenuOpenId(null);
                                  }
                                }}
                              >
                                <option value="">Add to folder…</option>
                                {collections.map((c) => (
                                  <option key={c.id} value={c.id}>{c.name}</option>
                                ))}
                              </select>
                            )}
                            <button
                              type="button"
                              className="danger"
                              onClick={() => {
                                setMenuOpenId(null);
                                onDeleteSession(s.id);
                              }}
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {s.primary_url && <div className="session-card-url">{s.primary_url}</div>}
                    <div className="session-card-meta">
                      <span>{s.page_count} page{s.page_count === 1 ? '' : 's'} · {s.message_count} messages</span>
                      <span>{new Date(s.updated_at).toLocaleDateString()}</span>
                    </div>
                  </div>
                ))}
              </div>

              {totalPages > 1 && (
                <div className="paginator">
                  <button className="btn small" disabled={safePage <= 1} onClick={() => setPageNum((p) => p - 1)}>
                    ‹ Prev
                  </button>
                  <span>Page {safePage} of {totalPages}</span>
                  <button className="btn small" disabled={safePage >= totalPages} onClick={() => setPageNum((p) => p + 1)}>
                    Next ›
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'analytics' && (
        analyticsLoading || !analytics ? (
          <div className="empty-sub"><div className="spinner" /><p>Loading workspace analytics…</p></div>
        ) : (
          <div className="analytics-page-body">
            <div className="stats">
              <div className="stat"><b>{analytics.summary.activeSessions}</b><span>Sessions</span></div>
              <div className="stat"><b>{analytics.summary.linkedPages}</b><span>Pages</span></div>
              <div className="stat"><b>{analytics.summary.totalMessages}</b><span>Messages</span></div>
              <div className="stat"><b>{analytics.summary.cacheHits}</b><span>Cache Hits</span></div>
              <div className="stat"><b>{analytics.summary.liveScrapes}</b><span>Live Scrapes</span></div>
            </div>

            <div className="viz-grid">
              <div className="mini-card">
                <h4>Cache Layer Distribution</h4>
                {cachePoints.length ? <SimpleSvgChart title="Cache Layers" chartType="pie" points={cachePoints} /> : <small>No scrapes yet</small>}
              </div>
              <div className="mini-card">
                <h4>Top Scraped Domains</h4>
                {domainPoints.length ? <SimpleSvgChart title="Top Domains" chartType="bar" points={domainPoints} /> : <small>No domains yet</small>}
              </div>
              <div className="mini-card">
                <h4>AI Model Usage &amp; Latency</h4>
                {modelPoints.length ? (
                  <>
                    <SimpleSvgChart title="AI Models" chartType="bar" points={modelPoints} />
                    {analytics.models.map((m) => (
                      <div className="kv-row" key={m.model}>
                        <span>{m.model}</span>
                        <b>{m.count} calls · {m.avg_latency_ms}ms avg</b>
                      </div>
                    ))}
                  </>
                ) : <small>No chats yet</small>}
              </div>
            </div>

            <h3 className="section-heading">Saved Graphs ({charts.length})</h3>
            {charts.length === 0 ? (
              <p className="empty-inline">No saved graphs yet. Open a page with tables and click Save Graph.</p>
            ) : (
              <div className="saved-charts-grid">
                {charts.map((c) => {
                  const xIdx = c.config?.xIndex ?? 0;
                  const yIdx = c.config?.yIndex ?? 1;
                  const pts = (c.rows || [])
                    .slice(0, 12)
                    .map((r, i) => ({ label: String(r[xIdx] || `Row ${i + 1}`), value: parseNum(r[yIdx]) }))
                    .filter((p) => p.value !== null);
                  return (
                    <div className="table-card" key={c.id}>
                      <div className="table-card-head">
                        <strong>{c.title}</strong>
                        <button className="btn small" onClick={() => deleteChart(c.id)}>Delete</button>
                      </div>
                      <SimpleSvgChart title={c.title} chartType={c.chartType} points={pts} />
                    </div>
                  );
                })}
              </div>
            )}

            <h3 className="section-heading">Recent Audit Logs</h3>
            <div className="audit-list">
              {analytics.recentLogs.map((l, i) => (
                <div className="kv-row" key={i}>
                  <span><b>{l.action}</b> {l.targetUrl ? `· ${l.targetUrl}` : ''}</span>
                  <small>{l.durationMs ? `${l.durationMs}ms` : new Date(l.createdAt).toLocaleTimeString()}</small>
                </div>
              ))}
            </div>
          </div>
        )
      )}
    </div>
  );
}
