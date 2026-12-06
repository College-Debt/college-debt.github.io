import {
  StatusCode,
  StatusGroup,
  StatusHeartbeat,
  StatusIncident,
  StatusMaintenance,
  StatusMonitor,
  StatusPageResponse,
  StatusTag,
} from "./types";

const DEFAULT_KUMA_BASE_URL = "https://status.collegedebt.app";
const DEFAULT_KUMA_STATUS_SLUG = "collegedebt";
const STATUS_FRESH_TTL_SECONDS = 30;
const STATUS_STALE_TTL_SECONDS = 86400;
const KUMA_FETCH_TIMEOUT_MS = 4000;
const MAX_HEARTBEATS = 50;

interface KumaTagRaw {
  name?: unknown;
  value?: unknown;
}

interface KumaMonitorRaw {
  id?: unknown;
  name?: unknown;
  type?: unknown;
  tags?: unknown;
}

interface KumaGroupRaw {
  id?: unknown;
  name?: unknown;
  weight?: unknown;
  monitorList?: unknown;
}

interface KumaIncidentRaw {
  id?: unknown;
  title?: unknown;
  content?: unknown;
  style?: unknown;
  createdDate?: unknown;
}

interface KumaMaintenanceRaw {
  id?: unknown;
  title?: unknown;
  description?: unknown;
  strategy?: unknown;
  active?: unknown;
  status?: unknown;
}

interface KumaStatusConfigRaw {
  config?: {
    slug?: unknown;
    title?: unknown;
    description?: unknown;
  };
  incident?: KumaIncidentRaw | null;
  incidents?: unknown;
  publicGroupList?: unknown;
  maintenanceList?: unknown;
}

interface KumaHeartbeatItemRaw {
  status?: unknown;
  time?: unknown;
  msg?: unknown;
  ping?: unknown;
}

interface KumaHeartbeatResponseRaw {
  heartbeatList?: Record<string, unknown>;
  uptimeList?: Record<string, unknown>;
}

/** Normalize Uptime Kuma's UTC datetime string ("YYYY-MM-DD HH:mm:ss.SSS") to ISO 8601 UTC. */
export function normalizeKumaTime(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(trimmed)) {
    return trimmed.replace(" ", "T") + "Z";
  }
  return trimmed;
}

function normalizeStatusCode(raw: unknown): StatusCode {
  if (raw === 0 || raw === 1 || raw === 2 || raw === 3) {
    return raw;
  }
  return 2;
}

function normalizePing(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw);
  }
  return null;
}

function normalizeIncident(raw: KumaIncidentRaw): StatusIncident | null {
  if (!raw || typeof raw !== "object") return null;
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  const content = typeof raw.content === "string" ? raw.content.trim() : "";
  if (!title && !content) return null;
  return {
    id: typeof raw.id === "number" ? raw.id : 0,
    title,
    content,
    style: typeof raw.style === "string" && raw.style.trim() ? raw.style.trim() : "warning",
    createdDate: normalizeKumaTime(raw.createdDate),
  };
}

function normalizeTags(raw: unknown): StatusTag[] {
  if (!Array.isArray(raw)) return [];
  const tags: StatusTag[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const t = item as KumaTagRaw;
    const name = typeof t.name === "string" ? t.name.trim() : "";
    const value = typeof t.value === "string" ? t.value.trim() : "";
    if (!name && !value) continue;
    tags.push({ name, value });
  }
  return tags;
}

function normalizeHeartbeats(raw: unknown): StatusHeartbeat[] {
  if (!Array.isArray(raw)) return [];
  const slice = raw.slice(-MAX_HEARTBEATS);
  const out: StatusHeartbeat[] = [];
  for (const item of slice) {
    if (!item || typeof item !== "object") continue;
    const hb = item as KumaHeartbeatItemRaw;
    out.push({
      status: normalizeStatusCode(hb.status),
      time: normalizeKumaTime(hb.time),
      msg: typeof hb.msg === "string" ? hb.msg.trim() : "",
      ping: normalizePing(hb.ping),
    });
  }
  return out;
}

