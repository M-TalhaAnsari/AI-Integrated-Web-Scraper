import { Router } from 'express';
import { query } from '../config/db.js';
import { cacheGet, cacheSet, cacheDel } from '../config/redis.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { isValidUuid } from '../utils/validators.js';

const router = Router();

router.use(requireAuth);

router.get('/', async (req, res) => {
  const q = String(req.query?.q || '').trim();
  const collectionId = req.query?.collectionId ? parseInt(req.query.collectionId, 10) : null;
  try {
    const params = [req.user.id];
    let filter = '';
    if (q) {
      params.push(`%${q}%`);
      const pIdx = params.length;
      filter += ` AND (
        cs.title ILIKE $${pIdx}
        OR EXISTS (
          SELECT 1 FROM session_pages sp2
          JOIN scraped_pages p2 ON p2.id = sp2.page_id
          WHERE sp2.session_id = cs.id AND (p2.title ILIKE $${pIdx} OR p2.domain ILIKE $${pIdx} OR p2.normalized_url ILIKE $${pIdx})
        )
      )`;
    }
    if (Number.isFinite(collectionId) && collectionId > 0) {
      params.push(collectionId);
      const cIdx = params.length;
      filter += ` AND EXISTS (
        SELECT 1 FROM collection_sessions col_s
        WHERE col_s.session_id = cs.id AND col_s.collection_id = $${cIdx}
      )`;
    }

    const { rows } = await query(
      `SELECT
         cs.id,
         cs.title,
         cs.created_at,
         cs.updated_at,
         COUNT(DISTINCT sp.page_id)::int AS page_count,
         COUNT(DISTINCT cm.id)::int AS message_count,
         MAX(p.original_url) FILTER (WHERE sp.role = 'primary') AS primary_url,
         COALESCE(
           ARRAY_AGG(DISTINCT col_s.collection_id) FILTER (WHERE col_s.collection_id IS NOT NULL),
           '{}'
         ) AS collection_ids
       FROM chat_sessions cs
       LEFT JOIN session_pages sp ON sp.session_id = cs.id
       LEFT JOIN scraped_pages p ON p.id = sp.page_id
       LEFT JOIN chat_messages cm ON cm.session_id = cs.id
       LEFT JOIN collection_sessions col_s ON col_s.session_id = cs.id
       WHERE cs.user_id = $1 AND cs.deleted_at IS NULL ${filter}
       GROUP BY cs.id
       ORDER BY cs.updated_at DESC
       LIMIT 50`,
      params
    );

    return res.json({ sessions: rows });
  } catch (err) {
    console.error('[List sessions error]', err.message);
    return res.status(500).json({ error: 'Failed to load history.' });
  }
});

