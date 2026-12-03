import { timingSafeStringEqual } from "./auth";
import { getAudioPackStatus, syncAudioCatalogFromGithub } from "./audio-github";
import { syncPaintingsCatalogFromGithub } from "./github";
import { AudioPackStatus, HttpError, PlayerProfile, ViewerInfo, WhitelistEntry } from "./types";

interface ProfileRow {
  id: string;
  email: string | null;
  access_sub: string | null;
  java_uuid: string | null;
  java_name: string | null;
  bedrock_xuid: string | null;
  bedrock_floodgate_uuid: string | null;
  bedrock_gamertag: string | null;
  note: string;
  is_blocked: number;
  created_at: string;
  updated_at: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const JAVA_USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const BEDROCK_GAMERTAG_RE = /^[A-Za-z0-9](?:[A-Za-z0-9_-]| (?! )){0,14}[A-Za-z0-9]$/;
const UUID_HEX_RE = /^[0-9a-f]{32}$/i;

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

function normalizeEmailOrNull(raw: unknown): string | null {
  if (raw === null || raw === "") return null;
  if (typeof raw !== "string") {
    throw new HttpError(400, "email must be a string or null.");
  }
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed.length > 254 || !EMAIL_RE.test(trimmed)) {
    throw new HttpError(400, "Enter a valid member email address.");
  }
  return trimmed;
}

function mapProfileRow(row: ProfileRow): PlayerProfile {
  return {
    id: row.id,
    email: row.email,
    userKey: row.email,
    javaUuid: row.java_uuid,
    javaName: row.java_name,
    bedrockXuid: row.bedrock_xuid,
    bedrockFloodgateUuid: row.bedrock_floodgate_uuid,
    bedrockGamertag: row.bedrock_gamertag,
    note: row.note || "",
    isBlocked: row.is_blocked === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function emptyProfile(email: string | null): PlayerProfile {
  return {
    id: "",
    email,
    userKey: email,
    javaUuid: null,
    javaName: null,
    bedrockXuid: null,
    bedrockFloodgateUuid: null,
    bedrockGamertag: null,
    note: "",
    isBlocked: false,
    createdAt: "",
    updatedAt: "",
  };
}

async function resolveJavaFromMojangStyle(
  url: string,
  username: string,
): Promise<{ status: number; profile?: { uuid: string; name: string } }> {
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "CollegeDebtSMP-Worker/1.0 (+https://collegedebt.app)" },
  });
  if (res.status === 404 || res.status === 204) {
    throw new HttpError(404, `Minecraft Java username "${username}" was not found.`);
  }
  if (!res.ok) {
    return { status: res.status };
  }
  const data = (await res.json()) as { id?: string; name?: string };
  if (!data?.id || !data?.name) {
    return { status: 502 };
  }
  return {
    status: 200,
    profile: {
      uuid: normalizeDashedUuid(data.id),
      name: data.name.trim(),
    },
  };
}

