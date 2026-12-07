import Redis from 'ioredis';

let client = null;
let ready = false;
let warnedOnce = false;
const memoryFallbackBlacklist = new Map();
const memoryFallbackLimits = new Map();

function initRedis() {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return null;

  const isTls = url.startsWith('rediss://');
  const redis = new Redis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 5000,
    retryStrategy: (times) => (times > 3 ? null : Math.min(times * 500, 2000)),
    ...(isTls ? { tls: { rejectUnauthorized: false } } : {}),
  });

  redis.on('ready', () => {
    ready = true;
    warnedOnce = false;
    console.log('[Redis] Connected & ready.');
  });
  redis.on('close', () => {
    ready = false;
  });
  redis.on('error', (err) => {
    ready = false;
    if (!warnedOnce) {
      warnedOnce = true;
      const reason = err?.message || err?.code || 'Connection refused';
      console.warn(`[Redis warning] ${reason} — falling back to Neon/in-memory mode.`);
    }
  });

  redis.connect().catch(() => {});
  return redis;
}

client = initRedis();

export function isRedisConfigured() {
  return Boolean(process.env.REDIS_URL?.trim());
}

export function isRedisReady() {
  return Boolean(client && ready);
}

export async function cacheGet(key) {
  if (!isRedisReady()) return null;
  try {
    const raw = await client.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function cacheSet(key, value, ttlSeconds = 300) {
  if (!isRedisReady()) return false;
  try {
    await client.set(key, JSON.stringify(value), 'EX', Math.max(1, Math.floor(ttlSeconds)));
    return true;
  } catch {
    return false;
  }
}

export async function cacheDel(key) {
  if (!isRedisReady()) return false;
  try {
    await client.del(key);
    return true;
  } catch {
    return false;
  }
}

/** Revoke a JWT by its jti until its natural expiration. */
export async function blacklistToken(jti, ttlSeconds) {
  if (!jti || ttlSeconds <= 0) return;
  const ttl = Math.ceil(ttlSeconds);
  if (isRedisReady()) {
    try {
      await client.set(`auth:bl:${jti}`, '1', 'EX', ttl);
      return;
    } catch {
      // fall through to memory fallback
    }
  }
  memoryFallbackBlacklist.set(jti, Date.now() + ttl * 1000);
}

export async function isTokenBlacklisted(jti) {
  if (!jti) return false;
  if (isRedisReady()) {
    try {
      return (await client.exists(`auth:bl:${jti}`)) === 1;
    } catch {
      // fall through
    }
  }
  const expiresAt = memoryFallbackBlacklist.get(jti);
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    memoryFallbackBlacklist.delete(jti);
    return false;
  }
  return true;
}

/** Fixed-window rate limiter (Redis INCR+EXPIRE with in-memory fallback). */
export async function checkRateLimit(bucketKey, limit, windowSeconds) {
  if (isRedisReady()) {
    try {
      const key = `rl:${bucketKey}`;
      const count = await client.incr(key);
      if (count === 1) await client.expire(key, windowSeconds);
      return { allowed: count <= limit, remaining: Math.max(0, limit - count) };
    } catch {
      // fall through
    }
  }

  const now = Date.now();
  const entry = memoryFallbackLimits.get(bucketKey);
  if (!entry || now > entry.resetAt) {
    memoryFallbackLimits.set(bucketKey, { count: 1, resetAt: now + windowSeconds * 1000 });
    return { allowed: true, remaining: limit - 1 };
  }
  entry.count += 1;
  return { allowed: entry.count <= limit, remaining: Math.max(0, limit - entry.count) };
}
