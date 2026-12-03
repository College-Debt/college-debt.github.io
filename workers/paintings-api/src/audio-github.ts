import {
  GitTreeEntry,
  TreeUpdateItem,
  assertValidSlug,
  audioRepoTarget,
  bytesToBase64,
  commitTreeUpdate,
  componentText,
  createBlobBase64,
  dispatchWorkflow,
  getBranchHeadAndTree,
  githubFetch,
  readBlobJson,
  resourceRepoTarget,
  sanitizeSlug,
  withCommitRetry,
} from "./github-core";
import { getAudioLimits, validateOggVorbis } from "./ogg";
import {
  AudioLimits,
  AudioPackStatus,
  GalleryGoatHorn,
  GalleryMusicDisc,
  HttpError,
  ViewerInfo,
} from "./types";

const AUDIO_RECORDS_DIR = "assets/cdsmp/sounds/records";
const AUDIO_HORNS_DIR = "assets/cdsmp/sounds/horn";
const SOUNDS_JSON_PATH = "resource-pack/assets/cdsmp/sounds.json";
const JUKEBOX_SONG_DIR = "data-pack/data/cdsmp/jukebox_song";
const DISC_RECIPE_DIR = "data-pack/data/cdsmp/recipe/jukebox_song";
const INSTRUMENT_DIR = "data-pack/data/cdsmp/instrument";
const HORN_RECIPE_DIR = "data-pack/data/cdsmp/recipe/instrument";
const AUDIO_STATE_DIR = ".audio_state";

const DEFAULT_ARTIST = "College Debt SMP";
const DEFAULT_DISC_COLOR = 0xffffff;
const DEFAULT_COMPARATOR_OUTPUT = 15;
const DEFAULT_HORN_USE_DURATION = 7.0;
const DEFAULT_HORN_RANGE = 256.0;
const RELEASE_CACHE_TTL_MS = 5 * 60 * 1000;

interface SoundsJsonMap {
  [eventName: string]: {
    sounds?: Array<{ name?: string; stream?: boolean } | string>;
  };
}

interface JukeboxSongJson {
  sound_event?: { sound_id?: string } | string;
  length_in_seconds?: number;
  comparator_output?: number;
  description?: string | { text?: string };
}

interface InstrumentJson {
  sound_event?: { sound_id?: string } | string;
  use_duration?: number;
  range?: number;
  description?: string | { text?: string };
}

interface StonecuttingRecipeJson {
  type?: string;
  ingredient?: string;
  result?: {
    id?: string;
    components?: Record<string, unknown>;
    count?: number;
  };
}

interface AudioStateFile {
  kind: "disc" | "horn";
  slug: string;
  title: string;
  artist?: string;
  disc_color?: number;
  submitted_by: string;
  submitted_name?: string;
  created_at: string;
  updated_at: string;
}

interface MusicDiscRow {
  slug: string;
  title: string;
  artist: string;
  duration_seconds: number;
  comparator_output: number;
  disc_color: number;
  audio_sha: string;
  audio_bytes: number;
  submitted_by: string;
  created_at: string;
  updated_at: string;
}

interface GoatHornRow {
  slug: string;
  title: string;
  duration_seconds: number;
  use_duration: number;
  range: number;
  audio_sha: string;
  audio_bytes: number;
  submitted_by: string;
  created_at: string;
  updated_at: string;
}

interface PackReleaseRow {
  repo: string;
  tag_name: string;
  zip_bytes: number;
  download_url: string;
  checked_at: string;
}

export interface PublishDiscMetadataInput {
  title?: unknown;
  artist?: unknown;
  comparatorOutput?: unknown;
  discColor?: unknown;
  filenameHint?: unknown;
}

export interface PublishHornMetadataInput {
  title?: unknown;
  useDuration?: unknown;
  range?: unknown;
  filenameHint?: unknown;
}

function isMissingAudioTableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /no such table:\s*(music_discs|goat_horns|pack_releases)/i.test(msg);
}

function normalizeTitle(raw: unknown, label = "Title"): string {
  const title = String(raw ?? "").trim();
  if (!title || title.length > 64) {
    throw new HttpError(400, `${label} must be 1–64 characters.`);
  }
  return title;
}

function normalizeArtist(raw: unknown): string {
  const artist = String(raw ?? "").trim();
  if (artist.length > 64) {
    throw new HttpError(400, "Artist must be at most 64 characters.");
  }
  return artist;
}

function normalizeComparatorOutput(raw: unknown): number {
  if (raw === undefined || raw === null || raw === "") return DEFAULT_COMPARATOR_OUTPUT;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 15) {
    throw new HttpError(400, "Comparator output must be an integer between 0 and 15.");
  }
  return n;
}

function normalizeDiscColor(raw: unknown): number {
  if (raw === undefined || raw === null || raw === "") return DEFAULT_DISC_COLOR;
  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw < 0 || raw > 0xffffff) {
      throw new HttpError(400, "Disc color must be a valid 24-bit RGB color.");
    }
    return raw;
  }
  const str = String(raw).trim();
  if (/^#?[0-9a-f]{6}$/i.test(str)) {
    return parseInt(str.replace(/^#/, ""), 16);
  }
  const parsed = Number(str);
  if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 0xffffff) {
    return parsed;
  }
  throw new HttpError(400, "Disc color must be a 6-digit hex color (e.g. #55ff55).");
}

function normalizeUseDuration(raw: unknown, fallback = DEFAULT_HORN_USE_DURATION): number {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0.5 || n > 30.0) {
    throw new HttpError(400, "Horn cooldown duration must be between 0.5 and 30.0 seconds.");
  }
  return Math.round(n * 10) / 10;
}

function normalizeRange(raw: unknown, fallback = DEFAULT_HORN_RANGE): number {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 16 || n > 512) {
    throw new HttpError(400, "Audible range must be between 16 and 512 blocks.");
  }
  return Math.round(n * 10) / 10;
}

function buildJukeboxSongJson(
  slug: string,
  title: string,
  artist: string,
  durationSeconds: number,
  comparatorOutput: number,
): JukeboxSongJson {
  const display = artist ? `${artist} - ${title}` : title;
  return {
    sound_event: {
      sound_id: `cdsmp:music_disc.${slug}`,
    },
    length_in_seconds: Math.round(durationSeconds * 1000) / 1000,
    comparator_output: comparatorOutput,
    description: {
      text: display,
    },
  };
}

function buildDiscRecipeJson(slug: string, discColor: number): StonecuttingRecipeJson {
  return {
    type: "minecraft:stonecutting",
    ingredient: "#cdsmp:music_discs",
    result: {
      id: "minecraft:music_disc_13",
      components: {
        "minecraft:jukebox_playable": `cdsmp:${slug}`,
        "minecraft:item_model": "cdsmp:custom_disc",
        "minecraft:dyed_color": discColor,
        "minecraft:tooltip_display": {
          hidden_components: ["minecraft:dyed_color"],
        },
      },
      count: 1,
    },
  };
}

