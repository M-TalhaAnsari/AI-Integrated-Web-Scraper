-- Enable Neon extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

-- 1. Users & Preferences
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username VARCHAR(40) UNIQUE NOT NULL CHECK (char_length(trim(username)) >= 3),
  email VARCHAR(255) UNIQUE NOT NULL CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  password_hash TEXT,
  google_id TEXT UNIQUE,
  avatar_url TEXT,
  role VARCHAR(20) NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  preferences JSONB NOT NULL DEFAULT '{"chatWidth": 40, "preferredModel": "gemini"}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotent column migrations for existing deployments
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT UNIQUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;

-- 2. Global Smart Cache for Scraped Websites
CREATE TABLE IF NOT EXISTS scraped_pages (
  id SERIAL PRIMARY KEY,
  normalized_url TEXT UNIQUE NOT NULL CHECK (normalized_url ~* '^https?://'),
  original_url TEXT NOT NULL,
  domain TEXT NOT NULL,
  title TEXT NOT NULL,
  meta_description TEXT NOT NULL DEFAULT '',
  headings JSONB NOT NULL DEFAULT '[]'::jsonb,
  paragraphs JSONB NOT NULL DEFAULT '[]'::jsonb,
  links JSONB NOT NULL DEFAULT '[]'::jsonb,
  full_text TEXT NOT NULL,
  content_hash CHAR(64) NOT NULL,
  stats JSONB NOT NULL DEFAULT '{}'::jsonb,
  search_tsv TSVECTOR,
  scrape_count INT NOT NULL DEFAULT 1 CHECK (scrape_count >= 1),
  scraped_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours')
);

-- 3. Persistent RAG Chunks & pgvector Embeddings
CREATE TABLE IF NOT EXISTS page_chunks (
  id SERIAL PRIMARY KEY,
  page_id INT NOT NULL REFERENCES scraped_pages(id) ON DELETE CASCADE,
  chunk_index INT NOT NULL CHECK (chunk_index >= 0),
  content TEXT NOT NULL,
  embedding VECTOR,
  search_tsv TSVECTOR,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (page_id, chunk_index)
);