async function resolveJavaFromPlayerDb(
  username: string,
): Promise<{ status: number; profile?: { uuid: string; name: string } }> {
  const res = await fetch(`https://playerdb.co/api/player/minecraft/${encodeURIComponent(username)}`, {
    headers: { Accept: "application/json", "User-Agent": "CollegeDebtSMP-Worker/1.0 (+https://collegedebt.app)" },
  });
  const text = await res.text();
  let data: {
    success?: boolean;
    code?: string;
    data?: { player?: { id?: string; raw_id?: string; username?: string } };
  } | null = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (
    res.status === 404 ||
    res.status === 400 ||
    data?.code === "minecraft.invalid_username" ||
    data?.code === "player.not_found"
  ) {
    throw new HttpError(404, `Minecraft Java username "${username}" was not found.`);
  }
  if (!res.ok) {
    return { status: res.status };
  }
  const player = data?.data?.player;
  const rawId = player?.raw_id || player?.id;
  if (!data?.success || !rawId || !player?.username) {
    return { status: 502 };
  }
  return {
    status: 200,
    profile: {
      uuid: normalizeDashedUuid(rawId),
      name: player.username.trim(),
    },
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

  let lastStatus: number | null = null;
  const encoded = encodeURIComponent(username);
  const attempts: Array<() => Promise<{ status: number; profile?: { uuid: string; name: string } }>> = [
    () => resolveJavaFromMojangStyle(`https://api.mojang.com/users/profiles/minecraft/${encoded}`, username),
    () =>
      resolveJavaFromMojangStyle(
        `https://api.minecraftservices.com/minecraft/profile/lookup/name/${encoded}`,
        username,
      ),
    () => resolveJavaFromPlayerDb(username),
  ];

  for (const runAttempt of attempts) {
    try {
      const outcome = await runAttempt();
      if (outcome.profile) {
        return outcome.profile;
      }
      lastStatus = outcome.status;
    } catch (err) {
      if (err instanceof HttpError) {
        throw err;
      }
      // Network or transient upstream failure; continue to next lookup provider
    }
  }

  if (lastStatus !== null) {
    throw new HttpError(502, `Mojang profile lookup failed (${lastStatus}).`);
  }
  throw new HttpError(502, "Unable to reach Mojang profile service.");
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

export async function getMemberProfile(env: Env, viewer: ViewerInfo): Promise<{
  viewer: ViewerInfo;
  profile: PlayerProfile;
}> {
  const db = requireDb(env);
  const row = await db
    .prepare("SELECT * FROM player_profiles WHERE email = ?")
    .bind(viewer.email)
    .first<ProfileRow>();

  return {
    viewer,
    profile: row ? mapProfileRow(row) : emptyProfile(viewer.email),
  };
}

export async function getDashboardSummary(env: Env, viewer: ViewerInfo): Promise<{
  viewer: ViewerInfo;
  profile: PlayerProfile;
  paintings: { total: number; yours: number };
  musicDiscs: { total: number; yours: number };
  goatHorns: { total: number; yours: number };
  audioPack: AudioPackStatus;
}> {
  const db = requireDb(env);

  const [profileRow, countsRow, discCountsRow, hornCountsRow, releaseExistsRow] = await Promise.all([
    db.prepare("SELECT * FROM player_profiles WHERE email = ?").bind(viewer.email).first<ProfileRow>(),
    db
      .prepare(
        `SELECT
          COUNT(*) AS total,
          COALESCE(SUM(CASE WHEN LOWER(submitted_by) = LOWER(?) THEN 1 ELSE 0 END), 0) AS yours
         FROM paintings`,
      )
      .bind(viewer.email)
      .first<{ total: number; yours: number }>()
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (/no such table:\s*paintings/i.test(msg)) {
          return { total: 0, yours: 0 };
        }
        throw err;
      }),
    db
      .prepare(
        `SELECT
          COUNT(*) AS total,
          COALESCE(SUM(CASE WHEN LOWER(submitted_by) = LOWER(?) THEN 1 ELSE 0 END), 0) AS yours
         FROM music_discs`,
      )
      .bind(viewer.email)
      .first<{ total: number; yours: number }>()
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (/no such table:\s*music_discs/i.test(msg)) {
          return null;
        }
        throw err;
      }),
    db
      .prepare(
        `SELECT
          COUNT(*) AS total,
          COALESCE(SUM(CASE WHEN LOWER(submitted_by) = LOWER(?) THEN 1 ELSE 0 END), 0) AS yours
         FROM goat_horns`,
      )
      .bind(viewer.email)
      .first<{ total: number; yours: number }>()
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (/no such table:\s*goat_horns/i.test(msg)) {
          return null;
        }
        throw err;
      }),
    db
      .prepare("SELECT repo FROM pack_releases WHERE repo = ?")
      .bind(env.AUDIO_GITHUB_REPO || "audio-pack")
      .first<{ repo: string }>()
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (/no such table:\s*pack_releases/i.test(msg)) {
          return { repo: "__missing__" };
        }
        throw err;
      }),
  ]);

  let total = Number(countsRow?.total || 0);
  let yours = Number(countsRow?.yours || 0);
  const viewerEmail = viewer.email.toLowerCase();

  if (total === 0 && (env.GITHUB_TOKEN || "").trim()) {
    const synced = await syncPaintingsCatalogFromGithub(env);
    total = synced.length;
    yours = synced.filter((r) => (r.submitted_by || "").toLowerCase() === viewerEmail).length;
  }

  let discTotal = Number(discCountsRow?.total || 0);
  let discYours = Number(discCountsRow?.yours || 0);
  let hornTotal = Number(hornCountsRow?.total || 0);
  let hornYours = Number(hornCountsRow?.yours || 0);

  const audioTablesReady = discCountsRow !== null && hornCountsRow !== null;
  const shouldInitialAudioSync =
    audioTablesReady &&
    !releaseExistsRow &&
    discTotal === 0 &&
    hornTotal === 0 &&
    (env.GITHUB_TOKEN || "").trim();

  if (shouldInitialAudioSync) {
    try {
      const syncedAudio = await syncAudioCatalogFromGithub(env);
      discTotal = syncedAudio.discs.length;
      discYours = syncedAudio.discs.filter((r) => (r.submitted_by || "").toLowerCase() === viewerEmail).length;
      hornTotal = syncedAudio.horns.length;
      hornYours = syncedAudio.horns.filter((r) => (r.submitted_by || "").toLowerCase() === viewerEmail).length;
    } catch {
      // Leave zeros if audio-pack/resource-pack audio tree isn't initialized yet
    }
  }

  const audioPack = await getAudioPackStatus(env);

  return {
    viewer,
    profile: profileRow ? mapProfileRow(profileRow) : emptyProfile(viewer.email),
    paintings: { total, yours },
    musicDiscs: { total: discTotal, yours: discYours },
    goatHorns: { total: hornTotal, yours: hornYours },
    audioPack,
  };
}

