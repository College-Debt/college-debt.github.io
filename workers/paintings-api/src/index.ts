import { authenticateRequest, authenticateSession } from "./auth";
import {
  PublishDiscMetadataInput,
  PublishHornMetadataInput,
  deleteGoatHorn,
  deleteMusicDisc,
  dispatchAudioAndResourceWorkflows,
  getAudioPackDownloadUrl,
  getAudioPackStatus,
  listGoatHorns,
  listMusicDiscs,
  publishGoatHorn,
  publishMusicDisc,
  updateGoatHorn,
  updateMusicDisc,
} from "./audio-github";
import {
  deletePainting,
  dispatchReleaseWorkflow,
  listPaintings,
  publishPaintings,
  updatePainting,
} from "./github";
import { fetchUserAvatar } from "./graph";
import {
  createAdminAccount,
  deleteAdminAccount,
  getDashboardSummary,
  getMemberProfile,
  listAdminAccounts,
  serveWhitelistJson,
  updateAdminAccount,
  upsertMemberProfile,
} from "./registration";
import { handleStatusRequest } from "./status";
import { HttpError, PublishItemInput } from "./types";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function sanitizeNextPath(raw: string | null): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "/";
  }
  if (/[\x00-\x1f\x7f]/.test(trimmed)) {
    return "/";
  }
  try {
    const resolved = new URL(trimmed, "https://collegedebt.app");
    if (resolved.origin !== "https://collegedebt.app") return "/";
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return "/";
  }
}

async function readJsonBody<T>(request: Request): Promise<T> {
  const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
  if (!contentType.includes("application/json")) {
    throw new HttpError(415, "Expected application/json request body.");
  }
  try {
    return (await request.json()) as T;
  } catch {
    throw new HttpError(400, "Malformed JSON request body.");
  }
}

async function readAudioMultipartForm<T extends object>(
  request: Request,
): Promise<{ audioBytes: Uint8Array; metadata: T }> {
  const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
  if (!contentType.includes("multipart/form-data")) {
    throw new HttpError(415, "Expected multipart/form-data request body.");
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new HttpError(400, "Malformed multipart/form-data payload.");
  }

  const audioField = form.get("audio");
  if (!audioField || typeof audioField === "string") {
    throw new HttpError(400, "Missing audio file.");
  }
  const audioBlob = audioField as Blob;
  const audioBytes = new Uint8Array(await audioBlob.arrayBuffer());

  let metadata: Record<string, unknown> = {};
  const metaField = form.get("metadata");
  if (typeof metaField === "string" && metaField.trim()) {
    try {
      const parsed = JSON.parse(metaField);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        metadata = parsed as Record<string, unknown>;
      }
    } catch {
      throw new HttpError(400, "Malformed metadata JSON.");
    }
  } else {
    for (const [key, val] of form.entries()) {
      if (key !== "audio" && typeof val === "string") {
        metadata[key] = val;
      }
    }
  }

  return { audioBytes, metadata: metadata as T };
}