function buildInstrumentJson(
  slug: string,
  title: string,
  useDuration: number,
  range: number,
): InstrumentJson {
  return {
    sound_event: {
      sound_id: `cdsmp:instrument.${slug}`,
    },
    use_duration: useDuration,
    range,
    description: {
      text: title,
    },
  };
}

function buildHornRecipeJson(slug: string): StonecuttingRecipeJson {
  return {
    type: "minecraft:stonecutting",
    ingredient: "minecraft:goat_horn",
    result: {
      id: "minecraft:goat_horn",
      components: {
        "minecraft:instrument": `cdsmp:${slug}`,
      },
      count: 1,
    },
  };
}

function buildRawAudioUrl(env: Env, relativePath: string, sha?: string): string {
  const { owner, repo, branch } = audioRepoTarget(env);
  const v = sha ? `?v=${sha.slice(0, 8)}` : "";
  return `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${relativePath}${v}`;
}

function rowToGalleryDisc(env: Env, viewer: ViewerInfo, row: MusicDiscRow): GalleryMusicDisc {
  const submittedBy = row.submitted_by ? row.submitted_by : null;
  const canEdit = viewer.isAdmin || (submittedBy !== null && submittedBy === viewer.email);
  return {
    slug: row.slug,
    title: row.title,
    artist: row.artist,
    durationSeconds: Number(row.duration_seconds) || 0,
    comparatorOutput: Number(row.comparator_output) || DEFAULT_COMPARATOR_OUTPUT,
    discColor: Number.isInteger(row.disc_color) ? row.disc_color : DEFAULT_DISC_COLOR,
    audioBytes: Number(row.audio_bytes) || 0,
    audioUrl: buildRawAudioUrl(env, `${AUDIO_RECORDS_DIR}/${encodeURIComponent(row.slug)}.ogg`, row.audio_sha),
    submittedBy,
    canEdit,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToGalleryHorn(env: Env, viewer: ViewerInfo, row: GoatHornRow): GalleryGoatHorn {
  const submittedBy = row.submitted_by ? row.submitted_by : null;
  const canEdit = viewer.isAdmin || (submittedBy !== null && submittedBy === viewer.email);
  return {
    slug: row.slug,
    title: row.title,
    durationSeconds: Number(row.duration_seconds) || 0,
    useDuration: Number(row.use_duration) || DEFAULT_HORN_USE_DURATION,
    range: Number(row.range) || DEFAULT_HORN_RANGE,
    audioBytes: Number(row.audio_bytes) || 0,
    audioUrl: buildRawAudioUrl(env, `${AUDIO_HORNS_DIR}/${encodeURIComponent(row.slug)}.ogg`, row.audio_sha),
    submittedBy,
    canEdit,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseArtistTitleFallback(descriptionText: string, slug: string): { artist: string; title: string } {
  const sepIdx = descriptionText.indexOf(" - ");
  if (sepIdx > 0) {
    return {
      artist: descriptionText.slice(0, sepIdx).trim(),
      title: descriptionText.slice(sepIdx + 3).trim() || slug,
    };
  }
  return { artist: "", title: descriptionText.trim() || slug };
}

async function upsertDiscRow(db: D1Database | undefined, row: MusicDiscRow): Promise<void> {
  if (!db) return;
  try {
    await db
      .prepare(
        `INSERT INTO music_discs (
          slug, title, artist, duration_seconds, comparator_output, disc_color,
          audio_sha, audio_bytes, submitted_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(slug) DO UPDATE SET
          title = excluded.title,
          artist = excluded.artist,
          duration_seconds = excluded.duration_seconds,
          comparator_output = excluded.comparator_output,
          disc_color = excluded.disc_color,
          audio_sha = excluded.audio_sha,
          audio_bytes = excluded.audio_bytes,
          submitted_by = excluded.submitted_by,
          updated_at = excluded.updated_at`,
      )
      .bind(
        row.slug,
        row.title,
        row.artist,
        row.duration_seconds,
        row.comparator_output,
        row.disc_color,
        row.audio_sha,
        row.audio_bytes,
        row.submitted_by,
        row.created_at,
        row.updated_at,
      )
      .run();
  } catch (err) {
    if (!isMissingAudioTableError(err)) throw err;
  }
}

async function upsertHornRow(db: D1Database | undefined, row: GoatHornRow): Promise<void> {
  if (!db) return;
  try {
    await db
      .prepare(
        `INSERT INTO goat_horns (
          slug, title, duration_seconds, use_duration, range,
          audio_sha, audio_bytes, submitted_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(slug) DO UPDATE SET
          title = excluded.title,
          duration_seconds = excluded.duration_seconds,
          use_duration = excluded.use_duration,
          range = excluded.range,
          audio_sha = excluded.audio_sha,
          audio_bytes = excluded.audio_bytes,
          submitted_by = excluded.submitted_by,
          updated_at = excluded.updated_at`,
      )
      .bind(
        row.slug,
        row.title,
        row.duration_seconds,
        row.use_duration,
        row.range,
        row.audio_sha,
        row.audio_bytes,
        row.submitted_by,
        row.created_at,
        row.updated_at,
      )
      .run();
  } catch (err) {
    if (!isMissingAudioTableError(err)) throw err;
  }
}

async function deleteAudioRow(db: D1Database | undefined, table: "music_discs" | "goat_horns", slug: string): Promise<void> {
  if (!db) return;
  try {
    await db.prepare(`DELETE FROM ${table} WHERE slug = ?`).bind(slug).run();
  } catch (err) {
    if (!isMissingAudioTableError(err)) throw err;
  }
}

async function replaceAudioCatalog(
  db: D1Database | undefined,
  discs: MusicDiscRow[],
  horns: GoatHornRow[],
): Promise<void> {
  if (!db) return;
  try {
    const stmts: D1PreparedStatement[] = [
      db.prepare("DELETE FROM music_discs"),
      db.prepare("DELETE FROM goat_horns"),
    ];
    for (const d of discs) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO music_discs (
              slug, title, artist, duration_seconds, comparator_output, disc_color,
              audio_sha, audio_bytes, submitted_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            d.slug,
            d.title,
            d.artist,
            d.duration_seconds,
            d.comparator_output,
            d.disc_color,
            d.audio_sha,
            d.audio_bytes,
            d.submitted_by,
            d.created_at,
            d.updated_at,
          ),
      );
    }
    for (const h of horns) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO goat_horns (
              slug, title, duration_seconds, use_duration, range,
              audio_sha, audio_bytes, submitted_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            h.slug,
            h.title,
            h.duration_seconds,
            h.use_duration,
            h.range,
            h.audio_sha,
            h.audio_bytes,
            h.submitted_by,
            h.created_at,
            h.updated_at,
          ),
      );
    }
    await db.batch(stmts);
  } catch (err) {
    if (!isMissingAudioTableError(err)) throw err;
  }
}