async function resolvePlatformFields(
  db: D1Database,
  existing: ProfileRow | null,
  input: { javaUsername?: unknown; bedrockGamertag?: unknown },
  opts: { allowClaimUnlinked: boolean },
): Promise<{
  javaUuid: string | null;
  javaName: string | null;
  bedrockXuid: string | null;
  bedrockFloodgateUuid: string | null;
  bedrockGamertag: string | null;
  claimedIdsToDelete: string[];
  claimRowId: string | null;
}> {
  let javaUuid = existing ? existing.java_uuid : null;
  let javaName = existing ? existing.java_name : null;
  let bedrockXuid = existing ? existing.bedrock_xuid : null;
  let bedrockFloodgateUuid = existing ? existing.bedrock_floodgate_uuid : null;
  let bedrockGamertag = existing ? existing.bedrock_gamertag : null;

  const claimedIdsToDelete: string[] = [];
  let claimRowId: string | null = null;
  const selfId = existing ? existing.id : "";

  if (Object.prototype.hasOwnProperty.call(input, "javaUsername")) {
    if (input.javaUsername === null || input.javaUsername === "") {
      javaUuid = null;
      javaName = null;
    } else if (typeof input.javaUsername === "string") {
      const trimmed = input.javaUsername.trim();
      if (!trimmed) {
        javaUuid = null;
        javaName = null;
      } else if (
        existing?.java_uuid &&
        existing.java_name &&
        trimmed.toLowerCase() === existing.java_name.toLowerCase()
      ) {
        javaUuid = existing.java_uuid;
        javaName = existing.java_name;
      } else {
        let resolved: { uuid: string; name: string };
        try {
          resolved = await lookupJavaProfile(trimmed);
        } catch (err) {
          if (opts.allowClaimUnlinked && err instanceof HttpError && err.status >= 500) {
            const unlinked = await db
              .prepare(
                "SELECT * FROM player_profiles WHERE LOWER(java_name) = LOWER(?) AND email IS NULL AND is_blocked = 0",
              )
              .bind(trimmed)
              .first<ProfileRow>();
            if (!unlinked?.java_uuid || !unlinked.java_name) {
              throw err;
            }
            resolved = { uuid: unlinked.java_uuid, name: unlinked.java_name };
          } else {
            throw err;
          }
        }
        const conflict = await db
          .prepare("SELECT * FROM player_profiles WHERE java_uuid = ? AND id != ?")
          .bind(resolved.uuid, selfId)
          .first<ProfileRow>();

        if (conflict) {
          if (conflict.email !== null || !opts.allowClaimUnlinked) {
            throw new HttpError(
              409,
              `Minecraft Java user "${resolved.name}" is already registered.`,
            );
          }
          if (conflict.is_blocked === 1) {
            throw new HttpError(403, `Minecraft Java user "${resolved.name}" is currently blocked.`);
          }
          if (!existing) {
            claimRowId = conflict.id;
            if (!bedrockXuid && conflict.bedrock_xuid) {
              bedrockXuid = conflict.bedrock_xuid;
              bedrockFloodgateUuid = conflict.bedrock_floodgate_uuid;
              bedrockGamertag = conflict.bedrock_gamertag;
            }
          } else {
            claimedIdsToDelete.push(conflict.id);
          }
        }
        javaUuid = resolved.uuid;
        javaName = resolved.name;
      }
    } else {
      throw new HttpError(400, "javaUsername must be a string or null.");
    }
  }

  if (Object.prototype.hasOwnProperty.call(input, "bedrockGamertag")) {
    if (input.bedrockGamertag === null || input.bedrockGamertag === "") {
      bedrockXuid = null;
      bedrockFloodgateUuid = null;
      bedrockGamertag = null;
    } else if (typeof input.bedrockGamertag === "string") {
      const trimmed = input.bedrockGamertag.trim();
      if (!trimmed) {
        bedrockXuid = null;
        bedrockFloodgateUuid = null;
        bedrockGamertag = null;
      } else if (
        existing?.bedrock_floodgate_uuid &&
        existing.bedrock_gamertag &&
        trimmed.toLowerCase() === existing.bedrock_gamertag.toLowerCase()
      ) {
        bedrockXuid = existing.bedrock_xuid;
        bedrockFloodgateUuid = existing.bedrock_floodgate_uuid;
        bedrockGamertag = existing.bedrock_gamertag;
      } else {
        const resolved = await lookupBedrockProfile(trimmed);
        const conflict = await db
          .prepare(
            "SELECT * FROM player_profiles WHERE (bedrock_xuid = ? OR bedrock_floodgate_uuid = ?) AND id != ?",
          )
          .bind(resolved.xuid, resolved.floodgateUuid, selfId)
          .first<ProfileRow>();

        if (conflict) {
          if (conflict.email !== null || !opts.allowClaimUnlinked) {
            throw new HttpError(
              409,
              `Xbox Gamertag "${resolved.gamertag}" is already registered.`,
            );
          }
          if (conflict.is_blocked === 1) {
            throw new HttpError(403, `Xbox Gamertag "${resolved.gamertag}" is currently blocked.`);
          }
          if (!existing && (!claimRowId || claimRowId === conflict.id)) {
            claimRowId = conflict.id;
            if (!javaUuid && conflict.java_uuid) {
              javaUuid = conflict.java_uuid;
              javaName = conflict.java_name;
            }
          } else if (conflict.id !== claimRowId) {
            claimedIdsToDelete.push(conflict.id);
          }
        }
        bedrockXuid = resolved.xuid;
        bedrockFloodgateUuid = resolved.floodgateUuid;
        bedrockGamertag = resolved.gamertag;
      }
    } else {
      throw new HttpError(400, "bedrockGamertag must be a string or null.");
    }
  }

  return {
    javaUuid,
    javaName,
    bedrockXuid,
    bedrockFloodgateUuid,
    bedrockGamertag,
    claimedIdsToDelete,
    claimRowId,
  };
}

