CREATE TABLE IF NOT EXISTS player_profiles (
  user_key TEXT PRIMARY KEY,
  access_sub TEXT,
  java_uuid TEXT UNIQUE,
  java_name TEXT,
  bedrock_xuid TEXT UNIQUE,
  bedrock_floodgate_uuid TEXT UNIQUE,
  bedrock_gamertag TEXT,
  is_blocked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS whitelist_overrides (
  uuid TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  added_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
