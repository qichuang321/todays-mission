-- Allow more than one community post per device per day.
--
-- The original posts table declared UNIQUE(device_id, local_date). SQLite
-- cannot drop an inline table constraint, so rebuild the table in place while
-- preserving every existing row, like, and image reference.
--
-- Apply with:
--   wrangler d1 execute todays-mission --remote --file worker/migrations/001_allow_multiple_posts.sql

ALTER TABLE posts RENAME TO posts_old;

CREATE TABLE posts (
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
  reviewed_at TEXT
);

INSERT INTO posts (
  id, device_id, alias, mission_id, mission_en, mission_zh, category, hidden,
  text, image_path, status, is_example, local_date, created_at, reviewed_at
)
SELECT
  id, device_id, alias, mission_id, mission_en, mission_zh, category, hidden,
  text, image_path, status, is_example, local_date, created_at, reviewed_at
FROM posts_old;

DROP TABLE posts_old;

CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status, created_at);
CREATE INDEX IF NOT EXISTS idx_posts_device ON posts(device_id, created_at);
