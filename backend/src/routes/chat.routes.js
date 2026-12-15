import { Router } from 'express';
import { query } from '../config/db.js';
import { cacheDel } from '../config/redis.js';
import { requireAuth, rateLimit } from '../middleware/auth.middleware.js';
import { ask } from '../services/rag.service.js';
import { isValidUuid } from '../utils/validators.js';

const router = Router();

router.post('/', requireAuth, rateLimit('chat', 60, 60), async (req, res) => {
  try {
    const { message = '', sessionId = null, image = null } = req.body;
    const cleanMsg = String(message || '').trim();
    const validImage = typeof image === 'string' && /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(image)
      ? image
      : null;

    if (!cleanMsg && !validImage) {
      return res.status(400).json({ error: 'Message or image is required' });
    }
    const effectiveQuestion = cleanMsg || 'Describe and analyze this image.';
    if (sessionId && !isValidUuid(sessionId)) {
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
        [req.user.id, effectiveQuestion.slice(0, 60)]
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
      [activeSessionId, validImage ? `${effectiveQuestion} [Image attached]` : effectiveQuestion]
    );

    const result = await ask(activeSessionId, effectiveQuestion, preferredModel, validImage);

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

    await cacheDel(`session:v1:${req.user.id}:${activeSessionId}`);
    return res.json({ ...result, sessionId: activeSessionId });
  } catch (error) {
    console.error('[Chat error]', error.message);
    return res.status(500).json({ error: 'Chat failed: ' + error.message });
  }
});

export default router;
