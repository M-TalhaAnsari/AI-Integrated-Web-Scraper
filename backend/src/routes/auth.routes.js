import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query, isDbConfigured } from '../config/db.js';
import { blacklistToken } from '../config/redis.js';
import { requireAuth, signAccessToken, rateLimit } from '../middleware/auth.middleware.js';
import { EMAIL_RE } from '../utils/validators.js';

const router = Router();

function sanitizeUser(row) {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    role: row.role,
    preferences: row.preferences,
    createdAt: row.created_at,
  };
}

router.post('/register', rateLimit('auth-register', 10, 60), async (req, res) => {
  if (!isDbConfigured()) {
    return res.status(503).json({ error: 'Database not configured. Add DATABASE_URL to backend/.env.' });
  }

  const username = String(req.body?.username || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (username.length < 3 || username.length > 40) {
    return res.status(400).json({ error: 'Username must be 3 to 40 characters.' });
  }
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    const { rows } = await query(
      `INSERT INTO users (username, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, username, email, role, preferences, created_at`,
      [username, email, passwordHash]
    );
    const user = sanitizeUser(rows[0]);
    const token = signAccessToken(user);

    await query(
      `INSERT INTO audit_logs (user_id, action, status_code) VALUES ($1, 'register', 201)`,
      [user.id]
    ).catch(() => {});

    return res.status(201).json({ token, user });
  } catch (err) {
    if (err.code === '23505') {
      const field = err.constraint?.includes('email') ? 'Email' : 'Username';
      return res.status(409).json({ error: `${field} is already registered.` });
    }
    if (err.code === '23514') {
      return res.status(400).json({ error: 'Invalid registration input.' });
    }
    console.error('[Register error]', err.message);
    return res.status(500).json({ error: 'Registration failed.' });
  }
});

router.post('/login', rateLimit('auth-login', 20, 60), async (req, res) => {
  if (!isDbConfigured()) {
    return res.status(503).json({ error: 'Database not configured. Add DATABASE_URL to backend/.env.' });
  }

  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  try {
    const { rows } = await query(
      `SELECT id, username, email, password_hash, role, preferences, created_at
       FROM users WHERE email = $1`,
      [email]
    );
    const row = rows[0];
    if (!row || !row.password_hash || !(await bcrypt.compare(password, row.password_hash))) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const user = sanitizeUser(row);
    const token = signAccessToken(user);

    await query(
      `INSERT INTO audit_logs (user_id, action, status_code) VALUES ($1, 'login', 200)`,
      [user.id]
    ).catch(() => {});

    return res.json({ token, user });
  } catch (err) {
    console.error('[Login error]', err.message);
    return res.status(500).json({ error: 'Login failed.' });
  }
});

router.post('/google', rateLimit('auth-google', 20, 60), async (req, res) => {
  if (!isDbConfigured()) {
    return res.status(503).json({ error: 'Database not configured. Add DATABASE_URL to backend/.env.' });
  }

  const credential = String(req.body?.credential || '').trim();
  if (!credential) {
    return res.status(400).json({ error: 'Google credential token is required.' });
  }

  try {
    const verifyRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!verifyRes.ok) {
      return res.status(401).json({ error: 'Invalid Google token.' });
    }
    const payload = await verifyRes.json();

    const expectedClientId = process.env.GOOGLE_CLIENT_ID?.trim();
    if (expectedClientId && payload.aud !== expectedClientId) {
      return res.status(401).json({ error: 'Google token audience mismatch.' });
    }
    if (payload.email_verified !== 'true' || !payload.email || !payload.sub) {
      return res.status(401).json({ error: 'Google account email is not verified.' });
    }

    const email = payload.email.toLowerCase();
    const googleId = payload.sub;
    const avatarUrl = payload.picture || null;

    const existing = await query(
      `SELECT id, username, email, role, preferences, created_at, google_id
       FROM users WHERE google_id = $1 OR email = $2 LIMIT 1`,
      [googleId, email]
    );

    let userRow = existing.rows[0];
    let action = 'google_login';

    if (userRow) {
      if (!userRow.google_id) {
        const updated = await query(
          `UPDATE users SET google_id = $1, avatar_url = COALESCE(avatar_url, $2)
           WHERE id = $3
           RETURNING id, username, email, role, preferences, created_at`,
          [googleId, avatarUrl, userRow.id]
        );
        userRow = updated.rows[0];
      }
    } else {
      action = 'google_register';
      const baseName = (payload.name || email.split('@')[0] || 'user')
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '_')
        .slice(0, 28);
      const candidate = baseName.length >= 3 ? baseName : `user_${baseName}`;
      const suffix = Math.floor(1000 + Math.random() * 9000);

      try {
        const ins = await query(
          `INSERT INTO users (username, email, google_id, avatar_url)
           VALUES ($1, $2, $3, $4)
           RETURNING id, username, email, role, preferences, created_at`,
          [candidate, email, googleId, avatarUrl]
        );
        userRow = ins.rows[0];
      } catch (insErr) {
        if (insErr.code !== '23505') throw insErr;
        const insRetry = await query(
          `INSERT INTO users (username, email, google_id, avatar_url)
           VALUES ($1, $2, $3, $4)
           RETURNING id, username, email, role, preferences, created_at`,
          [`${candidate.slice(0, 32)}_${suffix}`, email, googleId, avatarUrl]
        );
        userRow = insRetry.rows[0];
      }
    }

    const user = sanitizeUser(userRow);
    const token = signAccessToken(user);

    await query(
      `INSERT INTO audit_logs (user_id, action, status_code) VALUES ($1, $2, 200)`,
      [user.id, action]
    ).catch(() => {});

    return res.json({ token, user });
  } catch (err) {
    console.error('[Google auth error]', err.message);
    return res.status(500).json({ error: 'Google sign-in failed.' });
  }
});

