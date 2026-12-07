import { Router } from 'express';
import { query } from '../config/db.js';
import { requireAuth } from '../middleware/auth.middleware.js';

const router = Router();

router.get('/', requireAuth, async (req, res) => {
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

export default router;
