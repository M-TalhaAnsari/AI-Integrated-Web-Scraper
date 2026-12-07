import { useState, useEffect } from 'react';
import { api } from '../../services/api.js';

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

export default function HistorySidebar({
  open,
  sessions,
  activeSessionId,
  collections,
  activeCollectionId,
  onCollectionFilter,
  onCreateCollection,
  onAssignCollection,
  search,
  onSearchChange,
  onSelect,
  onNew,
  onDelete,
  onRename,
}) {
  const [editingId, setEditingId] = useState(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [mode, setMode] = useState('sessions');
  const [ftsResults, setFtsResults] = useState([]);
  const [ftsLoading, setFtsLoading] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [showNewCol, setShowNewCol] = useState(false);
  const [pageNum, setPageNum] = useState(1);
  const PER_PAGE = 8;

  useEffect(() => {
    if (mode !== 'content') return;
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
  }, [mode, search]);

  if (!open) return null;

  const commitRename = (id) => {
    const trimmed = draftTitle.trim();
    if (trimmed) onRename(id, trimmed);
    setEditingId(null);
  };

  const submitCollection = (e) => {
    e.preventDefault();
    if (!newColName.trim()) return;
    onCreateCollection(newColName.trim());
    setNewColName('');
    setShowNewCol(false);
  };

  return (
    <aside className="history-sidebar">
      <div className="history-head">
        <span>History</span>
        <button className="btn small primary" onClick={onNew}>
          + New
        </button>
      </div>

      {/* Collections filter */}
      <div className="collections-bar">
        <button
          type="button"
          className={`col-pill ${activeCollectionId === null ? 'active' : ''}`}
          onClick={() => onCollectionFilter(null)}
        >
          All
        </button>
        {collections.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`col-pill ${activeCollectionId === c.id ? 'active' : ''}`}
            onClick={() => onCollectionFilter(c.id)}
          >
            {c.name}
          </button>
        ))}
        <button
          type="button"
          className="col-pill add"
          onClick={() => setShowNewCol((v) => !v)}
          title="New folder"
        >
          + Folder
        </button>
      </div>

      {showNewCol && (
        <form className="col-form" onSubmit={submitCollection}>
          <input
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            placeholder="Folder name…"
            maxLength={60}
          />
          <button className="btn small primary">Add</button>
        </form>
      )}

      <div className="sidebar-tabs">
        <button
          type="button"
          className={`sidebar-tab ${mode === 'sessions' ? 'active' : ''}`}
          onClick={() => setMode('sessions')}
        >
          Sessions
        </button>
        <button
          type="button"
          className={`sidebar-tab ${mode === 'content' ? 'active' : ''}`}
          onClick={() => setMode('content')}
        >
          Full-Text
        </button>
      </div>

      <input
        className="history-search"
        type="search"
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
        placeholder={mode === 'sessions' ? 'Filter sessions…' : 'Search inside scraped text…'}
      />

      <div className="history-list">
        {mode === 'content' ? (
          search.trim().length < 2 ? (
            <div className="history-empty">Type 2+ chars to search all scraped pages</div>
          ) : ftsLoading ? (
            <div className="history-empty">Searching…</div>
          ) : ftsResults.length === 0 ? (
            <div className="history-empty">No matching content found</div>
          ) : (
            ftsResults.map((r, i) => (
              <div
                key={`${r.sessionId}-${i}`}
                className={`history-item ${r.sessionId === activeSessionId ? 'active' : ''}`}
                onClick={() => onSelect(r.sessionId)}
              >
                <div className="history-title" title={r.pageTitle}>
                  {r.pageTitle}
                </div>
                <HighlightSnippet text={r.snippet} />
              </div>
            ))
          )
        ) : sessions.length === 0 ? (
          <div className="history-empty">No saved sessions yet</div>
        ) : (
          <>
            {sessions.slice((pageNum - 1) * PER_PAGE, pageNum * PER_PAGE).map((s) => (
              <div
                key={s.id}
                className={`history-item ${s.id === activeSessionId ? 'active' : ''}`}
                onClick={() => editingId !== s.id && onSelect(s.id)}
              >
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
                  <>
                    <div className="history-title" title={s.title}>
                      {s.title}
                    </div>
                    <div className="history-meta">
                      <span>{s.page_count} pg · {s.message_count} msg</span>
                      <span className="history-actions" onClick={(e) => e.stopPropagation()}>
                        {collections.length > 0 && (
                          <select
                            className="col-assign"
                            value=""
                            title="Add to folder"
                            onChange={(e) => {
                              if (e.target.value) onAssignCollection(Number(e.target.value), s.id);
                            }}
                          >
                            <option value="">📁</option>
                            {collections.map((c) => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                        )}
                        <button
                          title="Rename"
                          onClick={() => {
                            setEditingId(s.id);
                            setDraftTitle(s.title);
                          }}
                        >
                          ✎
                        </button>
                        <button title="Delete" onClick={() => onDelete(s.id)}>
                          ×
                        </button>
                      </span>
                    </div>
                  </>
                )}
              </div>
            ))}
            {sessions.length > PER_PAGE && (
              <div className="paginator compact">
                <button className="btn small" disabled={pageNum <= 1} onClick={() => setPageNum((p) => p - 1)}>‹</button>
                <span>{pageNum}/{Math.ceil(sessions.length / PER_PAGE)}</span>
                <button className="btn small" disabled={pageNum >= Math.ceil(sessions.length / PER_PAGE)} onClick={() => setPageNum((p) => p + 1)}>›</button>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