export async function syncAudioCatalogFromGithub(env: Env): Promise<{
  discs: MusicDiscRow[];
  horns: GoatHornRow[];
}> {
  const resTarget = resourceRepoTarget(env);
  const audTarget = audioRepoTarget(env);

  const [{ tree: resTree }, { tree: audTree }] = await Promise.all([
    getBranchHeadAndTree(env, resTarget),
    getBranchHeadAndTree(env, audTarget),
  ]);

  const recordFiles = new Map<string, { sha: string; size: number }>();
  const hornFiles = new Map<string, { sha: string; size: number }>();
  for (const e of audTree) {
    if (e.type !== "blob") continue;
    if (e.path.startsWith(`${AUDIO_RECORDS_DIR}/`) && e.path.endsWith(".ogg")) {
      const slug = e.path.slice(AUDIO_RECORDS_DIR.length + 1, -4);
      recordFiles.set(slug, { sha: e.sha, size: Number(e.size) || 0 });
    } else if (e.path.startsWith(`${AUDIO_HORNS_DIR}/`) && e.path.endsWith(".ogg")) {
      const slug = e.path.slice(AUDIO_HORNS_DIR.length + 1, -4);
      hornFiles.set(slug, { sha: e.sha, size: Number(e.size) || 0 });
    }
  }

  const songEntries = resTree.filter(
    (e) => e.type === "blob" && e.path.startsWith(`${JUKEBOX_SONG_DIR}/`) && e.path.endsWith(".json"),
  );
  const discRecipeMap = new Map<string, GitTreeEntry>();
  const instrumentEntries = resTree.filter(
    (e) => e.type === "blob" && e.path.startsWith(`${INSTRUMENT_DIR}/`) && e.path.endsWith(".json"),
  );
  const stateEntries = resTree.filter(
    (e) => e.type === "blob" && e.path.startsWith(`${AUDIO_STATE_DIR}/`) && e.path.endsWith(".json"),
  );

  for (const e of resTree) {
    if (e.type === "blob" && e.path.startsWith(`${DISC_RECIPE_DIR}/`) && e.path.endsWith(".json")) {
      discRecipeMap.set(e.path.slice(DISC_RECIPE_DIR.length + 1, -5), e);
    }
  }

  const [stateItems, songItems, instrumentItems] = await Promise.all([
    Promise.all(stateEntries.map((e) => readBlobJson<AudioStateFile>(env, resTarget, e.sha))),
    Promise.all(
      songEntries.map(async (e) => {
        const slug = e.path.slice(JUKEBOX_SONG_DIR.length + 1, -5);
        const recipeEntry = discRecipeMap.get(slug);
        const [song, recipe] = await Promise.all([
          readBlobJson<JukeboxSongJson>(env, resTarget, e.sha),
          recipeEntry ? readBlobJson<StonecuttingRecipeJson>(env, resTarget, recipeEntry.sha) : Promise.resolve(null),
        ]);
        return { slug, song, recipe };
      }),
    ),
    Promise.all(
      instrumentEntries.map(async (e) => {
        const slug = e.path.slice(INSTRUMENT_DIR.length + 1, -5);
        const inst = await readBlobJson<InstrumentJson>(env, resTarget, e.sha);
        return { slug, inst };
      }),
    ),
  ]);

  const discStates = new Map<string, AudioStateFile>();
  const hornStates = new Map<string, AudioStateFile>();
  for (const st of stateItems) {
    if (!st || !st.slug) continue;
    if (st.kind === "disc") discStates.set(st.slug, st);
    else if (st.kind === "horn") hornStates.set(st.slug, st);
  }

  const now = new Date().toISOString();
  const discs: MusicDiscRow[] = songItems.map(({ slug, song, recipe }) => {
    const st = discStates.get(slug);
    const desc = componentText(song?.description, slug);
    const parsed = parseArtistTitleFallback(desc, slug);
    const rawColor = recipe?.result?.components?.["minecraft:dyed_color"];
    const discColor =
      typeof rawColor === "number"
        ? rawColor
        : st && typeof st.disc_color === "number"
          ? st.disc_color
          : DEFAULT_DISC_COLOR;
    const file = recordFiles.get(slug);
    return {
      slug,
      title: st?.title || parsed.title,
      artist: st?.artist !== undefined ? st.artist : parsed.artist,
      duration_seconds: Number(song?.length_in_seconds) || 0,
      comparator_output: Number(song?.comparator_output ?? DEFAULT_COMPARATOR_OUTPUT),
      disc_color: discColor,
      audio_sha: file?.sha || "",
      audio_bytes: file?.size || 0,
      submitted_by: (st?.submitted_by || "").trim().toLowerCase(),
      created_at: st?.created_at || now,
      updated_at: st?.updated_at || now,
    };
  });

  const horns: GoatHornRow[] = instrumentItems.map(({ slug, inst }) => {
    const st = hornStates.get(slug);
    const file = hornFiles.get(slug);
    return {
      slug,
      title: st?.title || componentText(inst?.description, slug),
      duration_seconds: Number(inst?.use_duration) || 0,
      use_duration: Number(inst?.use_duration) || DEFAULT_HORN_USE_DURATION,
      range: Number(inst?.range) || DEFAULT_HORN_RANGE,
      audio_sha: file?.sha || "",
      audio_bytes: file?.size || 0,
      submitted_by: (st?.submitted_by || "").trim().toLowerCase(),
      created_at: st?.created_at || now,
      updated_at: st?.updated_at || now,
    };
  });

  discs.sort((a, b) => a.title.localeCompare(b.title));
  horns.sort((a, b) => a.title.localeCompare(b.title));

  await replaceAudioCatalog(env.DB, discs, horns);
  return { discs, horns };
}

async function fetchLatestAudioRelease(env: Env): Promise<PackReleaseRow> {
  const { owner, repo } = audioRepoTarget(env);
  const fallbackUrl = `https://github.com/${owner}/${repo}/releases/latest`;
  const now = new Date().toISOString();

  try {
    const release = await githubFetch<{
      tag_name?: string;
      html_url?: string;
      assets?: Array<{ name?: string; size?: number; browser_download_url?: string }>;
    }>(env, `/repos/${owner}/${repo}/releases/latest`);

    const zipAsset = (release.assets || []).find((a) => (a.name || "").endsWith(".zip")) || release.assets?.[0];
    return {
      repo,
      tag_name: release.tag_name || "",
      zip_bytes: Number(zipAsset?.size) || 0,
      download_url: zipAsset?.browser_download_url || release.html_url || fallbackUrl,
      checked_at: now,
    };
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) {
      return {
        repo,
        tag_name: "",
        zip_bytes: 0,
        download_url: fallbackUrl,
        checked_at: now,
      };
    }
    throw err;
  }
}

