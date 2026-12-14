import { Router } from 'express';
import { query, withTransaction } from '../config/db.js';
import { cacheDel } from '../config/redis.js';
import { requireAuth, rateLimit } from '../middleware/auth.middleware.js';
import { getCachedOrScrape, normalizeUrl } from '../services/pageCache.service.js';
import { indexPageToDb } from '../services/rag.service.js';
import { isValidUuid } from '../utils/validators.js';

const router = Router();

// SSRF-safe image download proxy so frontend can bundle external images cleanly
router.get('/image-proxy', requireAuth, async (req, res) => {
  try {
    const { normalizedUrl } = normalizeUrl(req.query?.url);
    const upstream = await fetch(normalizedUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(10000),
    });
    if (!upstream.ok) {
      return res.status(502).json({ error: `Image host returned ${upstream.status}` });
    }
    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    if (!contentType.startsWith('image/')) {
      return res.status(400).json({ error: 'URL did not return an image' });
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.length > 10 * 1024 * 1024) {
      return res.status(413).json({ error: 'Image exceeds 10MB limit' });
    }
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.send(buf);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/', requireAuth, rateLimit('scrape', 30, 60), async (req, res) => {
  try {
    const { url, mode = 'replace', sessionId = null, forceRefresh = false } = req.body;
    if (!['replace', 'append'].includes(mode)) {
      return res.status(400).json({ error: 'Invalid scrape mode' });
    }
    if (sessionId && !isValidUuid(sessionId)) {
      return res.status(400).json({ error: 'Invalid sessionId' });
    }
    if (mode === 'append' && !sessionId) {
      return res.status(400).json({ error: 'sessionId is required when appending a page' });
    }

    const result = await getCachedOrScrape(url, {
      forceRefresh: Boolean(forceRefresh),
      userId: req.user.id,
    });

    await indexPageToDb({
      pageId: result.pageId,
      fullText: result.fullText,
      contentChanged: result.contentChanged,
      forceReindex: Boolean(forceRefresh),
    });

    const noteVerb = result.cacheSource === 'live'
      ? (mode === 'replace' ? 'Scraped' : 'Added')
      : `Loaded from ${result.cacheSource === 'redis' ? 'Redis' : 'Neon DB'} cache`;
    const statusText = `✅ **${noteVerb}:** ${result.page.title}\n\n${result.page.url}`;

    const activeSessionId = await withTransaction(async (client) => {
      let sid = sessionId;

      if (mode === 'replace') {
        if (sid) {
          const check = await client.query(
            `SELECT id FROM chat_sessions WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
            [sid, req.user.id]
          );
          if (!check.rows[0]) {
            const err = new Error('Session not found');
            err.statusCode = 404;
            throw err;
          }
          await client.query(`DELETE FROM session_pages WHERE session_id = $1`, [sid]);
        } else {
          const created = await client.query(
            `INSERT INTO chat_sessions (user_id, title) VALUES ($1, $2) RETURNING id`,
            [req.user.id, (result.page.title || 'New Scrape').slice(0, 120)]
          );
          sid = created.rows[0].id;
        }
      } else {
        const check = await client.query(
          `SELECT id FROM chat_sessions WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
          [sid, req.user.id]
        );
        if (!check.rows[0]) {
          const err = new Error('Session not found');
          err.statusCode = 404;
          throw err;
        }
      }

      await client.query(
        `INSERT INTO session_pages (session_id, page_id, role)
         VALUES ($1, $2, $3)
         ON CONFLICT (session_id, page_id) DO NOTHING`,
        [sid, result.pageId, mode === 'replace' ? 'primary' : 'appended']
      );

      await client.query(
        `INSERT INTO chat_messages (session_id, sender, content) VALUES ($1, 'ai', $2)`,
        [sid, statusText]
      );

      return sid;
    });

    const { rows: sessionPages } = await query(
      `SELECT p.original_url AS url, p.title, COUNT(pc.id)::int AS "chunkCount"
       FROM session_pages sp
       JOIN scraped_pages p ON p.id = sp.page_id
       LEFT JOIN page_chunks pc ON pc.page_id = p.id
       WHERE sp.session_id = $1
       GROUP BY p.id, sp.role, sp.added_at
       ORDER BY (sp.role = 'primary') DESC, sp.added_at ASC`,
      [activeSessionId]
    );

    await cacheDel(`session:v1:${req.user.id}:${activeSessionId}`);
    return res.json({
      sessionId: activeSessionId,
      data: result.page,
      cacheSource: result.cacheSource,
      contentChanged: result.contentChanged,
      sources: sessionPages,
      statusMessage: statusText,
    });
  } catch (error) {
    const code = error.statusCode || 500;
    console.error('[Scrape error]', error.message);
    return res.status(code).json({ error: code === 500 ? 'Scraping failed: ' + error.message : error.message });
  }
});

export default router;
