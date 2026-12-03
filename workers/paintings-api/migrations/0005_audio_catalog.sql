CREATE TABLE IF NOT EXISTS music_discs (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  duration_seconds REAL NOT NULL,
  comparator_output INTEGER NOT NULL DEFAULT 15,
  disc_color INTEGER NOT NULL DEFAULT 16777215,
  audio_sha TEXT NOT NULL DEFAULT '',
  audio_bytes INTEGER NOT NULL DEFAULT 0,
  submitted_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_music_discs_submitted_by ON music_discs(submitted_by);

CREATE TABLE IF NOT EXISTS goat_horns (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  duration_seconds REAL NOT NULL,
  use_duration REAL NOT NULL DEFAULT 7.0,
  range REAL NOT NULL DEFAULT 256.0,
  audio_sha TEXT NOT NULL DEFAULT '',
  audio_bytes INTEGER NOT NULL DEFAULT 0,
  submitted_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_goat_horns_submitted_by ON goat_horns(submitted_by);

CREATE TABLE IF NOT EXISTS pack_releases (
  repo TEXT PRIMARY KEY,
  tag_name TEXT NOT NULL DEFAULT '',
  zip_bytes INTEGER NOT NULL DEFAULT 0,
  download_url TEXT NOT NULL DEFAULT '',
  checked_at TEXT NOT NULL
);
