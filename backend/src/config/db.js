import pg from 'pg';

const { Pool } = pg;

let pool = null;

function buildPool() {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) return null;

  const isLocal =
    connectionString.includes('localhost') ||
    connectionString.includes('127.0.0.1');

  const p = new Pool({
    connectionString,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

  // Prevent unhandled idle client errors (e.g., Neon serverless scale-to-zero)
  p.on('error', (err) => {
    console.error('[PostgreSQL pool error]', err.message);
  });

  return p;
}

export function isDbConfigured() {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function getPool() {
  if (!pool) {
    pool = buildPool();
  }
  if (!pool) {
    const err = new Error('DATABASE_URL is not configured in backend/.env');
    err.statusCode = 503;
    throw err;
  }
  return pool;
}

export async function query(text, params = []) {
  return getPool().query(text, params);
}

/** Run multiple queries inside a single ACID transaction with automatic rollback. */
export async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function checkDbHealth() {
  if (!isDbConfigured()) return { configured: false, connected: false };
  try {
    await query('SELECT 1');
    return { configured: true, connected: true };
  } catch (err) {
    return { configured: true, connected: false, error: err.message };
  }
}