export async function upsertMemberProfile(
  env: Env,
  viewer: ViewerInfo,
  sub: string | null,
  input: { javaUsername?: unknown; bedrockGamertag?: unknown },
): Promise<{ viewer: ViewerInfo; profile: PlayerProfile }> {
  const db = requireDb(env);
  const existing = await db
    .prepare("SELECT * FROM player_profiles WHERE email = ?")
    .bind(viewer.email)
    .first<ProfileRow>();

  if (existing && existing.is_blocked === 1) {
    throw new HttpError(403, "Your account is currently blocked from whitelist registration.");
  }

  const hasJavaField = Object.prototype.hasOwnProperty.call(input, "javaUsername");
  const hasBedrockField = Object.prototype.hasOwnProperty.call(input, "bedrockGamertag");
  if (!hasJavaField && !hasBedrockField) {
    throw new HttpError(400, "Provide javaUsername or bedrockGamertag to update.");
  }

  const resolved = await resolvePlatformFields(db, existing, input, { allowClaimUnlinked: true });
  const now = new Date().toISOString();

  if (!resolved.javaUuid && !resolved.bedrockFloodgateUuid) {
    if (existing) {
      await db.prepare("DELETE FROM player_profiles WHERE id = ?").bind(existing.id).run();
    }
    return { viewer, profile: emptyProfile(viewer.email) };
  }

  for (const staleId of resolved.claimedIdsToDelete) {
    await db.prepare("DELETE FROM player_profiles WHERE id = ?").bind(staleId).run();
  }

  const targetId = existing ? existing.id : resolved.claimRowId || crypto.randomUUID();

  try {
    await db
      .prepare(
        `INSERT INTO player_profiles (
          id, email, access_sub, java_uuid, java_name,
          bedrock_xuid, bedrock_floodgate_uuid, bedrock_gamertag,
          note, is_blocked, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', 0, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          email = excluded.email,
          access_sub = COALESCE(excluded.access_sub, player_profiles.access_sub),
          java_uuid = excluded.java_uuid,
          java_name = excluded.java_name,
          bedrock_xuid = excluded.bedrock_xuid,
          bedrock_floodgate_uuid = excluded.bedrock_floodgate_uuid,
          bedrock_gamertag = excluded.bedrock_gamertag,
          updated_at = excluded.updated_at`,
      )
      .bind(
        targetId,
        viewer.email,
        sub,
        resolved.javaUuid,
        resolved.javaName,
        resolved.bedrockXuid,
        resolved.bedrockFloodgateUuid,
        resolved.bedrockGamertag,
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

  return getMemberProfile(env, viewer);
}

function requireAdmin(viewer: ViewerInfo): void {
  if (!viewer.isAdmin) {
    throw new HttpError(403, "Admin permissions required.");
  }
}

export async function listAdminAccounts(
  env: Env,
  viewer: ViewerInfo,
): Promise<{ accounts: PlayerProfile[] }> {
  requireAdmin(viewer);
  const db = requireDb(env);

  const res = await db
    .prepare(
      `SELECT * FROM player_profiles
       ORDER BY (email IS NULL) ASC, updated_at DESC, COALESCE(email, java_name, bedrock_gamertag, id) ASC`,
    )
    .all<ProfileRow>();

  return {
    accounts: (res.results || []).map(mapProfileRow),
  };
}

export async function createAdminAccount(
  env: Env,
  viewer: ViewerInfo,
  input: {
    email?: unknown;
    javaUsername?: unknown;
    bedrockGamertag?: unknown;
    note?: unknown;
  },
): Promise<{ account: PlayerProfile }> {
  requireAdmin(viewer);
  const db = requireDb(env);

  const email = Object.prototype.hasOwnProperty.call(input, "email")
    ? normalizeEmailOrNull(input.email)
    : null;
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 120) : "";

  const javaVal = typeof input.javaUsername === "string" ? input.javaUsername.trim() : "";
  const bedrockVal = typeof input.bedrockGamertag === "string" ? input.bedrockGamertag.trim() : "";

  if (!javaVal && !bedrockVal) {
    throw new HttpError(400, "Provide a Minecraft Java username or Xbox Gamertag.");
  }

  const existingByEmail = email
    ? await db.prepare("SELECT * FROM player_profiles WHERE email = ?").bind(email).first<ProfileRow>()
    : null;

  if (existingByEmail && existingByEmail.is_blocked === 1) {
    throw new HttpError(403, `Member "${email}" is currently blocked.`);
  }

  const patch: { javaUsername?: string; bedrockGamertag?: string } = {};
  if (javaVal) patch.javaUsername = javaVal;
  if (bedrockVal) patch.bedrockGamertag = bedrockVal;

  const resolved = await resolvePlatformFields(db, existingByEmail, patch, {
    allowClaimUnlinked: Boolean(email),
  });

  for (const staleId of resolved.claimedIdsToDelete) {
    await db.prepare("DELETE FROM player_profiles WHERE id = ?").bind(staleId).run();
  }

  const targetId = existingByEmail ? existingByEmail.id : resolved.claimRowId || crypto.randomUUID();
  const nextNote = note || (existingByEmail ? existingByEmail.note : "");
  const now = new Date().toISOString();

  try {
    await db
      .prepare(
        `INSERT INTO player_profiles (
          id, email, access_sub, java_uuid, java_name,
          bedrock_xuid, bedrock_floodgate_uuid, bedrock_gamertag,
          note, is_blocked, created_at, updated_at
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, 0, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          email = excluded.email,
          java_uuid = excluded.java_uuid,
          java_name = excluded.java_name,
          bedrock_xuid = excluded.bedrock_xuid,
          bedrock_floodgate_uuid = excluded.bedrock_floodgate_uuid,
          bedrock_gamertag = excluded.bedrock_gamertag,
          note = excluded.note,
          updated_at = excluded.updated_at`,
      )
      .bind(
        targetId,
        email,
        resolved.javaUuid,
        resolved.javaName,
        resolved.bedrockXuid,
        resolved.bedrockFloodgateUuid,
        resolved.bedrockGamertag,
        nextNote,
        now,
        now,
      )
      .run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/UNIQUE constraint/i.test(msg)) {
      throw new HttpError(409, "That email, Minecraft Java, or Xbox account is already registered.");
    }
    throw err;
  }

  const saved = await db.prepare("SELECT * FROM player_profiles WHERE id = ?").bind(targetId).first<ProfileRow>();
  if (!saved) {
    throw new HttpError(500, "Failed to read saved profile.");
  }
  return { account: mapProfileRow(saved) };
}

