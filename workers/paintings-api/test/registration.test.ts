import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { formatFloodgateName, xuidToFloodgateUuid } from "../src/registration";

const TEST_AUD = "test-policy-aud-123";
const TEST_TEAM = "collegedebt.cloudflareaccess.com";
const SYNC_TOKEN = "sync-secret-token-for-tests";

let rsaKeys: CryptoKeyPair;
let publicJwk: JsonWebKey & { kid: string; alg: string; use: string };

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function signJwt(payloadOverrides: Record<string, unknown>): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT", kid: "test-key-1" };
  const payload = {
    aud: [TEST_AUD],
    iss: `https://${TEST_TEAM}`,
    exp: now + 600,
    nbf: now - 10,
    sub: "sub-default",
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
    ADMIN_EMAILS: "quang@quangmn.com",
    GITHUB_TOKEN: "ghp_test_token",
    WHITELIST_SYNC_TOKEN: SYNC_TOKEN,
    FLOODGATE_USERNAME_PREFIX: ".",
    FLOODGATE_REPLACE_SPACES: "true",
    ...overrides,
  } as Env;
}

async function resetDb(): Promise<void> {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS player_profiles (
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
    )`,
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS whitelist_overrides (
      uuid TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      added_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
  ).run();
  await env.DB.prepare("DELETE FROM player_profiles").run();
  await env.DB.prepare("DELETE FROM whitelist_overrides").run();
}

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
  publicJwk = { ...exported, kid: "test-key-1", alg: "RS256", use: "sig" };
});

beforeEach(async () => {
  await resetDb();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Floodgate UUID and name formatting", () => {
  it("converts decimal Xbox XUID to zero-padded Floodgate UUID", () => {
    expect(xuidToFloodgateUuid("2535432196048835")).toBe("00000000-0000-0000-0009-01f64f65c7c3");
    expect(formatFloodgateName("Cool Gamer", { FLOODGATE_USERNAME_PREFIX: ".", FLOODGATE_REPLACE_SPACES: "true" })).toBe(
      ".Cool_Gamer",
    );
  });
});

describe("Profile registration & whitelist API", () => {
  it("registers, freely edits, clears Java & Bedrock profiles, and exports Floodgate-formatted whitelist.json with ETag", async () => {
    const memberJwt = await signJwt({ email: "member@collegedebt.app", name: "Member", sub: "sub-member" });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === `https://${TEST_TEAM}/cdn-cgi/access/certs`) {
        return Response.json({ keys: [publicJwk] });
      }
      if (url === "https://api.minecraftservices.com/minecraft/profile/lookup/name/Notch") {
        return Response.json({ id: "069a79f444e94726a5befca90e38aaf5", name: "Notch" });
      }
      if (url === "https://api.minecraftservices.com/minecraft/profile/lookup/name/jeb_") {
        return Response.json({ id: "853c80ef3c3749fdaa49938b674adae6", name: "jeb_" });
      }
      if (url === "https://api.geysermc.org/v2/xbox/xuid/Cool%20Gamer") {
        return Response.json({ xuid: 2535432196048835, gamertag: "Cool Gamer" });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    // Seed an existing override first
    await env.DB.prepare(
      "INSERT INTO whitelist_overrides (uuid, name, note, added_by, created_at) VALUES (?, ?, ?, ?, ?)",
    )
      .bind("f0676895-555c-45dc-962e-5ba5ba294cba", "CherryQuartzio", "Pre-seeded", "system", "2026-12-01T00:00:00Z")
      .run();

    // 1. Register Java + Bedrock
    const ctx1 = createExecutionContext();
    const putRes = await worker.fetch(
      new Request("https://collegedebt.app/api/profile", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "Cf-Access-Jwt-Assertion": memberJwt,
        },
        body: JSON.stringify({ javaUsername: "Notch", bedrockGamertag: "Cool Gamer" }),
      }),
      makeTestEnv(),
      ctx1,
    );
    await waitOnExecutionContext(ctx1);
    expect(putRes.status).toBe(200);
    const putBody = (await putRes.json()) as {
      profile: { javaUuid: string; javaName: string; bedrockFloodgateUuid: string; bedrockGamertag: string };
    };
    expect(putBody.profile.javaUuid).toBe("069a79f4-44e9-4726-a5be-fca90e38aaf5");
    expect(putBody.profile.bedrockFloodgateUuid).toBe("00000000-0000-0000-0009-01f64f65c7c3");

    // 2. Freely edit Java username without cooldown/lock
    const ctx2 = createExecutionContext();
    const editRes = await worker.fetch(
      new Request("https://collegedebt.app/api/profile", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "Cf-Access-Jwt-Assertion": memberJwt,
        },
        body: JSON.stringify({ javaUsername: "jeb_" }),
      }),
      makeTestEnv(),
      ctx2,
    );
    await waitOnExecutionContext(ctx2);
    expect(editRes.status).toBe(200);
    const editBody = (await editRes.json()) as { profile: { javaName: string; bedrockGamertag: string } };
    expect(editBody.profile.javaName).toBe("jeb_");
    expect(editBody.profile.bedrockGamertag).toBe("Cool Gamer"); // preserved when omitted

    // 3. Whitelist feed requires valid Bearer token
    const ctxUnauth = createExecutionContext();
    const badFeedRes = await worker.fetch(
      new Request("https://collegedebt.app/api/whitelist.json", {
        headers: { Authorization: "Bearer wrong-token" },
      }),
      makeTestEnv(),
      ctxUnauth,
    );
    await waitOnExecutionContext(ctxUnauth);
    expect(badFeedRes.status).toBe(401);

    // 4. Valid feed returns seeded + Java + Floodgate entries and ETag
    const ctxFeed = createExecutionContext();
    const feedRes = await worker.fetch(
      new Request("https://collegedebt.app/api/whitelist.json", {
        headers: { Authorization: `Bearer ${SYNC_TOKEN}` },
      }),
      makeTestEnv(),
      ctxFeed,
    );
    await waitOnExecutionContext(ctxFeed);
    expect(feedRes.status).toBe(200);
    const etag = feedRes.headers.get("ETag");
    expect(etag).toBeTruthy();
    const whitelist = (await feedRes.json()) as Array<{ uuid: string; name: string }>;
    expect(whitelist).toEqual(
      expect.arrayContaining([
        { uuid: "f0676895-555c-45dc-962e-5ba5ba294cba", name: "CherryQuartzio" },
        { uuid: "853c80ef-3c37-49fd-aa49-938b674adae6", name: "jeb_" },
        { uuid: "00000000-0000-0000-0009-01f64f65c7c3", name: ".Cool_Gamer" },
      ]),
    );

    // 5. Conditional If-None-Match -> 304 Not Modified
    const ctx304 = createExecutionContext();
    const res304 = await worker.fetch(
      new Request("https://collegedebt.app/api/whitelist.json", {
        headers: {
          Authorization: `Bearer ${SYNC_TOKEN}`,
          "If-None-Match": etag!,
        },
      }),
      makeTestEnv(),
      ctx304,
    );
    await waitOnExecutionContext(ctx304);
    expect(res304.status).toBe(304);
  });

  it("rejects duplicate Java UUID claims (409) and enforces admin blocklist", async () => {
    const memberAJwt = await signJwt({ email: "a@collegedebt.app", name: "A" });
    const memberBJwt = await signJwt({ email: "b@collegedebt.app", name: "B" });
    const adminJwt = await signJwt({ email: "quang@quangmn.com", name: "Quang" });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === `https://${TEST_TEAM}/cdn-cgi/access/certs`) {
        return Response.json({ keys: [publicJwk] });
      }
      if (url === "https://api.minecraftservices.com/minecraft/profile/lookup/name/AlphaPlayer") {
        return Response.json({ id: "11111111222233334444555555555555", name: "AlphaPlayer" });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const ctxA = createExecutionContext();
    const resA = await worker.fetch(
      new Request("https://collegedebt.app/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "Cf-Access-Jwt-Assertion": memberAJwt },
        body: JSON.stringify({ javaUsername: "AlphaPlayer" }),
      }),
      makeTestEnv(),
      ctxA,
    );
    await waitOnExecutionContext(ctxA);
    expect(resA.status).toBe(200);

    // Member B cannot hijack Member A's Minecraft account
    const ctxB = createExecutionContext();
    const resB = await worker.fetch(
      new Request("https://collegedebt.app/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "Cf-Access-Jwt-Assertion": memberBJwt },
        body: JSON.stringify({ javaUsername: "AlphaPlayer" }),
      }),
      makeTestEnv(),
      ctxB,
    );
    await waitOnExecutionContext(ctxB);
    expect(resB.status).toBe(409);

    // Non-admin cannot hit admin endpoints
    const ctxNonAdmin = createExecutionContext();
    const nonAdminRes = await worker.fetch(
      new Request("https://collegedebt.app/api/profile/admin", {
        headers: { "Cf-Access-Jwt-Assertion": memberAJwt },
      }),
      makeTestEnv(),
      ctxNonAdmin,
    );
    await waitOnExecutionContext(ctxNonAdmin);
    expect(nonAdminRes.status).toBe(403);

    // Admin blocks Member A -> excludes Member A from whitelist & blocks edits
    const ctxBlock = createExecutionContext();
    const blockRes = await worker.fetch(
      new Request("https://collegedebt.app/api/profile/admin/users/a%40collegedebt.app", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Cf-Access-Jwt-Assertion": adminJwt },
        body: JSON.stringify({ isBlocked: true }),
      }),
      makeTestEnv(),
      ctxBlock,
    );
    await waitOnExecutionContext(ctxBlock);
    expect(blockRes.status).toBe(200);

    const ctxBlockedPut = createExecutionContext();
    const blockedPut = await worker.fetch(
      new Request("https://collegedebt.app/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "Cf-Access-Jwt-Assertion": memberAJwt },
        body: JSON.stringify({ javaUsername: null }),
      }),
      makeTestEnv(),
      ctxBlockedPut,
    );
    await waitOnExecutionContext(ctxBlockedPut);
    expect(blockedPut.status).toBe(403);

    const ctxFeed = createExecutionContext();
    const feedRes = await worker.fetch(
      new Request("https://collegedebt.app/api/whitelist.json", {
        headers: { Authorization: `Bearer ${SYNC_TOKEN}` },
      }),
      makeTestEnv(),
      ctxFeed,
    );
    await waitOnExecutionContext(ctxFeed);
    expect(feedRes.status).toBe(200);
    expect(await feedRes.json()).toEqual([]);
  });

  it("allows admins to register on behalf of a member by attaching an email and migrates matching pre-seeded overrides", async () => {
    const adminJwt = await signJwt({ email: "quang@quangmn.com", name: "Quang" });
    const targetJwt = await signJwt({ email: "zeroaf@collegedebt.app", name: "Zeroaf" });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === `https://${TEST_TEAM}/cdn-cgi/access/certs`) {
        return Response.json({ keys: [publicJwk] });
      }
      if (url === "https://api.minecraftservices.com/minecraft/profile/lookup/name/Zeroaf") {
        return Response.json({ id: "5fa51e6dbaa74d8c9a50867936671eab", name: "Zeroaf" });
      }
      if (url === "https://api.geysermc.org/v2/xbox/xuid/ZeroafBox") {
        return Response.json({ xuid: 2535432196048835, gamertag: "ZeroafBox" });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    await env.DB.prepare(
      "INSERT INTO whitelist_overrides (uuid, name, note, added_by, created_at) VALUES (?, ?, ?, ?, ?)",
    )
      .bind("5fa51e6d-baa7-4d8c-9a50-867936671eab", "Zeroaf", "Pre-seeded", "system", "2026-12-01T00:00:00Z")
      .run();

    const ctxReg = createExecutionContext();
    const regRes = await worker.fetch(
      new Request("https://collegedebt.app/api/profile/admin/overrides", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Cf-Access-Jwt-Assertion": adminJwt },
        body: JSON.stringify({
          email: "Zeroaf@collegedebt.app",
          javaUsername: "Zeroaf",
          bedrockGamertag: "ZeroafBox",
        }),
      }),
      makeTestEnv(),
      ctxReg,
    );
    await waitOnExecutionContext(ctxReg);
    expect(regRes.status).toBe(201);
    const regBody = (await regRes.json()) as {
      mode: string;
      profile: { userKey: string; javaName: string; bedrockGamertag: string; bedrockFloodgateUuid: string };
    };
    expect(regBody.mode).toBe("profile");
    expect(regBody.profile).toMatchObject({
      userKey: "zeroaf@collegedebt.app",
      javaName: "Zeroaf",
      bedrockGamertag: "ZeroafBox",
      bedrockFloodgateUuid: "00000000-0000-0000-0009-01f64f65c7c3",
    });

    // Matching pre-seeded override row was migrated cleanly into player_profiles
    const ctxAdmin = createExecutionContext();
    const adminRes = await worker.fetch(
      new Request("https://collegedebt.app/api/profile/admin", {
        headers: { "Cf-Access-Jwt-Assertion": adminJwt },
      }),
      makeTestEnv(),
      ctxAdmin,
    );
    await waitOnExecutionContext(ctxAdmin);
    const adminBody = (await adminRes.json()) as { profiles: unknown[]; overrides: unknown[] };
    expect(adminBody.profiles).toHaveLength(1);
    expect(adminBody.overrides).toHaveLength(0);

    // Target member sees the linked accounts immediately upon opening /account/
    const ctxMember = createExecutionContext();
    const memberRes = await worker.fetch(
      new Request("https://collegedebt.app/api/profile", {
        headers: { "Cf-Access-Jwt-Assertion": targetJwt },
      }),
      makeTestEnv(),
      ctxMember,
    );
    await waitOnExecutionContext(ctxMember);
    const memberBody = (await memberRes.json()) as { profile: { javaName: string; bedrockGamertag: string } };
    expect(memberBody.profile.javaName).toBe("Zeroaf");
    expect(memberBody.profile.bedrockGamertag).toBe("ZeroafBox");
  });
});
