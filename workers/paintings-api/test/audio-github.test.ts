import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { buildSyntheticOggVorbis } from "./ogg.test";

const TEST_AUD = "test-policy-aud-audio";
const TEST_TEAM = "collegedebt.cloudflareaccess.com";

let rsaKeys: CryptoKeyPair;
let publicJwk: JsonWebKey & { kid: string; alg: string; use: string };

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function signJwt(payloadOverrides: Record<string, unknown>): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT", kid: "test-key-audio" };
  const payload = {
    aud: [TEST_AUD],
    iss: `https://${TEST_TEAM}`,
    exp: now + 600,
    nbf: now - 10,
    sub: "sub-audio",
    email: "player@collegedebt.app",
    name: "Player",
    ...payloadOverrides,
  };
  const headerB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(header)));
  const payloadB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const sigBuf = await crypto.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" },
    rsaKeys.privateKey,
    new TextEncoder().encode(`${headerB64}.${payloadB64}`),
  );
  return `${headerB64}.${payloadB64}.${toBase64Url(new Uint8Array(sigBuf))}`;
}

function makeTestEnv(overrides: Partial<Record<keyof Env, unknown>> = {}): Env {
  return {
    ...env,
    POLICY_AUD: TEST_AUD,
    ADMIN_EMAILS: "admin@collegedebt.app",
    GITHUB_TOKEN: "ghp_test_token",
    GITHUB_OWNER: "College-Debt",
    GITHUB_REPO: "resource-pack",
    AUDIO_GITHUB_REPO: "audio-pack",
    GITHUB_BRANCH: "main",
    RELEASE_WORKFLOW_FILE: "release.yml",
    AUDIO_RELEASE_WORKFLOW_FILE: "release.yml",
    AUDIO_DISC_MAX_BYTES: "10485760",
    AUDIO_HORN_MAX_BYTES: "524288",
    AUDIO_DISC_MAX_SECONDS: "360",
    AUDIO_HORN_MAX_SECONDS: "10",
    AUDIO_PACK_LIMIT_BYTES: "262144000",
    ...overrides,
  } as Env;
}

async function resetAudioDb(): Promise<void> {
  await env.DB.prepare("DROP TABLE IF EXISTS music_discs").run();
  await env.DB.prepare("DROP TABLE IF EXISTS goat_horns").run();
  await env.DB.prepare("DROP TABLE IF EXISTS pack_releases").run();
  await env.DB.prepare(
    `CREATE TABLE music_discs (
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
    )`,
  ).run();
  await env.DB.prepare(
    `CREATE TABLE goat_horns (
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
    )`,
  ).run();
  await env.DB.prepare(
    `CREATE TABLE pack_releases (
      repo TEXT PRIMARY KEY,
      tag_name TEXT NOT NULL DEFAULT '',
      zip_bytes INTEGER NOT NULL DEFAULT 0,
      download_url TEXT NOT NULL DEFAULT '',
      checked_at TEXT NOT NULL
    )`,
  ).run();
}

interface MockRepoState {
  headSha: string;
  files: Map<string, { sha: string; content: string; size: number }>;
  dispatches: string[];
  failNextCommit?: boolean;
}

