<script lang="ts">
export interface StatusHeartbeat {
  status?: number;
  time?: string;
  ping?: number;
}

export interface StatusTag {
  name?: string;
  value?: string;
}

export interface StatusMonitor {
  id?: string | number;
  name?: string;
  status?: number;
  tags?: StatusTag[];
  heartbeats?: StatusHeartbeat[];
  uptime24h?: number;
  pingMs?: number;
}

export function statusLabel(code?: number): string {
  if (code === 1) return 'Operational';
  if (code === 3) return 'Maintenance';
  if (code === 0) return 'Down';
  return 'Pending';
}

export function statusClass(code?: number): string {
  if (code === 1) return 'is-up';
  if (code === 3) return 'is-maint';
  if (code === 0) return 'is-down';
  return 'is-pending';
}

export function formatTimestamp(iso?: string): string {
  if (!iso) return 'Unknown time';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  try {
    return new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}
</script>

<script setup lang="ts">
import { computed, ref } from 'vue';

const TOTAL_TICKS = 50;

const props = defineProps<{
  monitor: StatusMonitor;
}>();

const hoveredDetail = ref<string | null>(null);

const ticks = computed(() =>
  Array.isArray(props.monitor.heartbeats) ? props.monitor.heartbeats.slice(-TOTAL_TICKS) : [],
);

const padCount = computed(() => Math.max(0, TOTAL_TICKS - ticks.value.length));

function formatTickDetail(hb: StatusHeartbeat | null | undefined): string {
  if (!hb) return 'No check recorded';
  const parts = [formatTimestamp(hb.time), statusLabel(hb.status)];
  if (typeof hb.ping === 'number') {
    parts.push(`${hb.ping} ms`);
  }
  return parts.join(' · ');
}

const defaultDetail = computed(() => {
  const latest = ticks.value.length > 0 ? ticks.value[ticks.value.length - 1] : null;
  return latest ? `Latest: ${formatTickDetail(latest)}` : 'No check history yet';
});

const summaryText = computed(() => {
  const u = props.monitor.uptime24h;
  const uptime =
    typeof u === 'number' && Number.isFinite(u)
      ? `${(u * 100).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')}% (24h)`
      : '—';
  const parts = [uptime];
  if (typeof props.monitor.pingMs === 'number') {
    parts.push(`${props.monitor.pingMs} ms`);
  }
  return parts.join(' · ');
});

const visibleTags = computed(() =>
  (Array.isArray(props.monitor.tags) ? props.monitor.tags : []).filter(
    (t) => t && (t.name || t.value),
  ),
);

function tagModifierClass(tag: StatusTag): string {
  const lowerName = (tag.name || '').toLowerCase();
  const lowerVal = (tag.value || '').toLowerCase();
  if (lowerVal === 'maintenance') return 'is-maint';
  if (lowerName === 'players') return 'is-accent';
  return '';
}
</script>

<template>
  <article class="flex flex-col gap-3 rounded-[var(--radius-default)] border border-border bg-surface px-5 py-[1.1rem] box-border">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h3 class="status-monitor-name m-0 font-inherit text-[1.05rem] font-bold leading-[1.3] text-ink">
        {{ monitor.name || 'Service' }}
      </h3>
      <span
        class="status-badge inline-flex items-center rounded-[6px] border border-border bg-canvas px-[0.55rem] py-[0.18rem] text-[0.75rem] font-semibold leading-[1.3] text-muted"
        :class="statusClass(monitor.status)"
      >
        {{ statusLabel(monitor.status) }}
      </span>
    </div>

    <div v-if="visibleTags.length > 0" class="flex flex-wrap gap-[0.4rem]">
      <span
        v-for="(tag, idx) in visibleTags"
        :key="`${tag.name ?? ''}-${tag.value ?? ''}-${idx}`"
        class="status-tag inline-flex items-center gap-[0.3rem] rounded-[6px] border border-border bg-canvas px-[0.52rem] py-[0.18rem] text-[0.76rem] leading-[1.3] text-muted"
        :class="tagModifierClass(tag)"
      >
        <span v-if="tag.name">{{ tag.name }}:</span>
        <span v-if="tag.value" class="status-tag-value font-medium text-ink tabular-nums">{{ tag.value }}</span>
      </span>
    </div>

    <div class="mt-auto flex flex-col gap-[0.45rem]">
      <div
        class="grid h-6 grid-cols-50 items-stretch gap-[3px] max-[600px]:h-[22px] max-[600px]:gap-[2px]"
        role="group"
        :aria-label="`${monitor.name || 'Service'} recent heartbeat history`"
      >
        <span
          v-for="n in padCount"
          :key="`pad-${n}`"
          class="status-tick m-0 h-full min-w-0 appearance-none rounded-[3px] border-none bg-border p-0 opacity-40"
          aria-hidden="true"
        />
        <button
          v-for="(hb, idx) in ticks"
          :key="`hb-${idx}-${hb.time ?? idx}`"
          type="button"
          class="status-tick m-0 h-full min-w-0 cursor-pointer appearance-none rounded-[3px] border-none bg-border p-0 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-[1px]"
          :class="statusClass(hb.status)"
          :aria-label="formatTickDetail(hb)"
          :title="formatTickDetail(hb)"
          @mouseenter="hoveredDetail = formatTickDetail(hb)"
          @focus="hoveredDetail = formatTickDetail(hb)"
          @mouseleave="hoveredDetail = null"
          @blur="hoveredDetail = null"
        />
      </div>

      <div class="flex flex-wrap items-baseline justify-between gap-3 text-[0.78rem] text-muted tabular-nums">
        <span class="min-w-0 truncate">{{ hoveredDetail ?? defaultDetail }}</span>
        <span class="whitespace-nowrap font-medium text-ink">{{ summaryText }}</span>
      </div>
    </div>
  </article>
</template>
