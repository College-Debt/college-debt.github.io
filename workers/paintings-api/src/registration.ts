import { timingSafeStringEqual } from "./auth";
import {
  HttpError,
  PlayerProfile,
  ViewerInfo,
  WhitelistEntry,
  WhitelistOverrideEntry,
} from "./types";

interface ProfileRow {
  user_key: string;
  access_sub: string | null;
  java_uuid: string | null;
  java_name: string | null;
  bedrock_xuid: string | null;
  bedrock_floodgate_uuid: string | null;
  bedrock_gamertag: string | null;
  is_blocked: number;
  created_at: string;
  updated_at: string;
}

interface OverrideRow {
  uuid: string;
  name: string;
  note: string;
  added_by: string;
  created_at: string;
}

const JAVA_USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const BEDROCK_GAMERTAG_RE = /^[A-Za-z0-9](?:[A-Za-z0-9_-]| (?! )){0,14}[A-Za-z0-9]$/;
const UUID_HEX_RE = /^[0-9a-f]{32}$/i;
const DASHED_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireDb(env: Env): D1Database {
  if (!env.DB) {
    throw new HttpError(503, "Profile database binding is not configured on the Worker.");
  }
  return env.DB;
}

export function normalizeDashedUuid(raw: string): string {
  const compact = raw.trim().replace(/-/g, "").toLowerCase();
  if (!UUID_HEX_RE.test(compact)) {
    throw new HttpError(400, "Invalid Minecraft UUID format.");
  }
  return `${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20, 32)}`;
}

export function xuidToFloodgateUuid(xuidRaw: string): string {
  const xuidTrimmed = xuidRaw.trim();
  if (!/^\d{1,20}$/.test(xuidTrimmed)) {
    throw new HttpError(502, "Invalid XUID returned by Geyser lookup.");
  }
  const value = BigInt(xuidTrimmed);
  if (value <= 0n || value > 0xffffffffffffffffn) {
    throw new HttpError(502, "Out-of-range XUID returned by Geyser lookup.");
  }
  const hex16 = value.toString(16).toLowerCase().padStart(16, "0");
  return `00000000-0000-0000-${hex16.slice(0, 4)}-${hex16.slice(4, 16)}`;
}

export function formatFloodgateName(
  gamertag: string,
  env: Pick<Env, "FLOODGATE_USERNAME_PREFIX" | "FLOODGATE_REPLACE_SPACES">,
): string {
  const prefix = env.FLOODGATE_USERNAME_PREFIX ?? ".";
  const replaceSpaces = (env.FLOODGATE_REPLACE_SPACES ?? "true").toLowerCase() !== "false";
  const normalized = replaceSpaces ? gamertag.replace(/ /g, "_") : gamertag;
  return `${prefix}${normalized}`;
}