-- 4. Scraped Images & Inline SVG Charts
CREATE TABLE IF NOT EXISTS page_images (
  id SERIAL PRIMARY KEY,
  page_id INT NOT NULL REFERENCES scraped_pages(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  alt_text TEXT NOT NULL DEFAULT '',
  media_type VARCHAR(20) NOT NULL DEFAULT 'image' CHECK (media_type IN ('image', 'svg_chart')),
  svg_markup TEXT,
  width INT,
  height INT,
  is_hero BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (page_id, image_url)
);

-- 5. Scraped HTML Tables (for interactive charts)
CREATE TABLE IF NOT EXISTS page_tables (
  id SERIAL PRIMARY KEY,
  page_id INT NOT NULL REFERENCES scraped_pages(id) ON DELETE CASCADE,
  table_index INT NOT NULL CHECK (table_index >= 0),
  caption TEXT NOT NULL DEFAULT '',
  headers JSONB NOT NULL DEFAULT '[]'::jsonb,
  rows JSONB NOT NULL DEFAULT '[]'::jsonb,
  UNIQUE (page_id, table_index)
);

-- 6. User Chat & Scrape Workspaces
CREATE TABLE IF NOT EXISTS chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'New Scrape Session',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

-- 7. M:N Bridge: Workspaces <-> Scraped Pages
CREATE TABLE IF NOT EXISTS session_pages (
  session_id UUID NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  page_id INT NOT NULL REFERENCES scraped_pages(id) ON DELETE CASCADE,
  role VARCHAR(15) NOT NULL DEFAULT 'primary' CHECK (role IN ('primary', 'appended')),
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (session_id, page_id)
);

-- 8. Persistent Chat Messages
CREATE TABLE IF NOT EXISTS chat_messages (
  id SERIAL PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  sender VARCHAR(10) NOT NULL CHECK (sender IN ('user', 'ai')),
  content TEXT NOT NULL,
  used_sources BOOLEAN NOT NULL DEFAULT FALSE,
  cited_chunk_ids INT[] NOT NULL DEFAULT '{}',
  model_used VARCHAR(60),
  latency_ms INT CHECK (latency_ms IS NULL OR latency_ms >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Saved User Graphs built from Scraped Tables
CREATE TABLE IF NOT EXISTS saved_charts (
  id SERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  table_id INT NOT NULL REFERENCES page_tables(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  chart_type VARCHAR(20) NOT NULL CHECK (chart_type IN ('bar', 'line', 'pie')),
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Collections / Folders for Organizing History
CREATE TABLE IF NOT EXISTS collections (
  id SERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(60) NOT NULL,
  color VARCHAR(20) NOT NULL DEFAULT '#2563eb',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, name)
);

CREATE TABLE IF NOT EXISTS collection_sessions (
  collection_id INT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  PRIMARY KEY (collection_id, session_id)
);

-- 11. Audit & Telemetry Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(40) NOT NULL,
  target_url TEXT,
  status_code INT,
  duration_ms INT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes (B-Tree, Partial, GIN)
CREATE INDEX IF NOT EXISTS idx_scraped_pages_domain ON scraped_pages(domain);
CREATE INDEX IF NOT EXISTS idx_scraped_pages_tsv ON scraped_pages USING GIN(search_tsv);
CREATE INDEX IF NOT EXISTS idx_page_chunks_page ON page_chunks(page_id);
CREATE INDEX IF NOT EXISTS idx_page_chunks_tsv ON page_chunks USING GIN(search_tsv);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_active ON chat_sessions(user_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id, created_at DESC);

-- Triggers & Functions
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_sessions_updated_at ON chat_sessions;
CREATE TRIGGER trg_sessions_updated_at
  BEFORE UPDATE ON chat_sessions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE OR REPLACE FUNCTION touch_session_on_message()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE chat_sessions SET updated_at = NOW() WHERE id = NEW.session_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_chat_messages_touch_session ON chat_messages;
CREATE TRIGGER trg_chat_messages_touch_session
  AFTER INSERT ON chat_messages
  FOR EACH ROW EXECUTE FUNCTION touch_session_on_message();

CREATE OR REPLACE FUNCTION update_scraped_page_tsv()
RETURNS TRIGGER AS $$
BEGIN
  NEW.search_tsv =
    setweight(to_tsvector('english', COALESCE(NEW.title, '')), 'A') ||
    setweight(to_tsvector('english', COALESCE(NEW.meta_description, '')), 'B') ||
    setweight(to_tsvector('english', left(COALESCE(NEW.full_text, ''), 200000)), 'C');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_scraped_pages_tsv ON scraped_pages;
CREATE TRIGGER trg_scraped_pages_tsv
  BEFORE INSERT OR UPDATE OF title, meta_description, full_text ON scraped_pages
  FOR EACH ROW EXECUTE FUNCTION update_scraped_page_tsv();

CREATE OR REPLACE FUNCTION update_page_chunk_tsv()
RETURNS TRIGGER AS $$
BEGIN
  NEW.search_tsv = to_tsvector('english', COALESCE(NEW.content, ''));
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_page_chunks_tsv ON page_chunks;
CREATE TRIGGER trg_page_chunks_tsv
  BEFORE INSERT OR UPDATE OF content ON page_chunks
  FOR EACH ROW EXECUTE FUNCTION update_page_chunk_tsv();

-- Aggregated User Dashboard View
CREATE OR REPLACE VIEW user_dashboard_stats AS
SELECT
  u.id AS user_id,
  u.username,
  COUNT(DISTINCT cs.id) FILTER (WHERE cs.deleted_at IS NULL) AS active_sessions,
  COUNT(DISTINCT sp.page_id) AS linked_pages,
  COUNT(DISTINCT cm.id) AS total_messages,
  COUNT(DISTINCT al.id) FILTER (WHERE al.action = 'cache_hit') AS cache_hits,
  COUNT(DISTINCT al.id) FILTER (WHERE al.action = 'scrape_live') AS live_scrapes
FROM users u
LEFT JOIN chat_sessions cs ON cs.user_id = u.id
LEFT JOIN session_pages sp ON sp.session_id = cs.id AND cs.deleted_at IS NULL
LEFT JOIN chat_messages cm ON cm.session_id = cs.id AND cs.deleted_at IS NULL
LEFT JOIN audit_logs al ON al.user_id = u.id
GROUP BY u.id, u.username;