function createGithubMock(options: { releaseZipBytes?: number } = {}) {
  let shaCounter = 1;
  const repos: Record<string, MockRepoState> = {
    "College-Debt/resource-pack": {
      headSha: "commit-res-0",
      files: new Map([
        [
          "resource-pack/assets/cdsmp/sounds.json",
          { sha: "sha-sounds-0", content: "{}", size: 2 },
        ],
      ]),
      dispatches: [],
    },
    "College-Debt/audio-pack": {
      headSha: "commit-aud-0",
      files: new Map(),
      dispatches: [],
    },
  };

  const pendingBlobs = new Map<string, { content: string; size: number }>();

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(urlStr);

    if (url.hostname === TEST_TEAM && url.pathname === "/cdn-cgi/access/certs") {
      return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 });
    }

    if (url.hostname !== "api.github.com") {
      return new Response("Not found", { status: 404 });
    }

    const method = (init?.method || "GET").toUpperCase();
    const parts = url.pathname.split("/").filter(Boolean);
    // /repos/:owner/:repo/...
    const repoKey = `${parts[1]}/${parts[2]}`;
    const state = repos[repoKey];
    if (!state) {
      return new Response(JSON.stringify({ message: "Unknown repo" }), { status: 404 });
    }

    const rest = "/" + parts.slice(3).join("/");

    if (method === "GET" && rest.startsWith("/git/ref/heads/")) {
      return new Response(JSON.stringify({ object: { sha: state.headSha } }), { status: 200 });
    }
    if (method === "GET" && rest.startsWith("/git/commits/")) {
      return new Response(JSON.stringify({ tree: { sha: `tree-${state.headSha}` } }), { status: 200 });
    }
    if (method === "GET" && rest.startsWith("/git/trees/")) {
      const tree = Array.from(state.files.entries()).map(([path, entry]) => ({
        path,
        mode: "100644",
        type: "blob",
        sha: entry.sha,
        size: entry.size,
      }));
      return new Response(JSON.stringify({ sha: `tree-${state.headSha}`, tree }), { status: 200 });
    }
    if (method === "GET" && rest.startsWith("/git/blobs/")) {
      const sha = rest.slice("/git/blobs/".length);
      for (const entry of state.files.values()) {
        if (entry.sha === sha) {
          return new Response(JSON.stringify({ content: encodeUtf8Base64(entry.content) }), { status: 200 });
        }
      }
      return new Response(JSON.stringify({ message: "Blob not found" }), { status: 404 });
    }
    if (method === "POST" && rest === "/git/blobs") {
      const body = JSON.parse(String(init?.body || "{}")) as { content: string };
      const sha = `blob-${shaCounter++}`;
      const decodedBytes = Math.floor((body.content.length * 3) / 4);
      pendingBlobs.set(sha, { content: body.content, size: decodedBytes });
      return new Response(JSON.stringify({ sha }), { status: 201 });
    }
    if (method === "POST" && rest === "/git/trees") {
      if (state.failNextCommit) {
        state.failNextCommit = false;
        return new Response(JSON.stringify({ message: "Simulated resource-pack failure" }), { status: 500 });
      }
      const body = JSON.parse(String(init?.body || "{}")) as {
        tree: Array<{ path: string; sha?: string | null; content?: string }>;
      };
      for (const item of body.tree) {
        if (item.sha === null) {
          state.files.delete(item.path);
        } else if (item.sha) {
          const blob = pendingBlobs.get(item.sha);
          state.files.set(item.path, {
            sha: item.sha,
            content: blob?.content || "",
            size: blob?.size || 0,
          });
        } else if (typeof item.content === "string") {
          state.files.set(item.path, {
            sha: `blob-${shaCounter++}`,
            content: item.content,
            size: item.content.length,
          });
        }
      }
      return new Response(JSON.stringify({ sha: `new-tree-${shaCounter++}` }), { status: 201 });
    }
    if (method === "POST" && rest === "/git/commits") {
      const sha = `commit-${shaCounter++}`;
      state.headSha = sha;
      return new Response(JSON.stringify({ sha }), { status: 201 });
    }
    if (method === "PATCH" && rest.startsWith("/git/refs/heads/")) {
      return new Response(JSON.stringify({ object: { sha: state.headSha } }), { status: 200 });
    }
    if (method === "POST" && rest.includes("/dispatches")) {
      state.dispatches.push(rest);
      return new Response(null, { status: 204 });
    }
    if (method === "GET" && rest === "/releases/latest") {
      if (options.releaseZipBytes === undefined) {
        return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
      }
      return new Response(
        JSON.stringify({
          tag_name: "v2026.12.03-101",
          html_url: "https://github.com/College-Debt/audio-pack/releases/tag/v2026.12.03-101",
          assets: [
            {
              name: "audio-pack.zip",
              size: options.releaseZipBytes,
              browser_download_url: "https://github.com/College-Debt/audio-pack/releases/download/v2026.12.03-101/audio-pack.zip",
            },
          ],
        }),
        { status: 200 },
      );
    }

    return new Response(JSON.stringify({ message: `Unhandled ${method} ${rest}` }), { status: 404 });
  });

  return { repos, fetchMock };
}

