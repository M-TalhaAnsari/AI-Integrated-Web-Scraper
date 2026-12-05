import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { isTokenBlacklisted, checkRateLimit } from '../config/redis.js';

let warnedSecret = false;

export function getJwtSecret() {
  const secret = process.env.JWT_SECRET?.trim();
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be set in production');
  }
  if (!warnedSecret) {
    console.warn('[Auth] JWT_SECRET not set in .env; using temporary dev fallback.');
    warnedSecret = true;
  }
  return 'dev-only-insecure-secret-change-in-env';
}

export function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      username: user.username,
      role: user.role,
      jti: crypto.randomUUID(),
    },
    getJwtSecret(),
    { expiresIn: '7d' }
  );
}

export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const token = header.slice(7).trim();
  if (!token) {
    return res.status(401).json({ error: 'Authentication token missing' });
  }

  try {
    const payload = jwt.verify(token, getJwtSecret());
    if (await isTokenBlacklisted(payload.jti)) {
      return res.status(401).json({ error: 'Session expired. Please log in again.' });
    }
    req.user = {
      id: payload.sub,
      email: payload.email,
      username: payload.username,
      role: payload.role,
      jti: payload.jti,
      exp: payload.exp,
    };
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function rateLimit(action, limit, windowSeconds) {
  return async (req, res, next) => {
    const identity = req.user?.id || req.ip || 'anon';
    const result = await checkRateLimit(`${action}:${identity}`, limit, windowSeconds);
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));
    if (!result.allowed) {
      res.setHeader('Retry-After', String(windowSeconds));
      return res.status(429).json({ error: 'Too many requests. Please slow down.' });
    }
    next();
  };
}