async function invalidatePackReleaseCache(db: D1Database | undefined, repo: string): Promise<void> {
  if (!db) return;
  try {
    await db.prepare("UPDATE pack_releases SET checked_at = '' WHERE repo = ?").bind(repo).run();
  } catch (err) {
    if (!isMissingAudioTableError(err)) throw err;
  }
}

export async function getAudioPackStatus(
  env: Env,
  options: { refresh?: boolean } = {},
): Promise<AudioPackStatus> {
  const limits = getAudioLimits(env);
  const { owner, repo } = audioRepoTarget(env);
  const fallbackUrl = `https://github.com/${owner}/${repo}/releases/latest`;

  let sourceAudioBytes = 0;
  let cachedRelease: PackReleaseRow | null = null;
  let tablesExist = Boolean(env.DB);

  if (env.DB) {
    try {
      const [sumRes, relRes] = await Promise.all([
        env.DB.prepare(
          `SELECT
            (SELECT COALESCE(SUM(audio_bytes), 0) FROM music_discs) +
            (SELECT COALESCE(SUM(audio_bytes), 0) FROM goat_horns) AS total_bytes`,
        ).first<{ total_bytes: number }>(),
        env.DB.prepare("SELECT repo, tag_name, zip_bytes, download_url, checked_at FROM pack_releases WHERE repo = ?")
          .bind(repo)
          .first<PackReleaseRow>(),
      ]);
      sourceAudioBytes = Number(sumRes?.total_bytes) || 0;
      cachedRelease = relRes || null;
    } catch (err) {
      if (isMissingAudioTableError(err)) {
        tablesExist = false;
      } else {
        throw err;
      }
    }
  }

  const cacheAgeMs =
    cachedRelease && cachedRelease.checked_at ? Date.now() - Date.parse(cachedRelease.checked_at) : Number.POSITIVE_INFINITY;
  const cacheStale =
    options.refresh ||
    (tablesExist && (!cachedRelease || !Number.isFinite(cacheAgeMs) || cacheAgeMs > RELEASE_CACHE_TTL_MS));

  if (cacheStale && (env.GITHUB_TOKEN || "").trim()) {
    try {
      const fresh = await fetchLatestAudioRelease(env);
      cachedRelease = fresh;
      if (env.DB) {
        await env.DB
          .prepare(
            `INSERT INTO pack_releases (repo, tag_name, zip_bytes, download_url, checked_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(repo) DO UPDATE SET
               tag_name = excluded.tag_name,
               zip_bytes = excluded.zip_bytes,
               download_url = excluded.download_url,
               checked_at = excluded.checked_at`,
          )
          .bind(fresh.repo, fresh.tag_name, fresh.zip_bytes, fresh.download_url, fresh.checked_at)
          .run()
          .catch((err) => {
            if (!isMissingAudioTableError(err)) throw err;
          });
      }
    } catch {
      // Keep stale/fallback metadata if GitHub Releases API is temporarily unavailable
    }
  }

  const releaseZipBytes = Number(cachedRelease?.zip_bytes) || 0;
  const effectiveBytes = Math.max(sourceAudioBytes, releaseZipBytes);

  return {
    sourceAudioBytes,
    releaseZipBytes,
    limitBytes: limits.packLimitBytes,
    exceedsServerLimit: effectiveBytes >= limits.packLimitBytes,
    downloadUrl: "/api/audio-pack/download",
    tagName: cachedRelease?.tag_name || "",
    checkedAt: cachedRelease?.checked_at || null,
  };
}

export async function getAudioPackDownloadUrl(env: Env): Promise<string> {
  const { owner, repo } = audioRepoTarget(env);
  const fallbackUrl = `https://github.com/${owner}/${repo}/releases/latest`;
  if (env.DB) {
    try {
      const row = await env.DB
        .prepare("SELECT download_url, checked_at FROM pack_releases WHERE repo = ?")
        .bind(repo)
        .first<{ download_url: string; checked_at: string }>();
      if (row?.download_url && row.checked_at) {
        const ageMs = Date.now() - Date.parse(row.checked_at);
        if (Number.isFinite(ageMs) && ageMs <= RELEASE_CACHE_TTL_MS) {
          return row.download_url;
        }
      }
    } catch (err) {
      if (!isMissingAudioTableError(err)) throw err;
    }
  }
  if ((env.GITHUB_TOKEN || "").trim()) {
    try {
      const fresh = await fetchLatestAudioRelease(env);
      if (fresh.download_url) return fresh.download_url;
    } catch {
      // fall through
    }
  }
  return fallbackUrl;
}

export async function listMusicDiscs(
  env: Env,
  viewer: ViewerInfo,
  options: { refresh?: boolean } = {},
): Promise<{
  viewer: ViewerInfo;
  discs: GalleryMusicDisc[];
  limits: AudioLimits;
  packStatus: AudioPackStatus;
}> {
  const limits = getAudioLimits(env);
  let rows: MusicDiscRow[] | null = null;

  if (!options.refresh && env.DB) {
    try {
      const res = await env.DB.prepare(
        `SELECT slug, title, artist, duration_seconds, comparator_output, disc_color,
                audio_sha, audio_bytes, submitted_by, created_at, updated_at
         FROM music_discs`,
      ).all<MusicDiscRow>();
      const found = Array.isArray(res.results) ? [...res.results] : [];
      if (found.length > 0) {
        found.sort((a, b) => a.title.localeCompare(b.title));
        rows = found;
      }
    } catch (err) {
      if (!isMissingAudioTableError(err)) throw err;
    }
  }

  if (rows === null) {
    if ((env.GITHUB_TOKEN || "").trim()) {
      const synced = await syncAudioCatalogFromGithub(env);
      rows = synced.discs;
    } else {
      rows = [];
    }
  }

  const packStatus = await getAudioPackStatus(env, { refresh: options.refresh });
  return {
    viewer,
    discs: rows.map((r) => rowToGalleryDisc(env, viewer, r)),
    limits,
    packStatus,
  };
}

export async function listGoatHorns(
  env: Env,
  viewer: ViewerInfo,
  options: { refresh?: boolean } = {},
): Promise<{
  viewer: ViewerInfo;
  horns: GalleryGoatHorn[];
  limits: AudioLimits;
  packStatus: AudioPackStatus;
}> {
  const limits = getAudioLimits(env);
  let rows: GoatHornRow[] | null = null;

  if (!options.refresh && env.DB) {
    try {
      const res = await env.DB.prepare(
        `SELECT slug, title, duration_seconds, use_duration, range,
                audio_sha, audio_bytes, submitted_by, created_at, updated_at
         FROM goat_horns`,
      ).all<GoatHornRow>();
      const found = Array.isArray(res.results) ? [...res.results] : [];
      if (found.length > 0) {
        found.sort((a, b) => a.title.localeCompare(b.title));
        rows = found;
      }
    } catch (err) {
      if (!isMissingAudioTableError(err)) throw err;
    }
  }

  if (rows === null) {
    if ((env.GITHUB_TOKEN || "").trim()) {
      const synced = await syncAudioCatalogFromGithub(env);
      rows = synced.horns;
    } else {
      rows = [];
    }
  }

  const packStatus = await getAudioPackStatus(env, { refresh: options.refresh });
  return {
    viewer,
    horns: rows.map((r) => rowToGalleryHorn(env, viewer, r)),
    limits,
    packStatus,
  };
}