router.get('/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid session ID.' });
  }

  const cacheKey = `session:v1:${req.user.id}:${id}`;
  const cached = await cacheGet(cacheKey);
  if (cached) {
    return res.json(cached);
  }

  try {
    const [sessionRes, pagesRes, msgRes] = await Promise.all([
      query(
        `SELECT id, title, created_at, updated_at
         FROM chat_sessions
         WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
        [id, req.user.id]
      ),
      query(
        `SELECT p.id, p.original_url AS url, p.normalized_url AS "normalizedUrl", p.title,
                p.meta_description AS "metaDescription", p.headings, p.paragraphs, p.links,
                p.stats, p.scraped_at AS "scrapedAt", sp.role, sp.added_at,
                COUNT(pc.id)::int AS "chunkCount"
         FROM session_pages sp
         JOIN scraped_pages p ON p.id = sp.page_id
         LEFT JOIN page_chunks pc ON pc.page_id = p.id
         WHERE sp.session_id = $1
         GROUP BY p.id, sp.role, sp.added_at
         ORDER BY (sp.role = 'primary') DESC, sp.added_at ASC`,
        [id]
      ),
      query(
        `SELECT m.id, m.sender, m.content AS text, m.used_sources AS "usedSources",
                m.cited_chunk_ids AS "citedChunkIds", m.model_used AS "modelUsed",
                m.latency_ms AS "latencyMs", m.created_at AS "createdAt",
                COALESCE(
                  (
                    SELECT json_agg(
                      json_build_object(
                        'id', pc.id,
                        'title', p.title,
                        'url', p.original_url,
                        'snippet', CASE WHEN length(pc.content) > 220 THEN left(pc.content, 220) || '…' ELSE pc.content END
                      )
                    )
                    FROM page_chunks pc
                    JOIN scraped_pages p ON p.id = pc.page_id
                    WHERE pc.id = ANY(m.cited_chunk_ids)
                  ),
                  '[]'::json
                ) AS citations
         FROM chat_messages m
         WHERE m.session_id = $1
         ORDER BY m.created_at ASC, m.id ASC`,
        [id]
      ),
    ]);

    if (!sessionRes.rows[0]) {
      return res.status(404).json({ error: 'Session not found.' });
    }

    const primaryPage = pagesRes.rows.find((p) => p.role === 'primary') || pagesRes.rows[0] || null;
    if (primaryPage) {
      const [imgRes, tblRes] = await Promise.all([
        query(
          `SELECT id, image_url AS "imageUrl", alt_text AS "altText", media_type AS "mediaType",
                  svg_markup AS "svgMarkup", width, height, is_hero AS "isHero"
           FROM page_images WHERE page_id = $1 ORDER BY is_hero DESC, id ASC`,
          [primaryPage.id]
        ),
        query(
          `SELECT id, table_index AS "tableIndex", caption, headers, rows
           FROM page_tables WHERE page_id = $1 ORDER BY table_index ASC`,
          [primaryPage.id]
        ),
      ]);
      primaryPage.images = imgRes.rows;
      primaryPage.tables = tblRes.rows;
    }

    const sources = pagesRes.rows.map((p) => ({
      url: p.url,
      title: p.title,
      chunkCount: p.chunkCount,
    }));

    const payload = {
      session: sessionRes.rows[0],
      primaryPage,
      sources,
      messages: msgRes.rows,
    };
    await cacheSet(cacheKey, payload, 120);
    return res.json(payload);
  } catch (err) {
    console.error('[Get session error]', err.message);
    return res.status(500).json({ error: 'Failed to load session.' });
  }
});

router.patch('/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid session ID.' });
  }
  const title = String(req.body?.title || '').trim();
  if (!title || title.length > 120) {
    return res.status(400).json({ error: 'Title must be 1 to 120 characters.' });
  }

  try {
    const { rows } = await query(
      `UPDATE chat_sessions SET title = $1
       WHERE id = $2 AND user_id = $3 AND deleted_at IS NULL
       RETURNING id, title, updated_at`,
      [title, id, req.user.id]
    );
    if (!rows[0]) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    await cacheDel(`session:v1:${req.user.id}:${id}`);
    return res.json({ session: rows[0] });
  } catch (err) {
    console.error('[Rename session error]', err.message);
    return res.status(500).json({ error: 'Failed to rename session.' });
  }
});

router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid session ID.' });
  }

  try {
    const { rowCount } = await query(
      `UPDATE chat_sessions SET deleted_at = NOW()
       WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
      [id, req.user.id]
    );
    if (rowCount === 0) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    await cacheDel(`session:v1:${req.user.id}:${id}`);
    return res.json({ success: true });
  } catch (err) {
    console.error('[Delete session error]', err.message);
    return res.status(500).json({ error: 'Failed to delete session.' });
  }
});

router.delete('/:id/messages', async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid session ID.' });
  }

  try {
    const owner = await query(
      `SELECT id FROM chat_sessions WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
      [id, req.user.id]
    );
    if (!owner.rows[0]) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    await query(`DELETE FROM chat_messages WHERE session_id = $1`, [id]);
    await cacheDel(`session:v1:${req.user.id}:${id}`);
    return res.json({ success: true });
  } catch (err) {
    console.error('[Clear messages error]', err.message);
    return res.status(500).json({ error: 'Failed to clear messages.' });
  }
});

export default router;