function triggerReleaseInBackground(env: Env, ctx: ExecutionContext, action: string): void {
  ctx.waitUntil(
    dispatchReleaseWorkflow(env).catch((err) => {
      console.error(
        JSON.stringify({
          message: "release workflow dispatch failed",
          action,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    }),
  );
}

function triggerAudioReleasesInBackground(
  env: Env,
  ctx: ExecutionContext,
  action: string,
  targets: { resourcePack?: boolean; audioPack?: boolean },
): void {
  ctx.waitUntil(
    dispatchAudioAndResourceWorkflows(env, targets).catch((err) => {
      console.error(
        JSON.stringify({
          message: "audio/resource workflow dispatch failed",
          action,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    }),
  );
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";

    try {
      console.log(
        JSON.stringify({
          message: "paintings api request",
          method: request.method,
          path: pathname,
        }),
      );

      if ((pathname === "/api/session" || pathname === "/api/paintings/session") && request.method === "GET") {
        const viewer = await authenticateRequest(request, env);
        return jsonResponse({ authenticated: true, viewer }, 200);
      }

      if (pathname === "/api/session/avatar" && request.method === "GET") {
        const viewer = await authenticateRequest(request, env);
        try {
          const avatar = await fetchUserAvatar(viewer.email, env);
          if (avatar.status === 200 && avatar.body) {
            return new Response(avatar.body, {
              status: 200,
              headers: {
                "Content-Type": avatar.contentType || "image/jpeg",
                "Cache-Control": "private, max-age=86400, stale-while-revalidate=86400",
                Vary: "Cookie",
                "X-Content-Type-Options": "nosniff",
              },
            });
          }
          return new Response(null, {
            status: 404,
            headers: {
              "Cache-Control": avatar.configured ? "private, max-age=3600" : "no-store",
              Vary: "Cookie",
            },
          });
        } catch (err) {
          console.error(
            JSON.stringify({
              message: "graph avatar lookup failed",
              error: err instanceof Error ? err.message : String(err),
            }),
          );
          return new Response(null, {
            status: 404,
            headers: {
              "Cache-Control": "no-store",
              Vary: "Cookie",
            },
          });
        }
      }

      if ((pathname === "/api/login" || pathname === "/api/paintings/login") && request.method === "GET") {
        await authenticateRequest(request, env);
        const safeNext = sanitizeNextPath(url.searchParams.get("next"));
        const target = new URL(safeNext, url.origin).toString();
        return new Response(null, {
          status: 302,
          headers: {
            Location: target,
            "Cache-Control": "no-store",
          },
        });
      }

      if (pathname === "/api/account/dashboard" && request.method === "GET") {
        const viewer = await authenticateRequest(request, env);
        const data = await getDashboardSummary(env, viewer);
        return jsonResponse(data, 200);
      }

      if (pathname === "/api/whitelist.json" && request.method === "GET") {
        return await serveWhitelistJson(request, env);
      }

      if (pathname === "/api/status" && request.method === "GET") {
        return await handleStatusRequest(env, ctx);
      }

      if (pathname === "/api/profile" && request.method === "GET") {
        const viewer = await authenticateRequest(request, env);
        const data = await getMemberProfile(env, viewer);
        return jsonResponse(data, 200);
      }

      if (pathname === "/api/profile" && request.method === "PUT") {
        const { viewer, sub } = await authenticateSession(request, env);
        const body = await readJsonBody<{ javaUsername?: unknown; bedrockGamertag?: unknown }>(request);
        const data = await upsertMemberProfile(env, viewer, sub, body);
        return jsonResponse(data, 200);
      }

      if (pathname === "/api/profile/admin" && request.method === "GET") {
        const viewer = await authenticateRequest(request, env);
        const data = await listAdminAccounts(env, viewer);
        return jsonResponse(data, 200);
      }

      if (pathname === "/api/profile/admin/accounts" && request.method === "POST") {
        const viewer = await authenticateRequest(request, env);
        const body = await readJsonBody<{
          email?: unknown;
          javaUsername?: unknown;
          bedrockGamertag?: unknown;
          note?: unknown;
        }>(request);
        const data = await createAdminAccount(env, viewer, body);
        return jsonResponse(data, 201);
      }

      const adminAccountMatch = pathname.match(/^\/api\/profile\/admin\/accounts\/([^/]+)$/);
      if (adminAccountMatch) {
        let id: string;
        try {
          id = decodeURIComponent(adminAccountMatch[1]);
        } catch {
          throw new HttpError(400, "Malformed account ID.");
        }

        if (request.method === "PATCH") {
          const viewer = await authenticateRequest(request, env);
          const body = await readJsonBody<{
            email?: unknown;
            javaUsername?: unknown;
            bedrockGamertag?: unknown;
            note?: unknown;
            isBlocked?: unknown;
          }>(request);
          const data = await updateAdminAccount(env, viewer, id, body);
          return jsonResponse(data, 200);
        }

        if (request.method === "DELETE") {
          const viewer = await authenticateRequest(request, env);
          const data = await deleteAdminAccount(env, viewer, id);
          return jsonResponse(data, 200);
        }
      }

      if (pathname === "/api/paintings" && request.method === "GET") {
        const viewer = await authenticateRequest(request, env);
        const refresh = url.searchParams.get("refresh") === "1";
        const data = await listPaintings(env, viewer, { refresh });
        return jsonResponse(data, 200);
      }

      if (pathname === "/api/paintings" && request.method === "POST") {
        const viewer = await authenticateRequest(request, env);
        const body = await readJsonBody<{ items?: PublishItemInput[] }>(request);
        const result = await publishPaintings(env, body.items || [], viewer);
        triggerReleaseInBackground(env, ctx, "publish");
        return jsonResponse(
          {
            paintings: result.paintings,
            workflowUrl: `https://github.com/${env.GITHUB_OWNER || "College-Debt"}/${env.GITHUB_REPO || "resource-pack"}/actions/workflows/${env.RELEASE_WORKFLOW_FILE || "release.yml"}`,
          },
          201,
        );
      }

      const itemMatch = pathname.match(/^\/api\/paintings\/([^/]+)$/);
      if (itemMatch) {
        let slug: string;
        try {
          slug = decodeURIComponent(itemMatch[1]);
        } catch {
          throw new HttpError(400, "Malformed painting slug.");
        }

        if (request.method === "PATCH") {
          const viewer = await authenticateRequest(request, env);
          const body = await readJsonBody<{ title?: unknown; author?: unknown }>(request);
          const result = await updatePainting(env, slug, body.title, body.author, viewer);
          triggerReleaseInBackground(env, ctx, "patch");
          return jsonResponse(result, 200);
        }

        if (request.method === "DELETE") {
          const viewer = await authenticateRequest(request, env);
          const result = await deletePainting(env, slug, viewer);
          triggerReleaseInBackground(env, ctx, "delete");
          return jsonResponse(result, 200);
        }
      }

      if (pathname === "/api/audio-pack/status" && request.method === "GET") {
        await authenticateRequest(request, env);
        const refresh = url.searchParams.get("refresh") === "1";
        const status = await getAudioPackStatus(env, { refresh });
        return jsonResponse(status, 200);
      }

      if (pathname === "/api/audio-pack/download" && request.method === "GET") {
        await authenticateRequest(request, env);
        const targetUrl = await getAudioPackDownloadUrl(env);
        return new Response(null, {
          status: 302,
          headers: {
            Location: targetUrl,
            "Cache-Control": "no-store",
          },
        });
      }

      if (pathname === "/api/music-discs" && request.method === "GET") {
        const viewer = await authenticateRequest(request, env);
        const refresh = url.searchParams.get("refresh") === "1";
        const data = await listMusicDiscs(env, viewer, { refresh });
        return jsonResponse(data, 200);
      }

      if (pathname === "/api/music-discs" && request.method === "POST") {
        const viewer = await authenticateRequest(request, env);
        const { audioBytes, metadata } = await readAudioMultipartForm<PublishDiscMetadataInput>(request);
        const result = await publishMusicDisc(env, audioBytes, metadata, viewer);
        triggerAudioReleasesInBackground(env, ctx, "music-disc-publish", {
          resourcePack: true,
          audioPack: true,
        });
        return jsonResponse(result, 201);
      }

      const discMatch = pathname.match(/^\/api\/music-discs\/([^/]+)$/);
      if (discMatch) {
        let slug: string;
        try {
          slug = decodeURIComponent(discMatch[1]);
        } catch {
          throw new HttpError(400, "Malformed music disc slug.");
        }

        if (request.method === "PATCH") {
          const viewer = await authenticateRequest(request, env);
          const body = await readJsonBody<PublishDiscMetadataInput>(request);
          const result = await updateMusicDisc(env, slug, body, viewer);
          triggerAudioReleasesInBackground(env, ctx, "music-disc-patch", { resourcePack: true });
          return jsonResponse(result, 200);
        }

        if (request.method === "DELETE") {
          const viewer = await authenticateRequest(request, env);
          const result = await deleteMusicDisc(env, slug, viewer);
          triggerAudioReleasesInBackground(env, ctx, "music-disc-delete", {
            resourcePack: true,
            audioPack: true,
          });
          return jsonResponse(result, 200);
        }
      }

      if (pathname === "/api/goat-horns" && request.method === "GET") {
        const viewer = await authenticateRequest(request, env);
        const refresh = url.searchParams.get("refresh") === "1";
        const data = await listGoatHorns(env, viewer, { refresh });
        return jsonResponse(data, 200);
      }

      if (pathname === "/api/goat-horns" && request.method === "POST") {
        const viewer = await authenticateRequest(request, env);
        const { audioBytes, metadata } = await readAudioMultipartForm<PublishHornMetadataInput>(request);
        const result = await publishGoatHorn(env, audioBytes, metadata, viewer);
        triggerAudioReleasesInBackground(env, ctx, "goat-horn-publish", {
          resourcePack: true,
          audioPack: true,
        });
        return jsonResponse(result, 201);
      }

      const hornMatch = pathname.match(/^\/api\/goat-horns\/([^/]+)$/);
      if (hornMatch) {
        let slug: string;
        try {
          slug = decodeURIComponent(hornMatch[1]);
        } catch {
          throw new HttpError(400, "Malformed goat horn slug.");
        }

        if (request.method === "PATCH") {
          const viewer = await authenticateRequest(request, env);
          const body = await readJsonBody<PublishHornMetadataInput>(request);
          const result = await updateGoatHorn(env, slug, body, viewer);
          triggerAudioReleasesInBackground(env, ctx, "goat-horn-patch", { resourcePack: true });
          return jsonResponse(result, 200);
        }

        if (request.method === "DELETE") {
          const viewer = await authenticateRequest(request, env);
          const result = await deleteGoatHorn(env, slug, viewer);
          triggerAudioReleasesInBackground(env, ctx, "goat-horn-delete", {
            resourcePack: true,
            audioPack: true,
          });
          return jsonResponse(result, 200);
        }
      }

      return jsonResponse({ error: "Not found" }, 404);
    } catch (err) {
      if (err instanceof HttpError) {
        return jsonResponse({ error: err.message }, err.status);
      }
      const message = err instanceof Error ? err.message : "Unknown error";
      console.error(
        JSON.stringify({
          message: "unhandled worker error",
          method: request.method,
          path: pathname,
          error: message,
        }),
      );
      return jsonResponse({ error: "Internal server error" }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
