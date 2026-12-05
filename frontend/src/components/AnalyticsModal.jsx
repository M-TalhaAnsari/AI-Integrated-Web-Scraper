import { useState, useEffect } from 'react';
import { api } from '../api.js';
import { SimpleSvgChart, parseNum } from './TableChartViewer.jsx';

export default function AnalyticsModal({ open, user, onUserUpdate, onClose }) {
  const [data, setData] = useState(null);
  const [charts, setCharts] = useState([]);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [aRes, cRes] = await Promise.all([
        api.get('/workspace/analytics'),
        api.get('/workspace/charts'),
      ]);
      setData(aRes.data);
      setCharts(cRes.data.charts || []);
    } catch {
      // ignore load failure
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) load();
  }, [open]);

  if (!open) return null;

  const setModel = async (preferredModel) => {
    try {
      const res = await api.patch('/auth/preferences', { preferredModel });
      onUserUpdate(res.data.user);
    } catch {
      // ignore
    }
  };

  const deleteChart = async (id) => {
    await api.delete(`/workspace/charts/${id}`).catch(() => {});
    setCharts((prev) => prev.filter((c) => c.id !== id));
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>📊 DBMS Analytics & Saved Graphs</h2>
          <button className="btn small" onClick={onClose}>Close</button>
        </div>

        <div className="pref-bar">
          <span>Preferred LLM:</span>
          <button
            className={`btn small ${user?.preferences?.preferredModel !== 'groq' ? 'primary' : ''}`}
            onClick={() => setModel('gemini')}
          >
            Gemini 3.5 Flash
          </button>
          <button
            className={`btn small ${user?.preferences?.preferredModel === 'groq' ? 'primary' : ''}`}
            onClick={() => setModel('groq')}
          >
            Groq LLaMA 3.3
          </button>
        </div>

        {loading || !data ? (
          <div className="empty-sub">Loading Neon analytics…</div>
        ) : (
          <div className="modal-body">
            <div className="stats">
              <div className="stat"><b>{data.summary.activeSessions}</b><span>Sessions</span></div>
              <div className="stat"><b>{data.summary.linkedPages}</b><span>Pages</span></div>
              <div className="stat"><b>{data.summary.totalMessages}</b><span>Messages</span></div>
              <div className="stat"><b>{data.summary.cacheHits}</b><span>Cache Hits</span></div>
              <div className="stat"><b>{data.summary.liveScrapes}</b><span>Live Scrapes</span></div>
            </div>

            <div className="analytics-grid">
              <div className="mini-card">
                <h4>Cache Layers</h4>
                {data.cacheLayers.length === 0 ? <small>No scrapes yet</small> : data.cacheLayers.map((c) => (
                  <div className="kv-row" key={c.layer}><span>{c.layer}</span><b>{c.count}</b></div>
                ))}
              </div>
              <div className="mini-card">
                <h4>AI Models</h4>
                {data.models.length === 0 ? <small>No chats yet</small> : data.models.map((m) => (
                  <div className="kv-row" key={m.model}><span>{m.model}</span><b>{m.count} ({m.avg_latency_ms}ms)</b></div>
                ))}
              </div>
              <div className="mini-card">
                <h4>Top Domains</h4>
                {data.topDomains.length === 0 ? <small>No domains yet</small> : data.topDomains.map((d) => (
                  <div className="kv-row" key={d.domain}><span>{d.domain}</span><b>{d.count}</b></div>
                ))}
              </div>
            </div>

            <h3>Saved Graphs ({charts.length})</h3>
            {charts.length === 0 ? (
              <p className="empty-sub">No saved graphs yet. Scrape a page with tables and click Save Graph.</p>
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

            <h3>Recent Audit Logs</h3>
            <div className="audit-list">
              {data.recentLogs.map((l, i) => (
                <div className="kv-row" key={i}>
                  <span><b>{l.action}</b> {l.targetUrl ? `· ${l.targetUrl}` : ''}</span>
                  <small>{l.durationMs ? `${l.durationMs}ms` : new Date(l.createdAt).toLocaleTimeString()}</small>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
