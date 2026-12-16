<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import CdBanner from '@/components/CdBanner.vue';
import StatusMonitorCard, {
  formatTimestamp,
  type StatusMonitor,
} from '@/components/status/StatusMonitorCard.vue';
import { useOnlineStatus } from '@/composables/useOnlineStatus';

interface StatusGroup {
  id?: string | number;
  name?: string;
  monitors?: StatusMonitor[];
}

interface StatusIncident {
  title?: string;
  content?: string;
  style?: string;
}

interface StatusMaintenance {
  title?: string;
  description?: string;
  active?: boolean;
  status?: string;
}

interface StatusPayload {
  generatedAt?: string;
  stale?: boolean;
  telemetryReachable?: boolean;
  groups?: StatusGroup[];
  incidents?: StatusIncident[];
  maintenanceList?: StatusMaintenance[];
}

const STATUS_API_URL = '/api/status';
const POLL_INTERVAL_MS = 60000;

const props = withDefaults(
  defineProps<{
    title?: string;
    description?: string;
  }>(),
  {
    title: 'Status',
    description: 'Service monitoring for College Debt online servers.',
  },
);

const { isOffline } = useOnlineStatus();

const payload = ref<StatusPayload | null>(null);
const lastAttemptMs = ref(0);
const isFetching = ref(false);
const nowMs = ref(Date.now());
const announcement = ref('');

let tickTimer: number | null = null;