export async function updateAdminAccount(
  env: Env,
  viewer: ViewerInfo,
  idRaw: string,
  input: {
    email?: unknown;
    javaUsername?: unknown;
    bedrockGamertag?: unknown;
    note?: unknown;
    isBlocked?: unknown;
  },
): Promise<{ account: PlayerProfile }> {
  requireAdmin(viewer);
  const db = requireDb(env);
  const id = idRaw.trim();
  if (!id) {
    throw new HttpError(400, "Invalid account ID.");
  }

  const existing = await db.prepare("SELECT * FROM player_profiles WHERE id = ?").bind(id).first<ProfileRow>();
  if (!existing) {
    throw new HttpError(404, "Account row not found.");
  }

  let nextEmail = existing.email;
  let nextSub = existing.access_sub;
  if (Object.prototype.hasOwnProperty.call(input, "email")) {
    nextEmail = normalizeEmailOrNull(input.email);
    if (nextEmail !== existing.email) {
      nextSub = null;
    }
    if (nextEmail) {
      const conflict = await db
        .prepare("SELECT id FROM player_profiles WHERE email = ? AND id != ?")
        .bind(nextEmail, existing.id)
        .first<{ id: string }>();
      if (conflict) {
        throw new HttpError(409, `Email "${nextEmail}" is already assigned to another row.`);
      }
    }
  }

  let nextBlocked = existing.is_blocked;
  if (Object.prototype.hasOwnProperty.call(input, "isBlocked")) {
    if (typeof input.isBlocked !== "boolean") {
      throw new HttpError(400, "isBlocked must be a boolean.");
    }
    nextBlocked = input.isBlocked ? 1 : 0;
  }

  let nextNote = existing.note || "";
  if (Object.prototype.hasOwnProperty.call(input, "note")) {
    if (input.note === null) {
      nextNote = "";
    } else if (typeof input.note === "string") {
      nextNote = input.note.trim().slice(0, 120);
    } else {
      throw new HttpError(400, "note must be a string or null.");
    }
  }

  const resolved = await resolvePlatformFields(db, existing, input, { allowClaimUnlinked: false });

  if (!nextEmail && !resolved.javaUuid && !resolved.bedrockFloodgateUuid) {
    throw new HttpError(400, "An account row must keep a Java username, Xbox Gamertag, or email.");
  }

  const now = new Date().toISOString();
  try {
    await db
      .prepare(
        `UPDATE player_profiles SET
          email = ?,
          access_sub = ?,
          java_uuid = ?,
          java_name = ?,
          bedrock_xuid = ?,
          bedrock_floodgate_uuid = ?,
          bedrock_gamertag = ?,
          note = ?,
          is_blocked = ?,
          updated_at = ?
         WHERE id = ?`,
      )
      .bind(
        nextEmail,
        nextSub,
        resolved.javaUuid,
        resolved.javaName,
        resolved.bedrockXuid,
        resolved.bedrockFloodgateUuid,
        resolved.bedrockGamertag,
        nextNote,
        nextBlocked,
        now,
        existing.id,
      )
      .run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/UNIQUE constraint/i.test(msg)) {
      throw new HttpError(409, "That email, Minecraft Java, or Xbox account is already registered.");
    }
    throw err;
  }

  const updated = await db
    .prepare("SELECT * FROM player_profiles WHERE id = ?")
    .bind(existing.id)
    .first<ProfileRow>();
  if (!updated) {
    throw new HttpError(500, "Failed to read updated account.");
  }
  return { account: mapProfileRow(updated) };
}

export async function deleteAdminAccount(
  env: Env,
  viewer: ViewerInfo,
  idRaw: string,
): Promise<{ deleted: true; id: string }> {
  requireAdmin(viewer);
  const db = requireDb(env);
  const id = idRaw.trim();
  if (!id) {
    throw new HttpError(400, "Invalid account ID.");
  }
  await db.prepare("DELETE FROM player_profiles WHERE id = ?").bind(id).run();
  return { deleted: true, id };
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
  const res = await db
    .prepare(
      `SELECT java_uuid, java_name, bedrock_floodgate_uuid, bedrock_gamertag
       FROM player_profiles
       WHERE is_blocked = 0
       ORDER BY created_at ASC, id ASC`,
    )
    .all<{
      java_uuid: string | null;
      java_name: string | null;
      bedrock_floodgate_uuid: string | null;
      bedrock_gamertag: string | null;
    }>();

  const byUuid = new Map<string, WhitelistEntry>();

  for (const row of res.results || []) {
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