function mapProfileRow(row: ProfileRow): PlayerProfile {
  return {
    userKey: row.user_key,
    javaUuid: row.java_uuid,
    javaName: row.java_name,
    bedrockXuid: row.bedrock_xuid,
    bedrockFloodgateUuid: row.bedrock_floodgate_uuid,
    bedrockGamertag: row.bedrock_gamertag,
    isBlocked: row.is_blocked === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapOverrideRow(row: OverrideRow): WhitelistOverrideEntry {
  return {
    uuid: row.uuid,
    name: row.name,
    note: row.note || "",
    addedBy: row.added_by,
    createdAt: row.created_at,
  };
}

async function lookupJavaProfile(usernameRaw: string): Promise<{ uuid: string; name: string }> {
  const username = usernameRaw.trim();
  if (!JAVA_USERNAME_RE.test(username)) {
    throw new HttpError(
      400,
      "Minecraft Java usernames must be 3–16 characters (letters, numbers, or underscores).",
    );
  }

  let res: Response;
  try {
    res = await fetch(
      `https://api.minecraftservices.com/minecraft/profile/lookup/name/${encodeURIComponent(username)}`,
      { headers: { Accept: "application/json", "User-Agent": "CollegeDebtSMP-Worker/1.0" } },
    );
  } catch {
    throw new HttpError(502, "Unable to reach Mojang profile service.");
  }

  if (res.status === 404 || res.status === 204) {
    throw new HttpError(404, `Minecraft Java username "${username}" was not found.`);
  }
  if (!res.ok) {
    throw new HttpError(502, `Mojang profile lookup failed (${res.status}).`);
  }

  const data = (await res.json()) as { id?: string; name?: string };
  if (!data?.id || !data?.name) {
    throw new HttpError(502, "Invalid response from Mojang profile service.");
  }
  return {
    uuid: normalizeDashedUuid(data.id),
    name: data.name.trim(),
  };
}

async function lookupBedrockProfile(
  gamertagRaw: string,
): Promise<{ xuid: string; floodgateUuid: string; gamertag: string }> {
  const gamertag = gamertagRaw.trim();
  if (gamertag.length < 2 || gamertag.length > 16 || !BEDROCK_GAMERTAG_RE.test(gamertag)) {
    throw new HttpError(
      400,
      "Xbox Gamertag must be 2–16 characters (letters, numbers, hyphens, underscores, or single spaces).",
    );
  }

  let res: Response;
  try {
    res = await fetch(
      `https://api.geysermc.org/v2/xbox/xuid/${encodeURIComponent(gamertag)}`,
      { headers: { Accept: "application/json", "User-Agent": "CollegeDebtSMP-Worker/1.0" } },
    );
  } catch {
    throw new HttpError(502, "Unable to reach GeyserMC Xbox lookup service.");
  }

  if (res.status === 404 || res.status === 400) {
    throw new HttpError(404, `Xbox Gamertag "${gamertag}" was not found.`);
  }
  if (res.status === 429 || res.status >= 500) {
    throw new HttpError(503, "GeyserMC Xbox lookup is temporarily unavailable. Please try again.");
  }
  if (!res.ok) {
    throw new HttpError(502, `GeyserMC Xbox lookup failed (${res.status}).`);
  }

  const data = (await res.json()) as { xuid?: string | number; gamertag?: string };
  if (data?.xuid === undefined || data?.xuid === null || String(data.xuid).trim() === "") {
    throw new HttpError(404, `Xbox Gamertag "${gamertag}" was not found.`);
  }

  const xuid = String(data.xuid).trim();
  const canonicalTag =
    typeof data.gamertag === "string" && data.gamertag.trim() ? data.gamertag.trim() : gamertag;

  return {
    xuid,
    floodgateUuid: xuidToFloodgateUuid(xuid),
    gamertag: canonicalTag,
  };
}

function emptyProfile(userKey: string): PlayerProfile {
  return {
    userKey,
    javaUuid: null,
    javaName: null,
    bedrockXuid: null,
    bedrockFloodgateUuid: null,
    bedrockGamertag: null,
    isBlocked: false,
    createdAt: "",
    updatedAt: "",
  };
}

export async function getMemberProfile(env: Env, viewer: ViewerInfo): Promise<{
  viewer: ViewerInfo;
  profile: PlayerProfile;
}> {
  const db = requireDb(env);
  const row = await db
    .prepare("SELECT * FROM player_profiles WHERE user_key = ?")
    .bind(viewer.email)
    .first<ProfileRow>();

  return {
    viewer,
    profile: row ? mapProfileRow(row) : emptyProfile(viewer.email),
  };
}

async function writeProfileForUser(
  db: D1Database,
  userKey: string,
  sub: string | null,
  input: { javaUsername?: unknown; bedrockGamertag?: unknown },
  blockedErrorMessage: string,
): Promise<PlayerProfile> {
  const existing = await db
    .prepare("SELECT * FROM player_profiles WHERE user_key = ?")
    .bind(userKey)
    .first<ProfileRow>();

  if (existing && existing.is_blocked === 1) {
    throw new HttpError(403, blockedErrorMessage);
  }

  const hasJavaField = Object.prototype.hasOwnProperty.call(input, "javaUsername");
  const hasBedrockField = Object.prototype.hasOwnProperty.call(input, "bedrockGamertag");
  if (!hasJavaField && !hasBedrockField) {
    throw new HttpError(400, "Provide javaUsername or bedrockGamertag to update.");
  }

  let nextJavaUuid = existing ? existing.java_uuid : null;
  let nextJavaName = existing ? existing.java_name : null;
  let nextBedrockXuid = existing ? existing.bedrock_xuid : null;
  let nextBedrockFloodgateUuid = existing ? existing.bedrock_floodgate_uuid : null;
  let nextBedrockGamertag = existing ? existing.bedrock_gamertag : null;

  if (hasJavaField) {
    if (input.javaUsername === null || input.javaUsername === "") {
      nextJavaUuid = null;
      nextJavaName = null;
    } else if (typeof input.javaUsername === "string") {
      const trimmed = input.javaUsername.trim();
      if (!trimmed) {
        nextJavaUuid = null;
        nextJavaName = null;
      } else {
        const resolved = await lookupJavaProfile(trimmed);
        const conflict = await db
          .prepare("SELECT user_key FROM player_profiles WHERE java_uuid = ? AND user_key != ?")
          .bind(resolved.uuid, userKey)
          .first<{ user_key: string }>();
        if (conflict) {
          throw new HttpError(
            409,
            `Minecraft Java user "${resolved.name}" is already registered to another member.`,
          );
        }
        nextJavaUuid = resolved.uuid;
        nextJavaName = resolved.name;
      }
    } else {
      throw new HttpError(400, "javaUsername must be a string or null.");
    }
  }

  if (hasBedrockField) {
    if (input.bedrockGamertag === null || input.bedrockGamertag === "") {
      nextBedrockXuid = null;
      nextBedrockFloodgateUuid = null;
      nextBedrockGamertag = null;
    } else if (typeof input.bedrockGamertag === "string") {
      const trimmed = input.bedrockGamertag.trim();
      if (!trimmed) {
        nextBedrockXuid = null;
        nextBedrockFloodgateUuid = null;
        nextBedrockGamertag = null;
      } else {
        const resolved = await lookupBedrockProfile(trimmed);
        const conflict = await db
          .prepare("SELECT user_key FROM player_profiles WHERE bedrock_xuid = ? AND user_key != ?")
          .bind(resolved.xuid, userKey)
          .first<{ user_key: string }>();
        if (conflict) {
          throw new HttpError(
            409,
            `Xbox Gamertag "${resolved.gamertag}" is already registered to another member.`,
          );
        }
        nextBedrockXuid = resolved.xuid;
        nextBedrockFloodgateUuid = resolved.floodgateUuid;
        nextBedrockGamertag = resolved.gamertag;
      }
    } else {
      throw new HttpError(400, "bedrockGamertag must be a string or null.");
    }
  }

  const now = new Date().toISOString();

  if (!nextJavaUuid && !nextBedrockXuid) {
    if (existing) {
      await db.prepare("DELETE FROM player_profiles WHERE user_key = ?").bind(userKey).run();
    }
    return emptyProfile(userKey);
  }

  try {
    await db
      .prepare(
        `INSERT INTO player_profiles (
          user_key, access_sub, java_uuid, java_name,
          bedrock_xuid, bedrock_floodgate_uuid, bedrock_gamertag,
          is_blocked, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
        ON CONFLICT(user_key) DO UPDATE SET
          access_sub = COALESCE(excluded.access_sub, player_profiles.access_sub),
          java_uuid = excluded.java_uuid,
          java_name = excluded.java_name,
          bedrock_xuid = excluded.bedrock_xuid,
          bedrock_floodgate_uuid = excluded.bedrock_floodgate_uuid,
          bedrock_gamertag = excluded.bedrock_gamertag,
          updated_at = excluded.updated_at`,
      )
      .bind(
        userKey,
        sub,
        nextJavaUuid,
        nextJavaName,
        nextBedrockXuid,
        nextBedrockFloodgateUuid,
        nextBedrockGamertag,
        now,
        now,
      )
      .run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/UNIQUE constraint/i.test(msg)) {
      throw new HttpError(409, "That Minecraft or Xbox account is already registered to another member.");
    }
    throw err;
  }

  const updated = await db
    .prepare("SELECT * FROM player_profiles WHERE user_key = ?")
    .bind(userKey)
    .first<ProfileRow>();
  return updated ? mapProfileRow(updated) : emptyProfile(userKey);
}

export async function upsertMemberProfile(
  env: Env,
  viewer: ViewerInfo,
  sub: string | null,
  input: { javaUsername?: unknown; bedrockGamertag?: unknown },
): Promise<{ viewer: ViewerInfo; profile: PlayerProfile }> {
  const db = requireDb(env);
  const profile = await writeProfileForUser(
    db,
    viewer.email,
    sub,
    input,
    "Your account is currently blocked from whitelist registration.",
  );
  return { viewer, profile };
}

function requireAdmin(viewer: ViewerInfo): void {
  if (!viewer.isAdmin) {
    throw new HttpError(403, "Admin permissions required.");
  }
}

export async function listAdminProfiles(
  env: Env,
  viewer: ViewerInfo,
): Promise<{ profiles: PlayerProfile[]; overrides: WhitelistOverrideEntry[] }> {
  requireAdmin(viewer);
  const db = requireDb(env);

  const [profilesRes, overridesRes] = await Promise.all([
    db.prepare("SELECT * FROM player_profiles ORDER BY updated_at DESC, user_key ASC").all<ProfileRow>(),
    db.prepare("SELECT * FROM whitelist_overrides ORDER BY name COLLATE NOCASE ASC").all<OverrideRow>(),
  ]);

  return {
    profiles: (profilesRes.results || []).map(mapProfileRow),
    overrides: (overridesRes.results || []).map(mapOverrideRow),
  };
}

export async function setAdminUserBlock(
  env: Env,
  viewer: ViewerInfo,
  targetUserKeyRaw: string,
  isBlocked: unknown,
): Promise<{ profile: PlayerProfile }> {
  requireAdmin(viewer);
  const db = requireDb(env);
  const userKey = targetUserKeyRaw.trim().toLowerCase();
  if (!userKey || !userKey.includes("@")) {
    throw new HttpError(400, "Invalid target user email.");
  }
  if (typeof isBlocked !== "boolean") {
    throw new HttpError(400, "isBlocked must be a boolean.");
  }

  const now = new Date().toISOString();
  const blockedInt = isBlocked ? 1 : 0;

  await db
    .prepare(
      `INSERT INTO player_profiles (
        user_key, access_sub, java_uuid, java_name,
        bedrock_xuid, bedrock_floodgate_uuid, bedrock_gamertag,
        is_blocked, created_at, updated_at
      ) VALUES (?, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, ?)
      ON CONFLICT(user_key) DO UPDATE SET
        is_blocked = excluded.is_blocked,
        updated_at = excluded.updated_at`,
    )
    .bind(userKey, blockedInt, now, now)
    .run();

  const updated = await db
    .prepare("SELECT * FROM player_profiles WHERE user_key = ?")
    .bind(userKey)
    .first<ProfileRow>();
  if (!updated) {
    throw new HttpError(500, "Failed to read updated member profile.");
  }
  return { profile: mapProfileRow(updated) };
}

export async function deleteAdminUserProfile(
  env: Env,
  viewer: ViewerInfo,
  targetUserKeyRaw: string,
): Promise<{ deleted: true; userKey: string }> {
  requireAdmin(viewer);
  const db = requireDb(env);
  const userKey = targetUserKeyRaw.trim().toLowerCase();
  if (!userKey) {
    throw new HttpError(400, "Invalid target user key.");
  }
  await db.prepare("DELETE FROM player_profiles WHERE user_key = ?").bind(userKey).run();
  return { deleted: true, userKey };
}

export async function addAdminOverride(
  env: Env,
  viewer: ViewerInfo,
  input: {
    email?: unknown;
    javaUsername?: unknown;
    bedrockGamertag?: unknown;
    uuid?: unknown;
    name?: unknown;
    note?: unknown;
  },
): Promise<
  | { mode: "profile"; profile: PlayerProfile }
  | { mode: "override"; override: WhitelistOverrideEntry }
> {
  requireAdmin(viewer);
  const db = requireDb(env);
  const rawEmail = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";

  if (rawEmail) {
    if (rawEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      throw new HttpError(400, "Enter a valid member email address.");
    }
    const javaVal = typeof input.javaUsername === "string" ? input.javaUsername.trim() : "";
    const bedrockVal = typeof input.bedrockGamertag === "string" ? input.bedrockGamertag.trim() : "";
    if (!javaVal && !bedrockVal) {
      throw new HttpError(
        400,
        "Provide a Minecraft Java username or Xbox Gamertag when registering on behalf of a member.",
      );
    }

    const patch: { javaUsername?: string; bedrockGamertag?: string } = {};
    if (javaVal) patch.javaUsername = javaVal;
    if (bedrockVal) patch.bedrockGamertag = bedrockVal;

    const profile = await writeProfileForUser(
      db,
      rawEmail,
      null,
      patch,
      `Member "${rawEmail}" is currently blocked. Unblock them before registering on their behalf.`,
    );

    // Clean up matching pre-seeded whitelist overrides once linked to an email profile
    if (profile.javaUuid) {
      await db.prepare("DELETE FROM whitelist_overrides WHERE uuid = ?").bind(profile.javaUuid).run();
    }
    if (profile.bedrockFloodgateUuid) {
      await db
        .prepare("DELETE FROM whitelist_overrides WHERE uuid = ?")
        .bind(profile.bedrockFloodgateUuid)
        .run();
    }

    return { mode: "profile", profile };
  }

  const note = typeof input.note === "string" ? input.note.trim().slice(0, 120) : "";
  const now = new Date().toISOString();

  let uuid: string;
  let name: string;

  if (typeof input.javaUsername === "string" && input.javaUsername.trim()) {
    const resolved = await lookupJavaProfile(input.javaUsername);
    uuid = resolved.uuid;
    name = resolved.name;
  } else if (typeof input.bedrockGamertag === "string" && input.bedrockGamertag.trim()) {
    const resolved = await lookupBedrockProfile(input.bedrockGamertag);
    uuid = resolved.floodgateUuid;
    name = formatFloodgateName(resolved.gamertag, env);
  } else if (
    typeof input.uuid === "string" &&
    DASHED_UUID_RE.test(input.uuid.trim()) &&
    typeof input.name === "string" &&
    input.name.trim()
  ) {
    uuid = normalizeDashedUuid(input.uuid);
    name = input.name.trim().slice(0, 32);
  } else {
    throw new HttpError(400, "Provide a valid Minecraft Java username or Xbox Gamertag.");
  }

  await db
    .prepare(
      `INSERT INTO whitelist_overrides (uuid, name, note, added_by, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(uuid) DO UPDATE SET
         name = excluded.name,
         note = excluded.note,
         added_by = excluded.added_by`,
    )
    .bind(uuid, name, note, viewer.email, now)
    .run();

  const row = await db
    .prepare("SELECT * FROM whitelist_overrides WHERE uuid = ?")
    .bind(uuid)
    .first<OverrideRow>();
  if (!row) {
    throw new HttpError(500, "Failed to read created override.");
  }
  return { mode: "override", override: mapOverrideRow(row) };
}

export async function deleteAdminOverride(
  env: Env,
  viewer: ViewerInfo,
  uuidRaw: string,
): Promise<{ deleted: true; uuid: string }> {
  requireAdmin(viewer);
  const db = requireDb(env);
  const uuid = normalizeDashedUuid(uuidRaw);
  await db.prepare("DELETE FROM whitelist_overrides WHERE uuid = ?").bind(uuid).run();
  return { deleted: true, uuid };
}

function etagMatches(header: string | null, targetEtag: string): boolean {
  if (!header) return false;
  return header
    .split(",")
    .map((part) => part.trim().replace(/^W\//i, ""))
    .some((candidate) => candidate === "*" || candidate === targetEtag);
}

export async function serveWhitelistJson(request: Request, env: Env): Promise<Response> {
  const expectedToken = (env.WHITELIST_SYNC_TOKEN || "").trim();
  if (!expectedToken) {
    throw new HttpError(503, "Whitelist sync token is not configured on the Worker.");
  }

  const authHeader = (request.headers.get("Authorization") || "").trim();
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    throw new HttpError(401, "Bearer token required.");
  }

  const valid = await timingSafeStringEqual(match[1].trim(), expectedToken);
  if (!valid) {
    throw new HttpError(401, "Invalid whitelist sync token.");
  }

  const db = requireDb(env);
  const [overridesRes, profilesRes] = await Promise.all([
    db.prepare("SELECT uuid, name FROM whitelist_overrides ORDER BY created_at ASC, name COLLATE NOCASE ASC").all<{
      uuid: string;
      name: string;
    }>(),
    db
      .prepare(
        "SELECT java_uuid, java_name, bedrock_floodgate_uuid, bedrock_gamertag FROM player_profiles WHERE is_blocked = 0 ORDER BY created_at ASC, user_key ASC",
      )
      .all<{
        java_uuid: string | null;
        java_name: string | null;
        bedrock_floodgate_uuid: string | null;
        bedrock_gamertag: string | null;
      }>(),
  ]);

  const byUuid = new Map<string, WhitelistEntry>();

  for (const row of overridesRes.results || []) {
    if (row.uuid && row.name) {
      byUuid.set(row.uuid.toLowerCase(), { uuid: row.uuid.toLowerCase(), name: row.name });
    }
  }

  // Active member profiles take canonical name precedence over pre-seeded overrides
  for (const row of profilesRes.results || []) {
    if (row.java_uuid && row.java_name) {
      const uuid = row.java_uuid.toLowerCase();
      byUuid.set(uuid, { uuid, name: row.java_name });
    }
    if (row.bedrock_floodgate_uuid && row.bedrock_gamertag) {
      const uuid = row.bedrock_floodgate_uuid.toLowerCase();
      byUuid.set(uuid, {
        uuid,
        name: formatFloodgateName(row.bedrock_gamertag, env),
      });
    }
  }

  const payload = JSON.stringify(Array.from(byUuid.values()));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const etag = `"${hex}"`;

  const commonHeaders = {
    ETag: etag,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };

  if (etagMatches(request.headers.get("If-None-Match"), etag)) {
    return new Response(null, { status: 304, headers: commonHeaders });
  }

  return new Response(payload, {
    status: 200,
    headers: {
      ...commonHeaders,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}