router.post('/logout', requireAuth, async (req, res) => {
  const ttl = (req.user.exp || 0) - Math.floor(Date.now() / 1000);
  if (ttl > 0) {
    await blacklistToken(req.user.jti, ttl);
  }
  return res.json({ success: true });
});

router.get('/me', requireAuth, async (req, res) => {
  try {
    const [{ rows }, limitRes] = await Promise.all([
      query(
        `SELECT u.id, u.username, u.email, u.role, u.preferences, u.created_at,
                s.active_sessions, s.linked_pages, s.total_messages, s.cache_hits, s.live_scrapes
         FROM users u
         LEFT JOIN user_dashboard_stats s ON s.user_id = u.id
         WHERE u.id = $1`,
        [req.user.id]
      ),
      query(
        `SELECT COUNT(*)::int AS used_today
         FROM audit_logs
         WHERE user_id = $1
           AND action IN ('scrape_live', 'cache_hit')
           AND created_at >= CURRENT_DATE`,
        [req.user.id]
      ),
    ]);
    if (!rows[0]) {
      return res.status(404).json({ error: 'User not found.' });
    }
    const r = rows[0];
    const dailyMax = 15;
    const usedToday = Number(limitRes.rows[0]?.used_today || 0);
    return res.json({
      user: sanitizeUser(r),
      stats: {
        activeSessions: Number(r.active_sessions || 0),
        linkedPages: Number(r.linked_pages || 0),
        totalMessages: Number(r.total_messages || 0),
        cacheHits: Number(r.cache_hits || 0),
        liveScrapes: Number(r.live_scrapes || 0),
      },
      limits: {
        plan: 'Free',
        dailyMax,
        usedToday,
        remaining: Math.max(0, dailyMax - usedToday),
      },
    });
  } catch (err) {
    console.error('[Profile error]', err.message);
    return res.status(500).json({ error: 'Failed to load profile.' });
  }
});

router.patch('/preferences', requireAuth, async (req, res) => {
  const patch = {};
  if (req.body?.chatWidth !== undefined) {
    const w = Number(req.body.chatWidth);
    if (!Number.isFinite(w) || w < 20 || w > 70) {
      return res.status(400).json({ error: 'chatWidth must be between 20 and 70.' });
    }
    patch.chatWidth = Math.round(w);
  }
  if (req.body?.preferredModel !== undefined) {
    if (!['gemini', 'groq'].includes(req.body.preferredModel)) {
      return res.status(400).json({ error: 'preferredModel must be gemini or groq.' });
    }
    patch.preferredModel = req.body.preferredModel;
  }
  if (req.body?.theme !== undefined) {
    if (!['light', 'dark'].includes(req.body.theme)) {
      return res.status(400).json({ error: 'theme must be light or dark.' });
    }
    patch.theme = req.body.theme;
  }
  if (Object.keys(patch).length === 0) {
    return res.status(400).json({ error: 'No valid preference fields provided.' });
  }

  try {
    const { rows } = await query(
      `UPDATE users
       SET preferences = preferences || $1::jsonb
       WHERE id = $2
       RETURNING id, username, email, role, preferences, created_at`,
      [JSON.stringify(patch), req.user.id]
    );
    return res.json({ user: sanitizeUser(rows[0]) });
  } catch (err) {
    console.error('[Preferences error]', err.message);
    return res.status(500).json({ error: 'Failed to update preferences.' });
  }
});

router.patch('/profile', requireAuth, async (req, res) => {
  const username = String(req.body?.username || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();

  if (username.length < 3 || username.length > 40) {
    return res.status(400).json({ error: 'Username must be 3 to 40 characters.' });
  }
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }

  try {
    const { rows } = await query(
      `UPDATE users
       SET username = $1, email = $2
       WHERE id = $3
       RETURNING id, username, email, role, preferences, created_at`,
      [username, email, req.user.id]
    );
    return res.json({ user: sanitizeUser(rows[0]) });
  } catch (err) {
    if (err.code === '23505') {
      const field = err.constraint?.includes('email') ? 'Email' : 'Username';
      return res.status(409).json({ error: `${field} is already taken.` });
    }
    console.error('[Profile update error]', err.message);
    return res.status(500).json({ error: 'Failed to update profile.' });
  }
});

router.patch('/password', requireAuth, async (req, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  const confirmPassword = req.body?.confirmPassword;
  if (!currentPassword || newPassword.length < 6) {
    return res.status(400).json({ error: 'Current password and new password (min 6 chars) are required.' });
  }
  if (confirmPassword !== undefined && confirmPassword !== newPassword) {
    return res.status(400).json({ error: 'New password and confirmation do not match.' });
  }

  try {
    const { rows } = await query(`SELECT password_hash FROM users WHERE id = $1`, [req.user.id]);
    if (!rows[0] || !(await bcrypt.compare(currentPassword, rows[0].password_hash))) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }
    const newHash = await bcrypt.hash(newPassword, 10);
    await query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [newHash, req.user.id]);
    return res.json({ success: true });
  } catch (err) {
    console.error('[Password update error]', err.message);
    return res.status(500).json({ error: 'Failed to update password.' });
  }
});

export default router;
