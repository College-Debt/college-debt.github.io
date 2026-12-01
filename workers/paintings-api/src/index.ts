import { authenticateRequest, authenticateSession } from "./auth";
import {
  deletePainting,
  dispatchReleaseWorkflow,
  listPaintings,
  publishPaintings,
  updatePainting,
} from "./github";
import { fetchUserAvatar } from "./graph";
import {
  addAdminOverride,
  deleteAdminOverride,
  deleteAdminUserProfile,
  getMemberProfile,
  listAdminProfiles,
  serveWhitelistJson,
  setAdminUserBlock,
  upsertMemberProfile,
} from "./registration";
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

      if (pathname === "/api/whitelist.json" && request.method === "GET") {
        return await serveWhitelistJson(request, env);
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
        const data = await listAdminProfiles(env, viewer);
        return jsonResponse(data, 200);
      }

      const adminUserMatch = pathname.match(/^\/api\/profile\/admin\/users\/([^/]+)$/);
      if (adminUserMatch) {
        let userKey: string;
        try {
          userKey = decodeURIComponent(adminUserMatch[1]);
        } catch {
          throw new HttpError(400, "Malformed user key.");
        }

        if (request.method === "PATCH") {
          const viewer = await authenticateRequest(request, env);
          const body = await readJsonBody<{ isBlocked?: unknown }>(request);
          const data = await setAdminUserBlock(env, viewer, userKey, body.isBlocked);
          return jsonResponse(data, 200);
        }

        if (request.method === "DELETE") {
          const viewer = await authenticateRequest(request, env);
          const data = await deleteAdminUserProfile(env, viewer, userKey);
          return jsonResponse(data, 200);
        }
      }

      if (pathname === "/api/profile/admin/overrides" && request.method === "POST") {
        const viewer = await authenticateRequest(request, env);
        const body = await readJsonBody<{
          email?: unknown;
          javaUsername?: unknown;
          bedrockGamertag?: unknown;
          uuid?: unknown;
          name?: unknown;
          note?: unknown;
        }>(request);
        const data = await addAdminOverride(env, viewer, body);
        return jsonResponse(data, 201);
      }

      const adminOverrideMatch = pathname.match(/^\/api\/profile\/admin\/overrides\/([^/]+)$/);
      if (adminOverrideMatch && request.method === "DELETE") {
        let uuid: string;
        try {
          uuid = decodeURIComponent(adminOverrideMatch[1]);
        } catch {
          throw new HttpError(400, "Malformed UUID.");
        }
        const viewer = await authenticateRequest(request, env);
        const data = await deleteAdminOverride(env, viewer, uuid);
        return jsonResponse(data, 200);
      }

      if (pathname === "/api/paintings" && request.method === "GET") {
        const viewer = await authenticateRequest(request, env);
        const data = await listPaintings(env, viewer);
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
