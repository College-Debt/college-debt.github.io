CREATE TABLE player_profiles_v2 (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  access_sub TEXT,
  java_uuid TEXT UNIQUE,
  java_name TEXT,
  bedrock_xuid TEXT UNIQUE,
  bedrock_floodgate_uuid TEXT UNIQUE,
  bedrock_gamertag TEXT,
  note TEXT NOT NULL DEFAULT '',
  is_blocked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO player_profiles_v2 (
  id, email, access_sub, java_uuid, java_name,
  bedrock_xuid, bedrock_floodgate_uuid, bedrock_gamertag,
  note, is_blocked, created_at, updated_at
)
SELECT
  user_key, lower(trim(user_key)), access_sub, java_uuid, java_name,
  bedrock_xuid, bedrock_floodgate_uuid, bedrock_gamertag,
  '', is_blocked, created_at, updated_at
FROM player_profiles;

INSERT OR IGNORE INTO player_profiles_v2 (
  id, email, access_sub, java_uuid, java_name,
  bedrock_xuid, bedrock_floodgate_uuid, bedrock_gamertag,
  note, is_blocked, created_at, updated_at
)
SELECT
  'seed-' || uuid,
  NULL,
  NULL,
  CASE WHEN uuid NOT LIKE '00000000-0000-0000-%' THEN lower(uuid) ELSE NULL END,
  CASE WHEN uuid NOT LIKE '00000000-0000-0000-%' THEN name ELSE NULL END,
  NULL,
  CASE WHEN uuid LIKE '00000000-0000-0000-%' THEN lower(uuid) ELSE NULL END,
  CASE WHEN uuid LIKE '00000000-0000-0000-%' THEN replace(ltrim(name, '.'), '_', ' ') ELSE NULL END,
  note,
  0,
  created_at,
  created_at
FROM whitelist_overrides
WHERE lower(uuid) NOT IN (
  SELECT lower(java_uuid) FROM player_profiles_v2 WHERE java_uuid IS NOT NULL
  UNION
  SELECT lower(bedrock_floodgate_uuid) FROM player_profiles_v2 WHERE bedrock_floodgate_uuid IS NOT NULL
);

DROP TABLE whitelist_overrides;
DROP TABLE player_profiles;
ALTER TABLE player_profiles_v2 RENAME TO player_profiles;