async function readSoundsJson(env: Env, tree: GitTreeEntry[]): Promise<SoundsJsonMap> {
  const resTarget = resourceRepoTarget(env);
  const entry = tree.find((e) => e.type === "blob" && e.path === SOUNDS_JSON_PATH);
  if (!entry) return {};
  return (await readBlobJson<SoundsJsonMap>(env, resTarget, entry.sha)) || {};
}

async function rollbackAudioBlob(env: Env, audioPath: string, slug: string, viewer: ViewerInfo): Promise<void> {
  const audTarget = audioRepoTarget(env);
  await withCommitRetry(async () => {
    const { headCommitSha, baseTreeSha, tree } = await getBranchHeadAndTree(env, audTarget);
    if (!tree.some((e) => e.type === "blob" && e.path === audioPath)) return;
    await commitTreeUpdate(env, audTarget, baseTreeSha, headCommitSha, `Rollback orphaned audio "${slug}" (${viewer.email})`, [
      { path: audioPath, mode: "100644", type: "blob", sha: null },
    ]);
  });
}

export async function publishMusicDisc(
  env: Env,
  audioBytes: Uint8Array,
  meta: PublishDiscMetadataInput,
  viewer: ViewerInfo,
): Promise<{
  disc: GalleryMusicDisc;
  limits: AudioLimits;
  packStatus: AudioPackStatus;
  workflowUrls: { resourcePack: string; audioPack: string };
}> {
  const limits = getAudioLimits(env);
  const parsed = validateOggVorbis(audioBytes, limits.discMaxBytes, limits.discMaxSeconds, "Music disc");
  const title = normalizeTitle(meta.title, "Track title");
  const artist = normalizeArtist(meta.artist);
  const comparatorOutput = normalizeComparatorOutput(meta.comparatorOutput);
  const discColor = normalizeDiscColor(meta.discColor);
  const baseSlug = sanitizeSlug(String(meta.filenameHint || title));

  const resTarget = resourceRepoTarget(env);
  const audTarget = audioRepoTarget(env);

  // Determine unique slug from resource-pack tree before uploading audio blob
  const initialRes = await getBranchHeadAndTree(env, resTarget);
  const occupied = new Set<string>();
  for (const e of initialRes.tree) {
    if (e.type !== "blob") continue;
    if (e.path.startsWith(`${JUKEBOX_SONG_DIR}/`) && e.path.endsWith(".json")) {
      occupied.add(e.path.slice(JUKEBOX_SONG_DIR.length + 1, -5));
    } else if (e.path.startsWith(`${DISC_RECIPE_DIR}/`) && e.path.endsWith(".json")) {
      occupied.add(e.path.slice(DISC_RECIPE_DIR.length + 1, -5));
    }
  }
  let slug = baseSlug;
  let counter = 1;
  while (occupied.has(slug)) {
    slug = `${baseSlug}-${counter}`;
    counter++;
  }

  const audioPath = `${AUDIO_RECORDS_DIR}/${slug}.ogg`;
  const audioBlobSha = await createBlobBase64(env, audTarget, bytesToBase64(audioBytes));

  await withCommitRetry(async () => {
    const { headCommitSha, baseTreeSha } = await getBranchHeadAndTree(env, audTarget);
    await commitTreeUpdate(env, audTarget, baseTreeSha, headCommitSha, `Add music disc audio "${slug}" (${viewer.email})`, [
      { path: audioPath, mode: "100644", type: "blob", sha: audioBlobSha },
    ]);
  });

  const now = new Date().toISOString();
  try {
    await withCommitRetry(async () => {
      const { headCommitSha, baseTreeSha, tree } = await getBranchHeadAndTree(env, resTarget);
      const sounds = await readSoundsJson(env, tree);
      sounds[`music_disc.${slug}`] = {
        sounds: [{ name: `cdsmp:records/${slug}`, stream: true }],
      };

      const state: AudioStateFile = {
        kind: "disc",
        slug,
        title,
        artist,
        disc_color: discColor,
        submitted_by: viewer.email,
        submitted_name: viewer.name || viewer.email,
        created_at: now,
        updated_at: now,
      };

      const updates: TreeUpdateItem[] = [
        {
          path: SOUNDS_JSON_PATH,
          mode: "100644",
          type: "blob",
          content: JSON.stringify(sounds, null, 2) + "\n",
        },
        {
          path: `${JUKEBOX_SONG_DIR}/${slug}.json`,
          mode: "100644",
          type: "blob",
          content:
            JSON.stringify(
              buildJukeboxSongJson(slug, title, artist, parsed.durationSeconds, comparatorOutput),
              null,
              2,
            ) + "\n",
        },
        {
          path: `${DISC_RECIPE_DIR}/${slug}.json`,
          mode: "100644",
          type: "blob",
          content: JSON.stringify(buildDiscRecipeJson(slug, discColor), null, 2) + "\n",
        },
        {
          path: `${AUDIO_STATE_DIR}/disc-${slug}.json`,
          mode: "100644",
          type: "blob",
          content: JSON.stringify(state, null, 2) + "\n",
        },
      ];

      await commitTreeUpdate(env, resTarget, baseTreeSha, headCommitSha, `Add music disc "${title}" (${viewer.email})`, updates);
    });
  } catch (err) {
    await rollbackAudioBlob(env, audioPath, slug, viewer).catch(() => undefined);
    throw err;
  }

  const row: MusicDiscRow = {
    slug,
    title,
    artist,
    duration_seconds: parsed.durationSeconds,
    comparator_output: comparatorOutput,
    disc_color: discColor,
    audio_sha: audioBlobSha,
    audio_bytes: parsed.byteLength,
    submitted_by: viewer.email,
    created_at: now,
    updated_at: now,
  };
  await upsertDiscRow(env.DB, row);
  await invalidatePackReleaseCache(env.DB, audTarget.repo);

  const packStatus = await getAudioPackStatus(env);
  return {
    disc: rowToGalleryDisc(env, viewer, row),
    limits,
    packStatus,
    workflowUrls: {
      resourcePack: `https://github.com/${resTarget.owner}/${resTarget.repo}/actions/workflows/${env.RELEASE_WORKFLOW_FILE || "release.yml"}`,
      audioPack: `https://github.com/${audTarget.owner}/${audTarget.repo}/actions/workflows/${env.AUDIO_RELEASE_WORKFLOW_FILE || "release.yml"}`,
    },
  };
}

