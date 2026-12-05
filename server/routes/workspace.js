import { Router } from 'express';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLOR_RE = /^#[0-9a-f]{3,6}$/i;

router.use(requireAuth);

// ---------- Collections ----------
router.get('/collections', async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT c.id, c.name, c.color, c.created_at,
              COUNT(cs.session_id) FILTER (WHERE s.deleted_at IS NULL)::int AS session_count
       FROM collections c
       LEFT JOIN collection_sessions cs ON cs.collection_id = c.id
       LEFT JOIN chat_sessions s ON s.id = cs.session_id
       WHERE c.user_id = $1
       GROUP BY c.id
       ORDER BY c.name ASC`,
      [req.user.id]
    );
    return res.json({ collections: rows });
  } catch (err) {
    console.error('[Collections list error]', err.message);
    return res.status(500).json({ error: 'Failed to load collections.' });
  }
});

router.post('/collections', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const color = COLOR_RE.test(String(req.body?.color || '')) ? req.body.color : '#2563eb';
  if (!name || name.length > 60) {
    return res.status(400).json({ error: 'Collection name must be 1 to 60 characters.' });
  }
  try {
    const { rows } = await query(
      `INSERT INTO collections (user_id, name, color)
       VALUES ($1, $2, $3)
       RETURNING id, name, color, created_at`,
      [req.user.id, name, color]
    );
    return res.status(201).json({ collection: { ...rows[0], session_count: 0 } });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A collection with that name already exists.' });
    }
    console.error('[Create collection error]', err.message);
    return res.status(500).json({ error: 'Failed to create collection.' });
  }
});

router.delete('/collections/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Invalid collection ID.' });
  try {
    const { rowCount } = await query(`DELETE FROM collections WHERE id = $1 AND user_id = $2`, [id, req.user.id]);
    if (rowCount === 0) return res.status(404).json({ error: 'Collection not found.' });
    return res.json({ success: true });
  } catch (err) {
    console.error('[Delete collection error]', err.message);
    return res.status(500).json({ error: 'Failed to delete collection.' });
  }
});

router.post('/collections/:id/sessions', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const { sessionId } = req.body || {};
  if (!Number.isFinite(id) || id <= 0 || !UUID_RE.test(String(sessionId || ''))) {
    return res.status(400).json({ error: 'Invalid collection or session ID.' });
  }
  try {
    const [col, sess] = await Promise.all([
      query(`SELECT id FROM collections WHERE id = $1 AND user_id = $2`, [id, req.user.id]),
      query(`SELECT id FROM chat_sessions WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`, [sessionId, req.user.id]),
    ]);
    if (!col.rows[0] || !sess.rows[0]) {
      return res.status(404).json({ error: 'Collection or session not found.' });
    }
    await query(
      `INSERT INTO collection_sessions (collection_id, session_id)
       VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [id, sessionId]
    );
    return res.status(201).json({ success: true });
  } catch (err) {
    console.error('[Assign collection error]', err.message);
    return res.status(500).json({ error: 'Failed to assign session to collection.' });
  }
});

router.delete('/collections/:id/sessions/:sessionId', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const { sessionId } = req.params;
  if (!Number.isFinite(id) || id <= 0 || !UUID_RE.test(sessionId)) {
    return res.status(400).json({ error: 'Invalid collection or session ID.' });
  }
  try {
    const { rowCount } = await query(
      `DELETE FROM collection_sessions cs
       USING collections c
       WHERE cs.collection_id = c.id AND c.id = $1 AND c.user_id = $2 AND cs.session_id = $3`,
      [id, req.user.id, sessionId]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Mapping not found.' });
    return res.json({ success: true });
  } catch (err) {
    console.error('[Unassign collection error]', err.message);
    return res.status(500).json({ error: 'Failed to remove session from collection.' });
  }
});

