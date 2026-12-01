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
  await env.DB.prepare("DROP TABLE IF EXISTS player_profiles").run();
  await env.DB.prepare("DROP TABLE IF EXISTS whitelist_overrides").run();
  await env.DB.prepare(
    `CREATE TABLE player_profiles (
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
    )`,
  ).run();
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

describe("Unified profile registration & whitelist API", () => {
  it("registers, edits, clears Java & Bedrock profiles, and exports Floodgate-formatted whitelist.json with ETag", async () => {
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

    // Insert an unlinked pre-seeded row directly in the unified table
    await env.DB.prepare(
      `INSERT INTO player_profiles (
        id, email, access_sub, java_uuid, java_name,
        bedrock_xuid, bedrock_floodgate_uuid, bedrock_gamertag,
        note, is_blocked, created_at, updated_at
      ) VALUES (?, NULL, NULL, ?, ?, NULL, NULL, NULL, ?, 0, ?, ?)`,
    )
      .bind(
        "seed-cherry",
        "f0676895-555c-45dc-962e-5ba5ba294cba",
        "CherryQuartzio",
        "Pre-seeded",
        "2026-12-01T00:00:00Z",
        "2026-12-01T00:00:00Z",
      )
      .run();

    // 1. Register Java + Bedrock
    const ctx1 = createExecutionContext();
    const putRes = await worker.fetch(
      new Request("https://collegedebt.app/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "Cf-Access-Jwt-Assertion": memberJwt },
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
        headers: { "Content-Type": "application/json", "Cf-Access-Jwt-Assertion": memberJwt },
        body: JSON.stringify({ javaUsername: "jeb_" }),
      }),
      makeTestEnv(),
      ctx2,
    );
    await waitOnExecutionContext(ctx2);
    expect(editRes.status).toBe(200);
    const editBody = (await editRes.json()) as { profile: { javaName: string; bedrockGamertag: string } };
    expect(editBody.profile.javaName).toBe("jeb_");
    expect(editBody.profile.bedrockGamertag).toBe("Cool Gamer");

    // 3. Whitelist feed requires Bearer token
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

    // 4. Feed returns unlinked pre-seeded + Java + Floodgate entries and ETag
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
    expect(await feedRes.json()).toEqual(
      expect.arrayContaining([
        { uuid: "f0676895-555c-45dc-962e-5ba5ba294cba", name: "CherryQuartzio" },
        { uuid: "853c80ef-3c37-49fd-aa49-938b674adae6", name: "jeb_" },
        { uuid: "00000000-0000-0000-0009-01f64f65c7c3", name: ".Cool_Gamer" },
      ]),
    );

    // 5. Conditional If-None-Match -> 304
    const ctx304 = createExecutionContext();
    const res304 = await worker.fetch(
      new Request("https://collegedebt.app/api/whitelist.json", {
        headers: { Authorization: `Bearer ${SYNC_TOKEN}`, "If-None-Match": etag! },
      }),
      makeTestEnv(),
      ctx304,
    );
    await waitOnExecutionContext(ctx304);
    expect(res304.status).toBe(304);
  });

  it("supports admin create without email, pencil PATCH edit (email, Java, Bedrock, block), delete, and auto-claiming pre-seeded accounts", async () => {
    const adminJwt = await signJwt({ email: "quang@quangmn.com", name: "Quang" });
    const friendJwt = await signJwt({ email: "zeroaf@collegedebt.app", name: "Zeroaf" });
    const otherJwt = await signJwt({ email: "other@collegedebt.app", name: "Other" });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === `https://${TEST_TEAM}/cdn-cgi/access/certs`) {
        return Response.json({ keys: [publicJwk] });
      }
      if (url === "https://api.minecraftservices.com/minecraft/profile/lookup/name/Zeroaf") {
        return Response.json({ id: "5fa51e6dbaa74d8c9a50867936671eab", name: "Zeroaf" });
      }
      if (url === "https://api.minecraftservices.com/minecraft/profile/lookup/name/AlphaPlayer") {
        return Response.json({ id: "11111111222233334444555555555555", name: "AlphaPlayer" });
      }
      if (url === "https://api.geysermc.org/v2/xbox/xuid/ZeroafBox") {
        return Response.json({ xuid: 2535432196048835, gamertag: "ZeroafBox" });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    // Non-admin blocked from admin endpoints
    const ctxNonAdmin = createExecutionContext();
    const nonAdminRes = await worker.fetch(
      new Request("https://collegedebt.app/api/profile/admin", {
        headers: { "Cf-Access-Jwt-Assertion": otherJwt },
      }),
      makeTestEnv(),
      ctxNonAdmin,
    );
    await waitOnExecutionContext(ctxNonAdmin);
    expect(nonAdminRes.status).toBe(403);

    // 1. Admin registers a Java user WITHOUT an email
    const ctxCreate = createExecutionContext();
    const createRes = await worker.fetch(
      new Request("https://collegedebt.app/api/profile/admin/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Cf-Access-Jwt-Assertion": adminJwt },
        body: JSON.stringify({ javaUsername: "Zeroaf", note: "Pre-seeded friend" }),
      }),
      makeTestEnv(),
      ctxCreate,
    );
    await waitOnExecutionContext(ctxCreate);
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as {
      account: { id: string; email: string | null; javaName: string; note: string };
    };
    expect(createdBody.account.email).toBeNull();
    expect(createdBody.account.javaName).toBe("Zeroaf");
    expect(createdBody.account.note).toBe("Pre-seeded friend");

    // 2. Admin uses pencil edit (PATCH) to attach an email + add Bedrock + note
    const rowId = createdBody.account.id;
    const ctxPatch = createExecutionContext();
    const patchRes = await worker.fetch(
      new Request(`https://collegedebt.app/api/profile/admin/accounts/${encodeURIComponent(rowId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Cf-Access-Jwt-Assertion": adminJwt },
        body: JSON.stringify({
          email: "Zeroaf@collegedebt.app",
          bedrockGamertag: "ZeroafBox",
          note: "Linked owner",
        }),
      }),
      makeTestEnv(),
      ctxPatch,
    );
    await waitOnExecutionContext(ctxPatch);
    expect(patchRes.status).toBe(200);
    const patchedBody = (await patchRes.json()) as {
      account: { id: string; email: string; javaName: string; bedrockGamertag: string; note: string };
    };
    expect(patchedBody.account).toMatchObject({
      id: rowId,
      email: "zeroaf@collegedebt.app",
      javaName: "Zeroaf",
      bedrockGamertag: "ZeroafBox",
      note: "Linked owner",
    });

    // 3. Another member cannot claim Zeroaf now that an email is attached (409)
    const ctxSteal = createExecutionContext();
    const stealRes = await worker.fetch(
      new Request("https://collegedebt.app/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "Cf-Access-Jwt-Assertion": otherJwt },
        body: JSON.stringify({ javaUsername: "Zeroaf" }),
      }),
      makeTestEnv(),
      ctxSteal,
    );
    await waitOnExecutionContext(ctxSteal);
    expect(stealRes.status).toBe(409);

    // 4. Target friend sees linked profile on GET /api/profile
    const ctxMember = createExecutionContext();
    const memberRes = await worker.fetch(
      new Request("https://collegedebt.app/api/profile", {
        headers: { "Cf-Access-Jwt-Assertion": friendJwt },
      }),
      makeTestEnv(),
      ctxMember,
    );
    await waitOnExecutionContext(ctxMember);
    expect(((await memberRes.json()) as { profile: { bedrockGamertag: string } }).profile.bedrockGamertag).toBe(
      "ZeroafBox",
    );

    // 5. Block row via PATCH -> excludes from whitelist.json & blocks self-edits
    const ctxBlock = createExecutionContext();
    const blockRes = await worker.fetch(
      new Request(`https://collegedebt.app/api/profile/admin/accounts/${encodeURIComponent(rowId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Cf-Access-Jwt-Assertion": adminJwt },
        body: JSON.stringify({ isBlocked: true }),
      }),
      makeTestEnv(),
      ctxBlock,
    );
    await waitOnExecutionContext(ctxBlock);
    expect(blockRes.status).toBe(200);

    const ctxBlockedEdit = createExecutionContext();
    const blockedEditRes = await worker.fetch(
      new Request("https://collegedebt.app/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "Cf-Access-Jwt-Assertion": friendJwt },
        body: JSON.stringify({ javaUsername: null }),
      }),
      makeTestEnv(),
      ctxBlockedEdit,
    );
    await waitOnExecutionContext(ctxBlockedEdit);
    expect(blockedEditRes.status).toBe(403);

    const ctxFeed = createExecutionContext();
    const feedRes = await worker.fetch(
      new Request("https://collegedebt.app/api/whitelist.json", {
        headers: { Authorization: `Bearer ${SYNC_TOKEN}` },
      }),
      makeTestEnv(),
      ctxFeed,
    );
    await waitOnExecutionContext(ctxFeed);
    expect(await feedRes.json()).toEqual([]);

    // 6. Delete row via DELETE
    const ctxDel = createExecutionContext();
    const delRes = await worker.fetch(
      new Request(`https://collegedebt.app/api/profile/admin/accounts/${encodeURIComponent(rowId)}`, {
        method: "DELETE",
        headers: { "Cf-Access-Jwt-Assertion": adminJwt },
      }),
      makeTestEnv(),
      ctxDel,
    );
    await waitOnExecutionContext(ctxDel);
    expect(delRes.status).toBe(200);

    // 7. Auto-claim an unclaimed (email IS NULL) pre-seeded row during self-registration
    const ctxSeed = createExecutionContext();
    await worker.fetch(
      new Request("https://collegedebt.app/api/profile/admin/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Cf-Access-Jwt-Assertion": adminJwt },
        body: JSON.stringify({ javaUsername: "AlphaPlayer" }),
      }),
      makeTestEnv(),
      ctxSeed,
    );
    await waitOnExecutionContext(ctxSeed);

    const ctxClaim = createExecutionContext();
    const claimRes = await worker.fetch(
      new Request("https://collegedebt.app/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "Cf-Access-Jwt-Assertion": otherJwt },
        body: JSON.stringify({ javaUsername: "AlphaPlayer" }),
      }),
      makeTestEnv(),
      ctxClaim,
    );
    await waitOnExecutionContext(ctxClaim);
    expect(claimRes.status).toBe(200);

    const ctxList = createExecutionContext();
    const listRes = await worker.fetch(
      new Request("https://collegedebt.app/api/profile/admin", {
        headers: { "Cf-Access-Jwt-Assertion": adminJwt },
      }),
      makeTestEnv(),
      ctxList,
    );
    await waitOnExecutionContext(ctxList);
    const listBody = (await listRes.json()) as { accounts: Array<{ email: string | null; javaName: string }> };
    expect(listBody.accounts).toEqual([expect.objectContaining({ email: "other@collegedebt.app", javaName: "AlphaPlayer" })]);
  });
});
