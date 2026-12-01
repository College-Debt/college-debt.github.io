CREATE TABLE IF NOT EXISTS paintings (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  texture_sha TEXT NOT NULL DEFAULT '',
  submitted_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_paintings_submitted_by ON paintings(submitted_by);