// ---------- Saved Charts ----------
router.get('/charts', async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT sc.id, sc.table_id AS "tableId", sc.title, sc.chart_type AS "chartType",
              sc.config, sc.created_at AS "createdAt",
              pt.caption AS "tableCaption", pt.headers, pt.rows,
              p.title AS "pageTitle", p.original_url AS "pageUrl"
       FROM saved_charts sc
       JOIN page_tables pt ON pt.id = sc.table_id
       JOIN scraped_pages p ON p.id = pt.page_id
       WHERE sc.user_id = $1
       ORDER BY sc.created_at DESC
       LIMIT 30`,
      [req.user.id]
    );
    return res.json({ charts: rows });
  } catch (err) {
    console.error('[List charts error]', err.message);
    return res.status(500).json({ error: 'Failed to load saved charts.' });
  }
});

router.post('/charts', async (req, res) => {
  const tableId = parseInt(req.body?.tableId, 10);
  const title = String(req.body?.title || '').trim();
  const chartType = String(req.body?.chartType || '');
  const config = req.body?.config && typeof req.body.config === 'object' ? req.body.config : {};

  if (!Number.isFinite(tableId) || tableId <= 0) {
    return res.status(400).json({ error: 'Valid tableId is required.' });
  }
  if (!title || title.length > 120) {
    return res.status(400).json({ error: 'Chart title must be 1 to 120 characters.' });
  }
  if (!['bar', 'line', 'pie'].includes(chartType)) {
    return res.status(400).json({ error: 'chartType must be bar, line, or pie.' });
  }

  try {
    const tbl = await query(`SELECT id FROM page_tables WHERE id = $1`, [tableId]);
    if (!tbl.rows[0]) {
      return res.status(404).json({ error: 'Source table not found.' });
    }
    const { rows } = await query(
      `INSERT INTO saved_charts (user_id, table_id, title, chart_type, config)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING id, table_id AS "tableId", title, chart_type AS "chartType", config, created_at AS "createdAt"`,
      [req.user.id, tableId, title, chartType, JSON.stringify(config)]
    );
    return res.status(201).json({ chart: rows[0] });
  } catch (err) {
    console.error('[Save chart error]', err.message);
    return res.status(500).json({ error: 'Failed to save chart.' });
  }
});

router.delete('/charts/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Invalid chart ID.' });
  try {
    const { rowCount } = await query(`DELETE FROM saved_charts WHERE id = $1 AND user_id = $2`, [id, req.user.id]);
    if (rowCount === 0) return res.status(404).json({ error: 'Saved chart not found.' });
    return res.json({ success: true });
  } catch (err) {
    console.error('[Delete chart error]', err.message);
    return res.status(500).json({ error: 'Failed to delete chart.' });
  }
});

// ---------- Analytics Dashboard (SQL View + Aggregations) ----------
router.get('/analytics', async (req, res) => {
  try {
    const [summaryRes, domainsRes, cacheRes, modelsRes, logsRes] = await Promise.all([
      query(
        `SELECT active_sessions, linked_pages, total_messages, cache_hits, live_scrapes
         FROM user_dashboard_stats WHERE user_id = $1`,
        [req.user.id]
      ),
      query(
        `SELECT p.domain, COUNT(DISTINCT sp.session_id)::int AS count
         FROM chat_sessions cs
         JOIN session_pages sp ON sp.session_id = cs.id
         JOIN scraped_pages p ON p.id = sp.page_id
         WHERE cs.user_id = $1 AND cs.deleted_at IS NULL
         GROUP BY p.domain
         ORDER BY count DESC
         LIMIT 6`,
        [req.user.id]
      ),
      query(
        `SELECT COALESCE(metadata->>'layer', 'live') AS layer, COUNT(*)::int AS count
         FROM audit_logs
         WHERE user_id = $1 AND action IN ('cache_hit', 'scrape_live')
         GROUP BY COALESCE(metadata->>'layer', 'live')`,
        [req.user.id]
      ),
      query(
        `SELECT cm.model_used AS model, COUNT(*)::int AS count, ROUND(AVG(cm.latency_ms))::int AS avg_latency_ms
         FROM chat_messages cm
         JOIN chat_sessions cs ON cs.id = cm.session_id
         WHERE cs.user_id = $1 AND cs.deleted_at IS NULL AND cm.model_used IS NOT NULL
         GROUP BY cm.model_used
         ORDER BY count DESC`,
        [req.user.id]
      ),
      query(
        `SELECT action, target_url AS "targetUrl", status_code AS "statusCode",
                duration_ms AS "durationMs", metadata, created_at AS "createdAt"
         FROM audit_logs
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 10`,
        [req.user.id]
      ),
    ]);

    const s = summaryRes.rows[0] || {};
    return res.json({
      summary: {
        activeSessions: Number(s.active_sessions || 0),
        linkedPages: Number(s.linked_pages || 0),
        totalMessages: Number(s.total_messages || 0),
        cacheHits: Number(s.cache_hits || 0),
        liveScrapes: Number(s.live_scrapes || 0),
      },
      topDomains: domainsRes.rows,
      cacheLayers: cacheRes.rows,
      models: modelsRes.rows,
      recentLogs: logsRes.rows,
    });
  } catch (err) {
    console.error('[Analytics error]', err.message);
    return res.status(500).json({ error: 'Failed to load analytics.' });
  }
});

export default router;