export async function updateMusicDisc(
  env: Env,
  rawSlug: string,
  meta: PublishDiscMetadataInput,
  viewer: ViewerInfo,
): Promise<{
  disc: GalleryMusicDisc;
  limits: AudioLimits;
  packStatus: AudioPackStatus;
  workflowUrl: string;
}> {
  const slug = assertValidSlug(rawSlug, "Music disc");
  const title = normalizeTitle(meta.title, "Track title");
  const artist = normalizeArtist(meta.artist);
  const comparatorOutput = normalizeComparatorOutput(meta.comparatorOutput);
  const discColor = normalizeDiscColor(meta.discColor);
  const resTarget = resourceRepoTarget(env);
  const audTarget = audioRepoTarget(env);

  let updatedRow: MusicDiscRow | null = null;
  await withCommitRetry(async () => {
    const { headCommitSha, baseTreeSha, tree } = await getBranchHeadAndTree(env, resTarget);
    const songPath = `${JUKEBOX_SONG_DIR}/${slug}.json`;
    const recipePath = `${DISC_RECIPE_DIR}/${slug}.json`;
    const statePath = `${AUDIO_STATE_DIR}/disc-${slug}.json`;

    const songEntry = tree.find((e) => e.type === "blob" && e.path === songPath);
    if (!songEntry) {
      throw new HttpError(404, `Music disc "${slug}" was not found.`);
    }

    const stateEntry = tree.find((e) => e.type === "blob" && e.path === statePath);
    const existingState = stateEntry ? await readBlobJson<AudioStateFile>(env, resTarget, stateEntry.sha) : null;
    const submittedBy = (existingState?.submitted_by || "").trim().toLowerCase() || null;

    if (!viewer.isAdmin && submittedBy !== viewer.email) {
      throw new HttpError(403, "You do not have permission to edit this music disc.");
    }

    const existingSong = (await readBlobJson<JukeboxSongJson>(env, resTarget, songEntry.sha)) || {};
    const durationSeconds = Number(existingSong.length_in_seconds) || 0;
    const now = new Date().toISOString();

    const nextState: AudioStateFile = {
      kind: "disc",
      slug,
      title,
      artist,
      disc_color: discColor,
      submitted_by: submittedBy || "",
      submitted_name: existingState?.submitted_name,
      created_at: existingState?.created_at || now,
      updated_at: now,
    };

    await commitTreeUpdate(env, resTarget, baseTreeSha, headCommitSha, `Update music disc "${slug}" (${viewer.email})`, [
      {
        path: songPath,
        mode: "100644",
        type: "blob",
        content:
          JSON.stringify(
            buildJukeboxSongJson(slug, title, artist, durationSeconds, comparatorOutput),
            null,
            2,
          ) + "\n",
      },
      {
        path: recipePath,
        mode: "100644",
        type: "blob",
        content: JSON.stringify(buildDiscRecipeJson(slug, discColor), null, 2) + "\n",
      },
      {
        path: statePath,
        mode: "100644",
        type: "blob",
        content: JSON.stringify(nextState, null, 2) + "\n",
      },
    ]);

    const existingDb = env.DB
      ? await env.DB
          .prepare("SELECT audio_sha, audio_bytes FROM music_discs WHERE slug = ?")
          .bind(slug)
          .first<{ audio_sha: string; audio_bytes: number }>()
          .catch(() => null)
      : null;

    let audioSha = existingDb?.audio_sha || "";
    let audioBytes = Number(existingDb?.audio_bytes) || 0;
    if (!audioSha) {
      const aud = await getBranchHeadAndTree(env, audTarget);
      const match = aud.tree.find((e) => e.type === "blob" && e.path === `${AUDIO_RECORDS_DIR}/${slug}.ogg`);
      if (match) {
        audioSha = match.sha;
        audioBytes = Number(match.size) || 0;
      }
    }

    updatedRow = {
      slug,
      title,
      artist,
      duration_seconds: durationSeconds,
      comparator_output: comparatorOutput,
      disc_color: discColor,
      audio_sha: audioSha,
      audio_bytes: audioBytes,
      submitted_by: submittedBy || "",
      created_at: nextState.created_at,
      updated_at: now,
    };
    await upsertDiscRow(env.DB, updatedRow);
  });

  if (!updatedRow) {
    throw new HttpError(500, "Failed to update music disc.");
  }

  return {
    disc: rowToGalleryDisc(env, viewer, updatedRow),
    limits: getAudioLimits(env),
    packStatus: await getAudioPackStatus(env),
    workflowUrl: `https://github.com/${resTarget.owner}/${resTarget.repo}/actions/workflows/${env.RELEASE_WORKFLOW_FILE || "release.yml"}`,
  };
}

export async function deleteMusicDisc(
  env: Env,
  rawSlug: string,
  viewer: ViewerInfo,
): Promise<{ deleted: string; limits: AudioLimits; packStatus: AudioPackStatus }> {
  const slug = assertValidSlug(rawSlug, "Music disc");
  const resTarget = resourceRepoTarget(env);
  const audTarget = audioRepoTarget(env);

  await withCommitRetry(async () => {
    const { headCommitSha, baseTreeSha, tree } = await getBranchHeadAndTree(env, resTarget);
    const songPath = `${JUKEBOX_SONG_DIR}/${slug}.json`;
    const recipePath = `${DISC_RECIPE_DIR}/${slug}.json`;
    const statePath = `${AUDIO_STATE_DIR}/disc-${slug}.json`;
    const treeMap = new Map(tree.filter((e) => e.type === "blob").map((e) => [e.path, e]));

    if (!treeMap.has(songPath) && !treeMap.has(recipePath)) {
      throw new HttpError(404, `Music disc "${slug}" was not found.`);
    }

    const stateEntry = treeMap.get(statePath);
    const state = stateEntry ? await readBlobJson<AudioStateFile>(env, resTarget, stateEntry.sha) : null;
    const submittedBy = (state?.submitted_by || "").trim().toLowerCase() || null;

    if (!viewer.isAdmin && submittedBy !== viewer.email) {
      throw new HttpError(403, "You do not have permission to delete this music disc.");
    }

    const updates: TreeUpdateItem[] = [];
    for (const p of [songPath, recipePath, statePath]) {
      if (treeMap.has(p)) {
        updates.push({ path: p, mode: "100644", type: "blob", sha: null });
      }
    }

    const sounds = await readSoundsJson(env, tree);
    if (Object.prototype.hasOwnProperty.call(sounds, `music_disc.${slug}`)) {
      delete sounds[`music_disc.${slug}`];
      updates.push({
        path: SOUNDS_JSON_PATH,
        mode: "100644",
        type: "blob",
        content: JSON.stringify(sounds, null, 2) + "\n",
      });
    }

    await commitTreeUpdate(env, resTarget, baseTreeSha, headCommitSha, `Remove music disc "${slug}" (${viewer.email})`, updates);
  });

  await withCommitRetry(async () => {
    const { headCommitSha, baseTreeSha, tree } = await getBranchHeadAndTree(env, audTarget);
    const audioPath = `${AUDIO_RECORDS_DIR}/${slug}.ogg`;
    if (!tree.some((e) => e.type === "blob" && e.path === audioPath)) return;
    await commitTreeUpdate(env, audTarget, baseTreeSha, headCommitSha, `Remove music disc audio "${slug}" (${viewer.email})`, [
      { path: audioPath, mode: "100644", type: "blob", sha: null },
    ]);
  });

  await deleteAudioRow(env.DB, "music_discs", slug);
  await invalidatePackReleaseCache(env.DB, audTarget.repo);

  return {
    deleted: slug,
    limits: getAudioLimits(env),
    packStatus: await getAudioPackStatus(env),
  };
}