function formatRelativeTime(iso?: string): string {
  if (!iso) return 'Telemetry unavailable';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Updated recently';
  const diffSec = Math.max(0, Math.floor((nowMs.value - ms) / 1000));
  if (diffSec < 60) return `Updated ${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  const remSec = diffSec % 60;
  if (mins < 60) return `Updated ${mins}m ${remSec}s ago`;
  const hrs = Math.floor(mins / 60);
  return `Updated ${hrs}h ${mins % 60}m ago`;
}

const updatedLabel = computed(() => {
  if (isOffline.value) {
    return payload.value?.generatedAt
      ? `Offline · ${formatRelativeTime(payload.value.generatedAt)}`
      : 'Offline';
  }
  if (payload.value?.generatedAt) {
    return formatRelativeTime(payload.value.generatedAt);
  }
  return 'Checking telemetry...';
});

const notices = computed(() => {
  const list: Array<{ key: string; kind: 'info' | 'warning' | 'error'; title: string; text: string }> = [];
  const data = payload.value;

  if (isOffline.value) {
    list.push({
      key: 'offline',
      kind: 'warning',
      title: 'You are offline',
      text: 'Reconnect to load live server telemetry.',
    });
  } else if (data && (data.stale || data.telemetryReachable === false)) {
    const note = data.generatedAt
      ? `Live telemetry from the homelab is temporarily unreachable. Showing last cached check (${formatTimestamp(data.generatedAt)}).`
      : 'Live telemetry from the homelab is temporarily unreachable.';
    list.push({
      key: 'unreachable',
      kind: 'warning',
      title: 'Telemetry Unreachable',
      text: note,
    });
  }

  if (data && Array.isArray(data.incidents)) {
    data.incidents.forEach((inc, idx) => {
      if (!inc) return;
      const kind = inc.style === 'danger' ? 'error' : inc.style === 'info' ? 'info' : 'warning';
      list.push({
        key: `inc-${idx}`,
        kind,
        title: inc.title || 'Service Notice',
        text: inc.content || '',
      });
    });
  }

  if (data && Array.isArray(data.maintenanceList)) {
    data.maintenanceList.forEach((m, idx) => {
      if (!m || (!m.active && m.status !== 'under-maintenance')) return;
      list.push({
        key: `maint-${idx}`,
        kind: 'warning',
        title: m.title || 'Scheduled Maintenance',
        text: m.description || 'Maintenance window active.',
      });
    });
  }

  return list;
});

const overallSummary = computed(() => {
  const data = payload.value;
  if (!data) {
    return {
      dotClass: 'is-pending',
      headline: 'Checking Service Status...',
      sub: 'Connecting to College Debt SMP telemetry.',
    };
  }

  const monitors: StatusMonitor[] = [];
  if (Array.isArray(data.groups)) {
    data.groups.forEach((g) => {
      if (g && Array.isArray(g.monitors)) {
        monitors.push(...g.monitors);
      }
    });
  }

  let downCount = 0;
  let maintCount = 0;
  let upCount = 0;
  for (const m of monitors) {
    if (m.status === 0) downCount += 1;
    else if (m.status === 3) maintCount += 1;
    else if (m.status === 1) upCount += 1;
  }

  if (monitors.length === 0) {
    return {
      dotClass: data.telemetryReachable === false ? 'is-down' : 'is-pending',
      headline: data.telemetryReachable === false ? 'Telemetry Unreachable' : 'No Monitors Published',
      sub: 'Visit classic status view or try refreshing shortly.',
    };
  }
  if (downCount > 0) {
    return {
      dotClass: 'is-down',
      headline: downCount === monitors.length ? 'Major Service Outage' : 'Partial Service Disruption',
      sub: `${downCount} of ${monitors.length} monitored services reporting down.`,
    };
  }
  if (maintCount > 0) {
    return {
      dotClass: 'is-maint',
      headline: 'Scheduled Maintenance Active',
      sub: `${maintCount} of ${monitors.length} monitored services in maintenance.`,
    };
  }
  if (upCount === monitors.length) {
    return {
      dotClass: 'is-up',
      headline: 'All Systems Operational',
      sub: `${monitors.length} monitored services online.`,
    };
  }
  return {
    dotClass: 'is-pending',
    headline: 'Status Checks Pending',
    sub: `${upCount} of ${monitors.length} monitored services online.`,
  };
});

const groups = computed(() =>
  payload.value && Array.isArray(payload.value.groups)
    ? payload.value.groups.filter((g): g is StatusGroup => Boolean(g))
    : [],
);

function groupHeadingId(group: StatusGroup, idx: number): string {
  const raw = String(group.id || group.name || `section-${idx}`);
  return `status-group-${raw.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

async function fetchStatus(announce: boolean): Promise<void> {
  if (isFetching.value) return;
  if (isOffline.value) {
    if (!payload.value) {
      payload.value = { telemetryReachable: false, stale: true, groups: [], incidents: [], maintenanceList: [] };
    }
    return;
  }

  isFetching.value = true;
  lastAttemptMs.value = Date.now();

  try {
    const res = await fetch(STATUS_API_URL, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    let data: StatusPayload | null = null;
    try {
      data = (await res.json()) as StatusPayload;
    } catch {
      data = null;
    }

    if (res.ok && data && Array.isArray(data.groups)) {
      payload.value = data;
    } else {
      payload.value = payload.value
        ? { ...payload.value, telemetryReachable: false, stale: true }
        : { telemetryReachable: false, stale: true, groups: [], incidents: [], maintenanceList: [] };
    }
  } catch {
    payload.value = payload.value
      ? { ...payload.value, telemetryReachable: false, stale: true }
      : { telemetryReachable: false, stale: true, groups: [], incidents: [], maintenanceList: [] };
  } finally {
    isFetching.value = false;
    nowMs.value = Date.now();
    if (announce) {
      announcement.value = `Status updated: ${overallSummary.value.headline}`;
    }
  }
}

function onVisibilityChange(): void {
  if (!document.hidden) {
    nowMs.value = Date.now();
    if (Date.now() - lastAttemptMs.value >= POLL_INTERVAL_MS) {
      void fetchStatus(false);
    }
  }
}

watch(isOffline, (offline) => {
  nowMs.value = Date.now();
  if (!offline) {
    void fetchStatus(false);
  }
});

onMounted(() => {
  void fetchStatus(false);
  tickTimer = window.setInterval(() => {
    if (document.hidden) return;
    nowMs.value = Date.now();
    if (Date.now() - lastAttemptMs.value >= POLL_INTERVAL_MS) {
      void fetchStatus(false);
    }
  }, 1000);
  document.addEventListener('visibilitychange', onVisibilityChange);
});

onUnmounted(() => {
  if (tickTimer !== null) {
    window.clearInterval(tickTimer);
  }
  document.removeEventListener('visibilitychange', onVisibilityChange);
});
</script>

<template>
  <div class="sr-only" id="status-live-announcer" aria-live="polite" aria-atomic="true">
    {{ announcement }}
  </div>

  <div class="mx-auto w-full max-w-[1120px] pt-6 pl-[max(1.25rem,env(safe-area-inset-left,0px))] pr-[max(1.25rem,env(safe-area-inset-right,0px))] pb-[calc(3.5rem+env(safe-area-inset-bottom,0px))] max-[600px]:px-4 max-[600px]:pt-5 max-[600px]:pb-12 box-border">
    <header class="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div class="min-w-0">
        <h1 class="font-mc-crisp m-0 text-[length:var(--h1-font-size)] leading-[1.15] text-ink" data-pagefind-meta="title">
          {{ props.title }}
        </h1>
        <p class="mt-2 mb-0 max-w-[68ch] text-base leading-[1.55] text-muted" id="status-page-desc" data-pagefind-body>
          {{ props.description }}
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-3" data-pagefind-ignore>
        <span class="text-[0.85rem] text-muted tabular-nums" id="status-updated-label">{{ updatedLabel }}</span>
        <button
          type="button"
          class="cd-btn shadow-none hover:shadow-none disabled:cursor-not-allowed disabled:opacity-55"
          id="status-refresh-btn"
          :disabled="isFetching"
          @click="fetchStatus(true)"
        >
          {{ isFetching ? 'Refreshing...' : 'Refresh' }}
        </button>
      </div>
    </header>

    <div v-if="notices.length > 0" class="mb-5 flex flex-col gap-3" id="status-notices" data-pagefind-ignore>
      <CdBanner
        v-for="n in notices"
        :key="n.key"
        variant="status"
        :kind="n.kind"
        :title="n.title"
        :message="n.text"
      />
    </div>

    <section
      class="mb-7 flex flex-row flex-wrap items-center justify-between gap-4 rounded-[var(--radius-default)] border border-border bg-surface px-5 py-[1.1rem] box-border"
      id="status-overall-card"
      aria-labelledby="status-overall-title"
      data-pagefind-ignore
    >
      <div class="flex min-w-0 items-center gap-[0.85rem]">
        <span
          class="status-dot size-3 shrink-0 rounded-full bg-muted"
          :class="overallSummary.dotClass"
          id="status-overall-dot"
          aria-hidden="true"
        />
        <div class="flex min-w-0 flex-col gap-[0.15rem]">
          <h2 class="status-overall-title m-0 text-[1.08rem] font-bold leading-[1.25] text-ink" id="status-overall-title">
            {{ overallSummary.headline }}
          </h2>
          <p class="m-0 text-[0.88rem] leading-[1.45] text-muted" id="status-overall-sub">
            {{ overallSummary.sub }}
          </p>
        </div>
      </div>
    </section>

    <div class="flex flex-col gap-8" id="status-groups" data-pagefind-ignore>
      <div
        v-if="!payload"
        class="flex flex-col rounded-[var(--radius-default)] border border-border bg-surface px-5 py-[1.1rem] text-[0.92rem] text-muted box-border"
      >
        Loading monitors from Uptime Kuma...
      </div>
      <div
        v-else-if="groups.length === 0"
        class="flex flex-col rounded-[var(--radius-default)] border border-border bg-surface px-5 py-[1.1rem] text-[0.92rem] text-muted box-border"
      >
        No monitor data is currently available.
      </div>
      <section
        v-for="(group, idx) in groups"
        v-else
        :key="groupHeadingId(group, idx)"
        class="flex flex-col gap-[0.9rem]"
        :aria-labelledby="groupHeadingId(group, idx)"
      >
        <h2
          :id="groupHeadingId(group, idx)"
          class="font-mc-crisp m-0 border-b border-border pb-[0.45rem] text-[1.45rem] leading-[1.2] text-ink"
        >
          {{ group.name || 'Services' }}
        </h2>
        <div class="grid grid-cols-2 items-stretch gap-5 max-[860px]:grid-cols-1">
          <StatusMonitorCard
            v-for="(monitor, mIdx) in group.monitors ?? []"
            :key="monitor.id ?? `${monitor.name ?? 'm'}-${mIdx}`"
            :monitor="monitor"
          />
        </div>
      </section>
    </div>
  </div>
</template>
