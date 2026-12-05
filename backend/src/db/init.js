import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPool, isDbConfigured } from '../config/db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Apply idempotent schema.sql to Neon PostgreSQL. */
export async function initDatabase() {
  if (!isDbConfigured()) {
    console.warn('[DB] Skipping schema init: DATABASE_URL is not set.');
    return false;
  }
  const schemaPath = join(__dirname, '..', 'config', 'schema.sql');
  const sql = await readFile(schemaPath, 'utf8');
  await getPool().query(sql);
  console.log('[DB] PostgreSQL schema verified & ready.');
  return true;
}

// Allow running directly via: node src/db/init.js
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await import('dotenv/config');
  try {
    const ok = await initDatabase();
    process.exit(ok ? 0 : 1);
  } catch (err) {
    console.error('[DB init failed]', err.message);
    process.exit(1);
  }
}
