-- Today's Mission — Cloudflare D1 schema
-- Apply with: wrangler d1 execute todays-mission --remote --file worker/schema.sql

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS missions (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  en TEXT NOT NULL DEFAULT '',
  zh TEXT NOT NULL DEFAULT '',
  hidden INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'approved',
  source TEXT NOT NULL DEFAULT 'seed',
  submitted_by TEXT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);

CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  alias TEXT NOT NULL,
  mission_id TEXT,
  mission_en TEXT NOT NULL DEFAULT '',
  mission_zh TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  text TEXT NOT NULL,
  image_path TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  is_example INTEGER NOT NULL DEFAULT 0,
  local_date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  UNIQUE(device_id, local_date)
);

CREATE TABLE IF NOT EXISTS post_likes (
  post_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (post_id, device_id)
);

CREATE TABLE IF NOT EXISTS event_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  type TEXT NOT NULL,
  mission_id TEXT,
  local_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_event_complete
  ON event_log(device_id, type, local_date, mission_id)
  WHERE type = 'complete';
CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status, created_at);
CREATE INDEX IF NOT EXISTS idx_posts_device ON posts(device_id, created_at);
CREATE INDEX IF NOT EXISTS idx_event_day ON event_log(local_date, type);