export async function publishGoatHorn(
  env: Env,
  audioBytes: Uint8Array,
  meta: PublishHornMetadataInput,
  viewer: ViewerInfo,
): Promise<{
  horn: GalleryGoatHorn;
  limits: AudioLimits;
  packStatus: AudioPackStatus;
  workflowUrls: { resourcePack: string; audioPack: string };
}> {
  const limits = getAudioLimits(env);
  const parsed = validateOggVorbis(audioBytes, limits.hornMaxBytes, limits.hornMaxSeconds, "Goat horn");
  const title = normalizeTitle(meta.title, "Horn name");
  const useDuration = normalizeUseDuration(meta.useDuration, DEFAULT_HORN_USE_DURATION);
  const range = normalizeRange(meta.range, DEFAULT_HORN_RANGE);
  const baseSlug = sanitizeSlug(String(meta.filenameHint || title));

  const resTarget = resourceRepoTarget(env);
  const audTarget = audioRepoTarget(env);

  const initialRes = await getBranchHeadAndTree(env, resTarget);
  const occupied = new Set<string>();
  for (const e of initialRes.tree) {
    if (e.type !== "blob") continue;
    if (e.path.startsWith(`${INSTRUMENT_DIR}/`) && e.path.endsWith(".json")) {
      occupied.add(e.path.slice(INSTRUMENT_DIR.length + 1, -5));
    } else if (e.path.startsWith(`${HORN_RECIPE_DIR}/`) && e.path.endsWith(".json")) {
      occupied.add(e.path.slice(HORN_RECIPE_DIR.length + 1, -5));
    }
  }
  let slug = baseSlug;
  let counter = 1;
  while (occupied.has(slug)) {
    slug = `${baseSlug}-${counter}`;
    counter++;
  }

  const audioPath = `${AUDIO_HORNS_DIR}/${slug}.ogg`;
  const audioBlobSha = await createBlobBase64(env, audTarget, bytesToBase64(audioBytes));

  await withCommitRetry(async () => {
    const { headCommitSha, baseTreeSha } = await getBranchHeadAndTree(env, audTarget);
    await commitTreeUpdate(env, audTarget, baseTreeSha, headCommitSha, `Add goat horn audio "${slug}" (${viewer.email})`, [
      { path: audioPath, mode: "100644", type: "blob", sha: audioBlobSha },
    ]);
  });

  const now = new Date().toISOString();
  try {
    await withCommitRetry(async () => {
      const { headCommitSha, baseTreeSha, tree } = await getBranchHeadAndTree(env, resTarget);
      const sounds = await readSoundsJson(env, tree);
      sounds[`instrument.${slug}`] = {
        sounds: [{ name: `cdsmp:horn/${slug}`, stream: false }],
      };

      const state: AudioStateFile = {
        kind: "horn",
        slug,
        title,
        submitted_by: viewer.email,
        submitted_name: viewer.name || viewer.email,
        created_at: now,
        updated_at: now,
      };

      await commitTreeUpdate(env, resTarget, baseTreeSha, headCommitSha, `Add goat horn "${title}" (${viewer.email})`, [
        {
          path: SOUNDS_JSON_PATH,
          mode: "100644",
          type: "blob",
          content: JSON.stringify(sounds, null, 2) + "\n",
        },
        {
          path: `${INSTRUMENT_DIR}/${slug}.json`,
          mode: "100644",
          type: "blob",
          content: JSON.stringify(buildInstrumentJson(slug, title, useDuration, range), null, 2) + "\n",
        },
        {
          path: `${HORN_RECIPE_DIR}/${slug}.json`,
          mode: "100644",
          type: "blob",
          content: JSON.stringify(buildHornRecipeJson(slug), null, 2) + "\n",
        },
        {
          path: `${AUDIO_STATE_DIR}/horn-${slug}.json`,
          mode: "100644",
          type: "blob",
          content: JSON.stringify(state, null, 2) + "\n",
        },
      ]);
    });
  } catch (err) {
    await rollbackAudioBlob(env, audioPath, slug, viewer).catch(() => undefined);
    throw err;
  }

  const row: GoatHornRow = {
    slug,
    title,
    duration_seconds: parsed.durationSeconds,
    use_duration: useDuration,
    range,
    audio_sha: audioBlobSha,
    audio_bytes: parsed.byteLength,
    submitted_by: viewer.email,
    created_at: now,
    updated_at: now,
  };
  await upsertHornRow(env.DB, row);
  await invalidatePackReleaseCache(env.DB, audTarget.repo);

  return {
    horn: rowToGalleryHorn(env, viewer, row),
    limits,
    packStatus: await getAudioPackStatus(env),
    workflowUrls: {
      resourcePack: `https://github.com/${resTarget.owner}/${resTarget.repo}/actions/workflows/${env.RELEASE_WORKFLOW_FILE || "release.yml"}`,
      audioPack: `https://github.com/${audTarget.owner}/${audTarget.repo}/actions/workflows/${env.AUDIO_RELEASE_WORKFLOW_FILE || "release.yml"}`,
    },
  };
}

