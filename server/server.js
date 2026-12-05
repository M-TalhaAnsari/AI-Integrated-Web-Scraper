import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { indexPageToDb, ask } from './rag.js';
import { initDatabase } from './db/init.js';
import { checkDbHealth, query, withTransaction } from './db/pool.js';
import { isRedisConfigured, isRedisReady } from './cache/redis.js';
import { getCachedOrScrape } from './services/pageCache.js';
import authRoutes from './routes/auth.js';
import sessionRoutes from './routes/sessions.js';
import workspaceRoutes from './routes/workspace.js';
import { requireAuth, rateLimit } from './middleware/auth.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

app.use((err, _req, res, next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body' });
  }
  next(err);
});

app.get('/api/health', async (_req, res) => {
  const db = await checkDbHealth();
  res.json({
    status: 'ok',
    db,
    redis: { configured: isRedisConfigured(), ready: isRedisReady() },
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/sessions', sessionRoutes);
app.use('/api/workspace', workspaceRoutes);

// Global PostgreSQL Full-Text Search across all scraped pages in user's active sessions
app.get('/api/search', requireAuth, async (req, res) => {
  const q = String(req.query?.q || '').trim();
  if (q.length < 2) {
    return res.status(400).json({ error: 'Search query must be at least 2 characters.' });
  }
  try {
    const { rows } = await query(
      `SELECT DISTINCT ON (cs.id, p.id)
         cs.id AS "sessionId",
         cs.title AS "sessionTitle",
         p.title AS "pageTitle",
         p.original_url AS url,
         ts_rank_cd(p.search_tsv, websearch_to_tsquery('english', $2)) AS rank,
         ts_headline('english', p.full_text, websearch_to_tsquery('english', $2), 'StartSel=[[, StopSel=]], MaxWords=28, MinWords=12') AS snippet
       FROM chat_sessions cs
       JOIN session_pages sp ON sp.session_id = cs.id
       JOIN scraped_pages p ON p.id = sp.page_id
       WHERE cs.user_id = $1
         AND cs.deleted_at IS NULL
         AND p.search_tsv @@ websearch_to_tsquery('english', $2)
       ORDER BY cs.id, p.id, rank DESC
       LIMIT 20`,
      [req.user.id, q]
    );
    return res.json({ results: rows });
  } catch (err) {
    console.error('[Global search error]', err.message);
    return res.status(500).json({ error: 'Search failed.' });
  }
});

// Scrape a website (Redis -> Neon cache -> Live scrape) + persist pgvector chunks
app.post('/api/scrape', requireAuth, rateLimit('scrape', 30, 60), async (req, res) => {
  try {
    const { url, mode = 'replace', sessionId = null, forceRefresh = false } = req.body;
    if (!['replace', 'append'].includes(mode)) {
      return res.status(400).json({ error: 'Invalid scrape mode' });
    }
    if (sessionId && !UUID_RE.test(sessionId)) {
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

    res.json({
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
    res.status(code).json({ error: code === 500 ? 'Scraping failed: ' + error.message : error.message });
  }
});

// Ask the chatbot a question using persistent pgvector + FTS hybrid RAG
app.post('/api/chat', requireAuth, rateLimit('chat', 60, 60), async (req, res) => {
  try {
    const { message, sessionId = null } = req.body;
    if (!message?.trim()) return res.status(400).json({ error: 'Message cannot be empty' });
    if (sessionId && !UUID_RE.test(sessionId)) {
      return res.status(400).json({ error: 'Invalid sessionId' });
    }

    let activeSessionId = sessionId;
    if (activeSessionId) {
      const check = await query(
        `SELECT id FROM chat_sessions WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
        [activeSessionId, req.user.id]
      );
      if (!check.rows[0]) {
        return res.status(404).json({ error: 'Session not found' });
      }
    } else {
      const created = await query(
        `INSERT INTO chat_sessions (user_id, title) VALUES ($1, $2) RETURNING id`,
        [req.user.id, message.trim().slice(0, 60)]
      );
      activeSessionId = created.rows[0].id;
    }

    const userPrefRes = await query(
      `SELECT preferences->>'preferredModel' AS preferred_model FROM users WHERE id = $1`,
      [req.user.id]
    );
    const preferredModel = userPrefRes.rows[0]?.preferred_model || 'gemini';

    await query(
      `INSERT INTO chat_messages (session_id, sender, content) VALUES ($1, 'user', $2)`,
      [activeSessionId, message.trim()]
    );

    const result = await ask(activeSessionId, message.trim(), preferredModel);

    await query(
      `INSERT INTO chat_messages (session_id, sender, content, used_sources, cited_chunk_ids, model_used, latency_ms)
       VALUES ($1, 'ai', $2, $3, $4::int[], $5, $6)`,
      [
        activeSessionId,
        result.reply,
        result.usedSources,
        result.citedChunkIds || [],
        result.modelUsed,
        result.latencyMs,
      ]
    );

    await query(
      `INSERT INTO audit_logs (user_id, action, status_code, duration_ms, metadata)
       VALUES ($1, 'chat', 200, $2, $3::jsonb)`,
      [req.user.id, result.latencyMs, JSON.stringify({ modelUsed: result.modelUsed, usedSources: result.usedSources })]
    ).catch(() => {});

    res.json({ ...result, sessionId: activeSessionId });
  } catch (error) {
    console.error('[Chat error]', error.message);
    res.status(500).json({ error: 'Chat failed: ' + error.message });
  }
});

app.post('/api/reset', requireAuth, (_req, res) => {
  res.json({ success: true });
});

const PORT = process.env.PORT || 5000;

initDatabase().catch((err) => {
  console.error('[DB init warning]', err.message);
});

app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
