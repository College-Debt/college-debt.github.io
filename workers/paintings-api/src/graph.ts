interface CachedGraphToken {
  accessToken: string;
  cacheKey: string;
  expiresAtMs: number;
}

export interface UserAvatarResult {
  configured: boolean;
  status: 200 | 404;
  body?: ArrayBuffer;
  contentType?: string;
}

let cachedGraphToken: CachedGraphToken | null = null;

export function resetGraphTokenCacheForTests(): void {
  cachedGraphToken = null;
}

function readGraphCredentials(env: Env): {
  tenantId: string;
  clientId: string;
  clientSecret: string;
} | null {
  const tenantId = (env.AZURE_TENANT_ID || "").trim();
  const clientId = (env.AZURE_CLIENT_ID || "").trim();
  const clientSecret = (env.AZURE_CLIENT_SECRET || "").trim();
  if (!tenantId || !clientId || !clientSecret) {
    return null;
  }
  return { tenantId, clientId, clientSecret };
}

export async function getGraphAccessToken(
  env: Env,
  forceRefresh = false,
): Promise<string | null> {
  const creds = readGraphCredentials(env);
  if (!creds) {
    return null;
  }

  const cacheKey = `${creds.tenantId}:${creds.clientId}`;
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedGraphToken &&
    cachedGraphToken.cacheKey === cacheKey &&
    cachedGraphToken.expiresAtMs > now + 60_000
  ) {
    return cachedGraphToken.accessToken;
  }

  const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(creds.tenantId)}/oauth2/v2.0/token`;
  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Entra token error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as { access_token?: unknown; expires_in?: unknown };
  if (typeof data.access_token !== "string" || !data.access_token) {
    throw new Error("Entra token response did not contain access_token.");
  }

  const expiresInSec =
    typeof data.expires_in === "number" && Number.isFinite(data.expires_in)
      ? data.expires_in
      : 3599;

  cachedGraphToken = {
    accessToken: data.access_token,
    cacheKey,
    expiresAtMs: now + Math.max(120, expiresInSec) * 1000,
  };

  return cachedGraphToken.accessToken;
}

async function queryGraphPhotoEndpoint(
  version: "v1.0" | "beta",
  email: string,
  accessToken: string,
): Promise<Response> {
  const url = `https://graph.microsoft.com/${version}/users/${encodeURIComponent(email)}/photo/$value`;
  return fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
}

export async function fetchUserAvatar(
  email: string,
  env: Env,
): Promise<UserAvatarResult> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) {
    return { configured: false, status: 404 };
  }

  let token = await getGraphAccessToken(env, false);
  if (!token) {
    return { configured: false, status: 404 };
  }

  let res = await queryGraphPhotoEndpoint("v1.0", normalizedEmail, token);
  if (res.status === 401) {
    token = await getGraphAccessToken(env, true);
    if (!token) {
      return { configured: false, status: 404 };
    }
    res = await queryGraphPhotoEndpoint("v1.0", normalizedEmail, token);
  }

  // Unlicensed Entra-only accounts lack an Exchange Online mailbox, so v1.0 returns 404;
  // fall back to /beta which reads Entra-stored profile photos directly.
  if (res.status === 404) {
    res = await queryGraphPhotoEndpoint("beta", normalizedEmail, token);
  }

  if (res.status === 404) {
    return { configured: true, status: 404 };
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Microsoft Graph photo error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const rawType = (res.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  const contentType = rawType.startsWith("image/") ? rawType : "image/jpeg";
  const body = await res.arrayBuffer();
  if (body.byteLength === 0) {
    return { configured: true, status: 404 };
  }

  return {
    configured: true,
    status: 200,
    body,
    contentType,
  };
}