/** Merge Kuma public status-page config and heartbeat payloads into a compact same-origin DTO. */
export function normalizeKumaStatusPayload(
  configRaw: KumaStatusConfigRaw,
  heartbeatRaw: KumaHeartbeatResponseRaw,
  sourceUrl: string,
  slug: string,
): StatusPageResponse {
  const incidents: StatusIncident[] = [];
  if (Array.isArray(configRaw.incidents)) {
    for (const item of configRaw.incidents) {
      const normalized = normalizeIncident(item as KumaIncidentRaw);
      if (normalized) incidents.push(normalized);
    }
  } else if (configRaw.incident) {
    const normalized = normalizeIncident(configRaw.incident);
    if (normalized) incidents.push(normalized);
  }

  const maintenanceList: StatusMaintenance[] = [];
  if (Array.isArray(configRaw.maintenanceList)) {
    for (const item of configRaw.maintenanceList) {
      if (!item || typeof item !== "object") continue;
      const m = item as KumaMaintenanceRaw;
      maintenanceList.push({
        id: typeof m.id === "number" ? m.id : 0,
        title: typeof m.title === "string" ? m.title.trim() : "Scheduled Maintenance",
        description: typeof m.description === "string" ? m.description.trim() : "",
        strategy: typeof m.strategy === "string" ? m.strategy : "",
        active: Boolean(m.active),
        status: typeof m.status === "string" ? m.status : "",
      });
    }
  }

  const hbMap = heartbeatRaw.heartbeatList && typeof heartbeatRaw.heartbeatList === "object"
    ? heartbeatRaw.heartbeatList
    : {};
  const uptimeMap = heartbeatRaw.uptimeList && typeof heartbeatRaw.uptimeList === "object"
    ? heartbeatRaw.uptimeList
    : {};

  const groups: StatusGroup[] = [];
  if (Array.isArray(configRaw.publicGroupList)) {
    for (const rawGroup of configRaw.publicGroupList) {
      if (!rawGroup || typeof rawGroup !== "object") continue;
      const g = rawGroup as KumaGroupRaw;
      const monitors: StatusMonitor[] = [];
      if (Array.isArray(g.monitorList)) {
        for (const rawMonitor of g.monitorList) {
          if (!rawMonitor || typeof rawMonitor !== "object") continue;
          const m = rawMonitor as KumaMonitorRaw;
          const id = typeof m.id === "number" ? m.id : Number(m.id);
          if (!Number.isFinite(id)) continue;

          const idKey = String(id);
          const heartbeats = normalizeHeartbeats(hbMap[idKey]);
          const latest = heartbeats.length > 0 ? heartbeats[heartbeats.length - 1] : null;
          const rawUptime = uptimeMap[`${idKey}_24`];
          const uptime24h =
            typeof rawUptime === "number" && Number.isFinite(rawUptime)
              ? Math.max(0, Math.min(1, rawUptime))
              : null;

          monitors.push({
            id,
            name: typeof m.name === "string" && m.name.trim() ? m.name.trim() : `Monitor #${id}`,
            type: typeof m.type === "string" ? m.type : "",
            status: latest ? latest.status : 2,
            pingMs: latest ? latest.ping : null,
            uptime24h,
            tags: normalizeTags(m.tags),
            heartbeats,
          });
        }
      }
      groups.push({
        id: typeof g.id === "number" ? g.id : 0,
        name: typeof g.name === "string" && g.name.trim() ? g.name.trim() : "Services",
        weight: typeof g.weight === "number" ? g.weight : 0,
        monitors,
      });
    }
  }

  groups.sort((a, b) => a.weight - b.weight || a.id - b.id);

  const cfg = configRaw.config || {};
  return {
    generatedAt: new Date().toISOString(),
    telemetryReachable: true,
    stale: false,
    sourceUrl,
    config: {
      slug: typeof cfg.slug === "string" && cfg.slug.trim() ? cfg.slug.trim() : slug,
      title: typeof cfg.title === "string" && cfg.title.trim() ? cfg.title.trim() : "Service Status",
      description: typeof cfg.description === "string" ? cfg.description.trim() : "",
    },
    incidents,
    maintenanceList,
    groups,
  };
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "cdsmp-status-proxy/1.0 (+https://collegedebt.app/status/)",
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Upstream Kuma HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function handleStatusRequest(env: Env, ctx: ExecutionContext): Promise<Response> {
  const baseUrl = (env.KUMA_BASE_URL || DEFAULT_KUMA_BASE_URL).trim().replace(/\/+$/, "");
  const slug = (env.KUMA_STATUS_SLUG || DEFAULT_KUMA_STATUS_SLUG).trim().replace(/^\/+|\/+$/g, "");
  const sourceUrl = `${baseUrl}/status/${encodeURIComponent(slug)}`;

  const cache = (caches as unknown as { default?: Cache }).default;
  const freshCacheKey = new Request(
    `https://collegedebt.app/__cd_status_cache/v1/${encodeURIComponent(slug)}/fresh`,
    { method: "GET" },
  );
  const staleCacheKey = new Request(
    `https://collegedebt.app/__cd_status_cache/v1/${encodeURIComponent(slug)}/stale`,
    { method: "GET" },
  );

  if (cache) {
    try {
      const hit = await cache.match(freshCacheKey);
      if (hit) {
        return new Response(hit.body, {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "public, max-age=15, s-maxage=30, stale-while-revalidate=60",
          },
        });
      }
    } catch {
      // Non-fatal cache lookup error; proceed to upstream fetch
    }
  }

  const encodedSlug = encodeURIComponent(slug);
  const configEndpoint = `${baseUrl}/api/status-page/${encodedSlug}`;
  const heartbeatEndpoint = `${baseUrl}/api/status-page/heartbeat/${encodedSlug}`;

  try {
    const [configRaw, heartbeatRaw] = await Promise.all([
      fetchJsonWithTimeout<KumaStatusConfigRaw>(configEndpoint, KUMA_FETCH_TIMEOUT_MS),
      fetchJsonWithTimeout<KumaHeartbeatResponseRaw>(heartbeatEndpoint, KUMA_FETCH_TIMEOUT_MS),
    ]);

    const normalized = normalizeKumaStatusPayload(configRaw, heartbeatRaw, sourceUrl, slug);
    const serialized = JSON.stringify(normalized);

    if (cache) {
      ctx.waitUntil(
        Promise.all([
          cache.put(
            freshCacheKey,
            new Response(serialized, {
              status: 200,
              headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": `public, max-age=${STATUS_FRESH_TTL_SECONDS}`,
              },
            }),
          ),
          cache.put(
            staleCacheKey,
            new Response(serialized, {
              status: 200,
              headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": `public, max-age=${STATUS_STALE_TTL_SECONDS}`,
              },
            }),
          ),
        ]).catch(() => {}),
      );
    }

    return new Response(serialized, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=15, s-maxage=30, stale-while-revalidate=60",
      },
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "status telemetry fetch failed",
        error: err instanceof Error ? err.message : String(err),
      }),
    );

    if (cache) {
      try {
        const staleHit = await cache.match(staleCacheKey);
        if (staleHit) {
          const parsed = (await staleHit.json()) as StatusPageResponse;
          const degraded: StatusPageResponse = {
            ...parsed,
            telemetryReachable: false,
            stale: true,
          };
          return new Response(JSON.stringify(degraded), {
            status: 200,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
            },
          });
        }
      } catch {
        // Ignore stale cache read failure
      }
    }

    return new Response(
      JSON.stringify({
        error: "Status telemetry is currently unreachable.",
        telemetryReachable: false,
        stale: true,
        sourceUrl,
      }),
      {
        status: 503,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  }
}