async function runRequest(request: Request, testEnv: Env): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(request, testEnv, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

describe("music discs & goat horns API", () => {
  beforeAll(async () => {
    rsaKeys = (await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    const exported = (await crypto.subtle.exportKey("jwk", rsaKeys.publicKey)) as JsonWebKey;
    publicJwk = { ...exported, kid: "test-key-audio", alg: "RS256", use: "sig" };
  });

  beforeEach(async () => {
    await resetAudioDb();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("publishes, edits metadata without rebuilding audio-pack, and deletes a music disc", async () => {
    const mock = createGithubMock({ releaseZipBytes: 1200 });
    vi.stubGlobal("fetch", mock.fetchMock);
    const jwt = await signJwt({ email: "member@collegedebt.app", name: "Member" });
    const testEnv = makeTestEnv();

    const oggBytes = buildSyntheticOggVorbis({ durationSeconds: 42.5 });
    const form = new FormData();
    form.append("audio", new File([oggBytes], "my-song.ogg", { type: "audio/ogg" }));
    form.append(
      "metadata",
      JSON.stringify({
        title: "Midnight Run",
        artist: "Zero",
        comparatorOutput: 9,
        discColor: "#33ccff",
      }),
    );

    const postRes = await runRequest(
      new Request("https://collegedebt.app/api/music-discs", {
        method: "POST",
        headers: { "Cf-Access-Jwt-Assertion": jwt },
        body: form,
      }),
      testEnv,
    );
    expect(postRes.status).toBe(201);
    const postData = (await postRes.json()) as {
      disc: { slug: string; title: string; artist: string; durationSeconds: number; discColor: number };
      limits: { discMaxSeconds: number };
    };
    expect(postData.disc.slug).toBe("midnight_run");
    expect(postData.disc.durationSeconds).toBeCloseTo(42.5, 2);
    expect(postData.disc.discColor).toBe(0x33ccff);
    expect(postData.limits.discMaxSeconds).toBe(360);

    // Both repos populated + both workflows dispatched
    expect(mock.repos["College-Debt/audio-pack"].files.has("assets/cdsmp/sounds/records/midnight_run.ogg")).toBe(true);
    const recipeText =
      mock.repos["College-Debt/resource-pack"].files.get("data-pack/data/cdsmp/recipe/jukebox_song/midnight_run.json")
        ?.content || "";
    const recipe = JSON.parse(recipeText);
    expect(recipe.ingredient).toBe("#cdsmp:music_discs");
    expect(recipe.result.components["minecraft:jukebox_playable"]).toBe("cdsmp:midnight_run");
    expect(recipe.result.components["minecraft:dyed_color"]).toBe(0x33ccff);
    expect(mock.repos["College-Debt/audio-pack"].dispatches.length).toBe(1);
    expect(mock.repos["College-Debt/resource-pack"].dispatches.length).toBe(1);

    // Non-owner cannot PATCH
    const otherJwt = await signJwt({ email: "stranger@collegedebt.app" });
    const forbidRes = await runRequest(
      new Request("https://collegedebt.app/api/music-discs/midnight_run", {
        method: "PATCH",
        headers: { "Cf-Access-Jwt-Assertion": otherJwt, "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Hijack", artist: "X", comparatorOutput: 1, discColor: "#000000" }),
      }),
      testEnv,
    );
    expect(forbidRes.status).toBe(403);

    // Owner PATCH only updates resource-pack (does NOT dispatch audio-pack workflow)
    const patchRes = await runRequest(
      new Request("https://collegedebt.app/api/music-discs/midnight_run", {
        method: "PATCH",
        headers: { "Cf-Access-Jwt-Assertion": jwt, "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Midnight Run v2", artist: "Zero", comparatorOutput: 12, discColor: "#ff5500" }),
      }),
      testEnv,
    );
    expect(patchRes.status).toBe(200);
    expect(mock.repos["College-Debt/audio-pack"].dispatches.length).toBe(1);
    expect(mock.repos["College-Debt/resource-pack"].dispatches.length).toBe(2);

    // Admin DELETE removes from both repos
    const adminJwt = await signJwt({ email: "admin@collegedebt.app" });
    const delRes = await runRequest(
      new Request("https://collegedebt.app/api/music-discs/midnight_run", {
        method: "DELETE",
        headers: { "Cf-Access-Jwt-Assertion": adminJwt },
      }),
      testEnv,
    );
    expect(delRes.status).toBe(200);
    expect(mock.repos["College-Debt/audio-pack"].files.has("assets/cdsmp/sounds/records/midnight_run.ogg")).toBe(false);
    expect(mock.repos["College-Debt/resource-pack"].files.has("data-pack/data/cdsmp/jukebox_song/midnight_run.json")).toBe(false);
  });

  it("rolls back audio-pack blob if resource-pack commit fails", async () => {
    const mock = createGithubMock();
    mock.repos["College-Debt/resource-pack"].failNextCommit = true;
    vi.stubGlobal("fetch", mock.fetchMock);
    const jwt = await signJwt({ email: "member@collegedebt.app" });

    const oggBytes = buildSyntheticOggVorbis({ durationSeconds: 5 });
    const form = new FormData();
    form.append("audio", new File([oggBytes], "horn.ogg", { type: "audio/ogg" }));
    form.append("metadata", JSON.stringify({ title: "Alert Horn", useDuration: 5, range: 128 }));

    const res = await runRequest(
      new Request("https://collegedebt.app/api/goat-horns", {
        method: "POST",
        headers: { "Cf-Access-Jwt-Assertion": jwt },
        body: form,
      }),
      makeTestEnv(),
    );
    expect(res.status).toBe(502);
    expect(mock.repos["College-Debt/audio-pack"].files.has("assets/cdsmp/sounds/horn/alert_horn.ogg")).toBe(false);
  });

  it("never blocks uploads above AUDIO_PACK_LIMIT_BYTES and signals manual download redirect", async () => {
    const mock = createGithubMock({ releaseZipBytes: 1200 });
    vi.stubGlobal("fetch", mock.fetchMock);
    const jwt = await signJwt({ email: "member@collegedebt.app" });
    // Set tiny 500-byte pack limit via Worker var to verify threshold behavior
    const testEnv = makeTestEnv({ AUDIO_PACK_LIMIT_BYTES: "500" });

    const oggBytes = buildSyntheticOggVorbis({ durationSeconds: 4, extraPaddingBytes: 600 });
    const form = new FormData();
    form.append("audio", new File([oggBytes], "horn.ogg", { type: "audio/ogg" }));
    form.append("metadata", JSON.stringify({ title: "Rally Horn", useDuration: 4, range: 256 }));

    const res = await runRequest(
      new Request("https://collegedebt.app/api/goat-horns", {
        method: "POST",
        headers: { "Cf-Access-Jwt-Assertion": jwt },
        body: form,
      }),
      testEnv,
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      packStatus: { exceedsServerLimit: boolean; limitBytes: number; downloadUrl: string };
    };
    expect(body.packStatus.limitBytes).toBe(500);
    expect(body.packStatus.exceedsServerLimit).toBe(true);
    expect(body.packStatus.downloadUrl).toBe("/api/audio-pack/download");

    const dlRes = await runRequest(
      new Request("https://collegedebt.app/api/audio-pack/download", {
        method: "GET",
        headers: { "Cf-Access-Jwt-Assertion": jwt },
      }),
      testEnv,
    );
    expect(dlRes.status).toBe(302);
    expect(dlRes.headers.get("Location")).toContain("audio-pack.zip");
  });
});