export async function updateGoatHorn(
  env: Env,
  rawSlug: string,
  meta: PublishHornMetadataInput,
  viewer: ViewerInfo,
): Promise<{
  horn: GalleryGoatHorn;
  limits: AudioLimits;
  packStatus: AudioPackStatus;
  workflowUrl: string;
}> {
  const slug = assertValidSlug(rawSlug, "Goat horn");
  const title = normalizeTitle(meta.title, "Horn name");
  const useDuration = normalizeUseDuration(meta.useDuration, DEFAULT_HORN_USE_DURATION);
  const range = normalizeRange(meta.range, DEFAULT_HORN_RANGE);
  const resTarget = resourceRepoTarget(env);
  const audTarget = audioRepoTarget(env);

  let updatedRow: GoatHornRow | null = null;
  await withCommitRetry(async () => {
    const { headCommitSha, baseTreeSha, tree } = await getBranchHeadAndTree(env, resTarget);
    const instPath = `${INSTRUMENT_DIR}/${slug}.json`;
    const statePath = `${AUDIO_STATE_DIR}/horn-${slug}.json`;

    const instEntry = tree.find((e) => e.type === "blob" && e.path === instPath);
    if (!instEntry) {
      throw new HttpError(404, `Goat horn "${slug}" was not found.`);
    }

    const stateEntry = tree.find((e) => e.type === "blob" && e.path === statePath);
    const existingState = stateEntry ? await readBlobJson<AudioStateFile>(env, resTarget, stateEntry.sha) : null;
    const submittedBy = (existingState?.submitted_by || "").trim().toLowerCase() || null;

    if (!viewer.isAdmin && submittedBy !== viewer.email) {
      throw new HttpError(403, "You do not have permission to edit this goat horn.");
    }

    const now = new Date().toISOString();
    const nextState: AudioStateFile = {
      kind: "horn",
      slug,
      title,
      submitted_by: submittedBy || "",
      submitted_name: existingState?.submitted_name,
      created_at: existingState?.created_at || now,
      updated_at: now,
    };

    await commitTreeUpdate(env, resTarget, baseTreeSha, headCommitSha, `Update goat horn "${slug}" (${viewer.email})`, [
      {
        path: instPath,
        mode: "100644",
        type: "blob",
        content: JSON.stringify(buildInstrumentJson(slug, title, useDuration, range), null, 2) + "\n",
      },
      {
        path: statePath,
        mode: "100644",
        type: "blob",
        content: JSON.stringify(nextState, null, 2) + "\n",
      },
    ]);

    const existingDb = env.DB
      ? await env.DB
          .prepare("SELECT duration_seconds, audio_sha, audio_bytes FROM goat_horns WHERE slug = ?")
          .bind(slug)
          .first<{ duration_seconds: number; audio_sha: string; audio_bytes: number }>()
          .catch(() => null)
      : null;

    let audioSha = existingDb?.audio_sha || "";
    let audioBytes = Number(existingDb?.audio_bytes) || 0;
    if (!audioSha) {
      const aud = await getBranchHeadAndTree(env, audTarget);
      const match = aud.tree.find((e) => e.type === "blob" && e.path === `${AUDIO_HORNS_DIR}/${slug}.ogg`);
      if (match) {
        audioSha = match.sha;
        audioBytes = Number(match.size) || 0;
      }
    }

    updatedRow = {
      slug,
      title,
      duration_seconds: Number(existingDb?.duration_seconds) || useDuration,
      use_duration: useDuration,
      range,
      audio_sha: audioSha,
      audio_bytes: audioBytes,
      submitted_by: submittedBy || "",
      created_at: nextState.created_at,
      updated_at: now,
    };
    await upsertHornRow(env.DB, updatedRow);
  });

  if (!updatedRow) {
    throw new HttpError(500, "Failed to update goat horn.");
  }

  return {
    horn: rowToGalleryHorn(env, viewer, updatedRow),
    limits: getAudioLimits(env),
    packStatus: await getAudioPackStatus(env),
    workflowUrl: `https://github.com/${resTarget.owner}/${resTarget.repo}/actions/workflows/${env.RELEASE_WORKFLOW_FILE || "release.yml"}`,
  };
}

export async function deleteGoatHorn(
  env: Env,
  rawSlug: string,
  viewer: ViewerInfo,
): Promise<{ deleted: string; limits: AudioLimits; packStatus: AudioPackStatus }> {
  const slug = assertValidSlug(rawSlug, "Goat horn");
  const resTarget = resourceRepoTarget(env);
  const audTarget = audioRepoTarget(env);

  await withCommitRetry(async () => {
    const { headCommitSha, baseTreeSha, tree } = await getBranchHeadAndTree(env, resTarget);
    const instPath = `${INSTRUMENT_DIR}/${slug}.json`;
    const recipePath = `${HORN_RECIPE_DIR}/${slug}.json`;
    const statePath = `${AUDIO_STATE_DIR}/horn-${slug}.json`;
    const treeMap = new Map(tree.filter((e) => e.type === "blob").map((e) => [e.path, e]));

    if (!treeMap.has(instPath) && !treeMap.has(recipePath)) {
      throw new HttpError(404, `Goat horn "${slug}" was not found.`);
    }

    const stateEntry = treeMap.get(statePath);
    const state = stateEntry ? await readBlobJson<AudioStateFile>(env, resTarget, stateEntry.sha) : null;
    const submittedBy = (state?.submitted_by || "").trim().toLowerCase() || null;

    if (!viewer.isAdmin && submittedBy !== viewer.email) {
      throw new HttpError(403, "You do not have permission to delete this goat horn.");
    }

    const updates: TreeUpdateItem[] = [];
    for (const p of [instPath, recipePath, statePath]) {
      if (treeMap.has(p)) {
        updates.push({ path: p, mode: "100644", type: "blob", sha: null });
      }
    }

    const sounds = await readSoundsJson(env, tree);
    if (Object.prototype.hasOwnProperty.call(sounds, `instrument.${slug}`)) {
      delete sounds[`instrument.${slug}`];
      updates.push({
        path: SOUNDS_JSON_PATH,
        mode: "100644",
        type: "blob",
        content: JSON.stringify(sounds, null, 2) + "\n",
      });
    }

    await commitTreeUpdate(env, resTarget, baseTreeSha, headCommitSha, `Remove goat horn "${slug}" (${viewer.email})`, updates);
  });

  await withCommitRetry(async () => {
    const { headCommitSha, baseTreeSha, tree } = await getBranchHeadAndTree(env, audTarget);
    const audioPath = `${AUDIO_HORNS_DIR}/${slug}.ogg`;
    if (!tree.some((e) => e.type === "blob" && e.path === audioPath)) return;
    await commitTreeUpdate(env, audTarget, baseTreeSha, headCommitSha, `Remove goat horn audio "${slug}" (${viewer.email})`, [
      { path: audioPath, mode: "100644", type: "blob", sha: null },
    ]);
  });

  await deleteAudioRow(env.DB, "goat_horns", slug);
  await invalidatePackReleaseCache(env.DB, audTarget.repo);

  return {
    deleted: slug,
    limits: getAudioLimits(env),
    packStatus: await getAudioPackStatus(env),
  };
}

export async function dispatchAudioAndResourceWorkflows(
  env: Env,
  targets: { resourcePack?: boolean; audioPack?: boolean },
): Promise<void> {
  const jobs: Promise<unknown>[] = [];
  if (targets.resourcePack) {
    jobs.push(dispatchWorkflow(env, resourceRepoTarget(env), env.RELEASE_WORKFLOW_FILE || "release.yml"));
  }
  if (targets.audioPack) {
    jobs.push(dispatchWorkflow(env, audioRepoTarget(env), env.AUDIO_RELEASE_WORKFLOW_FILE || "release.yml"));
  }
  await Promise.all(jobs);
}
