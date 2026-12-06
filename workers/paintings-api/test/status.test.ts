import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { normalizeKumaStatusPayload, normalizeKumaTime } from "../src/status";

function makeTestEnv(overrides: Partial<Record<keyof Env, string>> = {}): Env {
  return {
    ...env,
    KUMA_BASE_URL: "https://status.collegedebt.app",
    KUMA_STATUS_SLUG: "collegedebt",
    ...overrides,
  } as Env;
}

function makeSampleKumaConfig() {
  return {
    config: {
      slug: "collegedebt",
      title: "College Debt Service Status",
      description: "Service monitoring for online servers of College Debt.",
      customCSS: "body { color: red; }",
    },
    incidents: [
      {
        id: 10,
        title: "Scheduled Maintenance",
        content: "Daily reboot window",
        style: "warning",
        createdDate: "2026-12-06 11:00:00.000",
      },
    ],
    publicGroupList: [
      {
        id: 2,
        name: "Infrastructure",
        weight: 2,
        monitorList: [
          {
            id: 5,
            name: "Minecraft Server Router",
            sendUrl: 0,
            type: "port",
            tags: [{ id: 11, name: "Host", value: "minecraft-router", color: "#495057" }],
          },
        ],
      },
      {
        id: 1,
        name: "Minecraft Servers",
        weight: 1,
        monitorList: [
          {
            id: 2,
            name: "College Debt SMP",
            sendUrl: 0,
            type: "gamedig",
            tags: [
              { id: 7, name: "Players", value: "3 / 20", color: "#555555" },
              { id: 1, name: "Version", value: "Fabric 26.3", color: "#0a4651" },
            ],
          },
        ],
      },
    ],
    maintenanceList: [
      {
        id: 1,
        title: "Daily Reboot",
        description: "11:00 UTC reboot",
        strategy: "cron",
        active: true,
        status: "under-maintenance",
      },
    ],
  };
}

function makeSampleKumaHeartbeat() {
  const ticks = Array.from({ length: 65 }, (_, idx) => ({
    status: idx === 64 ? 3 : 1,
    time: `2026-12-06 10:${String(idx % 60).padStart(2, "0")}:00.000`,
    msg: "",
    ping: 10 + (idx % 5),
  }));
  return {
    heartbeatList: {
      "2": ticks,
      "5": [{ status: 1, time: "2026-12-06 11:05:00.000", msg: "OK", ping: 4 }],
    },
    uptimeList: {
      "2_24": 0.9985,
      "5_24": 1,
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("status normalization and /api/status proxy", () => {
  it("normalizes Kuma UTC strings, strips customCSS, sorts groups, and caps heartbeats to 50", () => {
    expect(normalizeKumaTime("2026-12-06 09:19:42.806")).toBe("2026-12-06T09:19:42.806Z");

    const normalized = normalizeKumaStatusPayload(
      makeSampleKumaConfig(),
      makeSampleKumaHeartbeat(),
      "https://status.collegedebt.app/status/collegedebt",
      "collegedebt",
    );

    expect(normalized.telemetryReachable).toBe(true);
    expect(normalized.stale).toBe(false);
    expect((normalized.config as Record<string, unknown>).customCSS).toBeUndefined();
    expect(normalized.groups.map((g) => g.name)).toEqual(["Minecraft Servers", "Infrastructure"]);
    expect(normalized.groups[0].monitors[0]).toMatchObject({
      id: 2,
      name: "College Debt SMP",
      type: "gamedig",
      status: 3,
      uptime24h: 0.9985,
      tags: [
        { name: "Players", value: "3 / 20" },
        { name: "Version", value: "Fabric 26.3" },
      ],
    });
    expect(normalized.groups[0].monitors[0].heartbeats).toHaveLength(50);
    expect(normalized.incidents).toHaveLength(1);
    expect(normalized.incidents[0].createdDate).toBe("2026-12-06T11:00:00.000Z");
    expect(normalized.maintenanceList).toHaveLength(1);
  });

  it("fetches, caches, and serves stale fallback when Kuma goes unreachable", async () => {
    const slug = `collegedebt-test-${Date.now()}`;
    const testEnv = makeTestEnv({ KUMA_STATUS_SLUG: slug });
    const cfg = makeSampleKumaConfig();
    cfg.config.slug = slug;
    const hb = makeSampleKumaHeartbeat();

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/api/status-page/heartbeat/")) {
        return new Response(JSON.stringify(hb), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/status-page/")) {
        return new Response(JSON.stringify(cfg), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("Not Found", { status: 404 });
    });

    // 1. Cold request fetches upstream and caches fresh + stale copies
    const ctx1 = createExecutionContext();
    const res1 = await worker.fetch(new Request("https://collegedebt.app/api/status"), testEnv, ctx1);
    await waitOnExecutionContext(ctx1);
    expect(res1.status).toBe(200);
    expect(res1.headers.get("Cache-Control")).toContain("s-maxage=30");
    const json1 = (await res1.json()) as { telemetryReachable: boolean; stale: boolean; groups: unknown[] };
    expect(json1.telemetryReachable).toBe(true);
    expect(json1.stale).toBe(false);
    expect(json1.groups).toHaveLength(2);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // 2. Second request hits fresh edge cache without upstream fetch
    const ctx2 = createExecutionContext();
    const res2 = await worker.fetch(new Request("https://collegedebt.app/api/status"), testEnv, ctx2);
    await waitOnExecutionContext(ctx2);
    expect(res2.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // 3. Cold outage on an uncached slug returns clean 503 JSON
    fetchSpy.mockRejectedValue(new Error("connect ECONNREFUSED"));
    const ctx3 = createExecutionContext();
    const coldFailEnv = makeTestEnv({ KUMA_STATUS_SLUG: `${slug}-cold-fail` });
    const res3 = await worker.fetch(new Request("https://collegedebt.app/api/status"), coldFailEnv, ctx3);
    await waitOnExecutionContext(ctx3);
    expect(res3.status).toBe(503);
    expect(res3.headers.get("Cache-Control")).toBe("no-store");
    const json3 = (await res3.json()) as { telemetryReachable: boolean; stale: boolean; error: string };
    expect(json3.telemetryReachable).toBe(false);
    expect(json3.stale).toBe(true);
    expect(json3.error).toMatch(/unreachable/i);

    // 4. Warm stale fallback when fresh cache misses and upstream fails
    const cacheStorage = caches as unknown as { default?: Cache };
    const staleKey = new Request(
      `https://collegedebt.app/__cd_status_cache/v1/${encodeURIComponent(slug)}/fresh`,
      { method: "GET" },
    );
    await cacheStorage.default?.delete(staleKey);
    const ctx4 = createExecutionContext();
    const res4 = await worker.fetch(new Request("https://collegedebt.app/api/status"), testEnv, ctx4);
    await waitOnExecutionContext(ctx4);
    expect(res4.status).toBe(200);
    expect(res4.headers.get("Cache-Control")).toBe("no-store");
    const json4 = (await res4.json()) as { telemetryReachable: boolean; stale: boolean; groups: unknown[] };
    expect(json4.telemetryReachable).toBe(false);
    expect(json4.stale).toBe(true);
    expect(json4.groups).toHaveLength(2);
  });
});
