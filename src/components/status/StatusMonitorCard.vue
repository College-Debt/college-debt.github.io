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
const activeIndex = ref<number | null>(null);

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

const resolvedIndex = computed(() => {
  const count = ticks.value.length;
  if (count === 0) return -1;
  if (activeIndex.value == null) return count - 1;
  return Math.min(Math.max(activeIndex.value, 0), count - 1);
});

const committedDetail = computed(() => {
  if (activeIndex.value == null || resolvedIndex.value < 0) return defaultDetail.value;
  return formatTickDetail(ticks.value[resolvedIndex.value]);
});

const readout = computed(() => hoveredDetail.value ?? committedDetail.value);

function tickIndexFromPointer(event: MouseEvent): number {
  const el = event.currentTarget as HTMLElement | null;
  if (!el) return -1;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0) return -1;
  const styles = getComputedStyle(el);
  const gap = Number.parseFloat(styles.columnGap) || 0;
  const colWidth = (rect.width - gap * (TOTAL_TICKS - 1)) / TOTAL_TICKS;
  const stride = colWidth + gap;
  const col = Math.min(TOTAL_TICKS - 1, Math.max(0, Math.floor((event.clientX - rect.left) / stride)));
  return col - padCount.value;
}

function detailAt(index: number): string | null {
  const hb = ticks.value[index];
  return hb ? formatTickDetail(hb) : null;
}

function onBarPointerMove(event: MouseEvent) {
  hoveredDetail.value = detailAt(tickIndexFromPointer(event));
}

function onBarClick(event: MouseEvent) {
  const index = tickIndexFromPointer(event);
  if (index < 0 || index >= ticks.value.length) return;
  activeIndex.value = index;
  hoveredDetail.value = null;
}

function onBarKeydown(event: KeyboardEvent) {
  const count = ticks.value.length;
  if (count === 0) return;
  const current = resolvedIndex.value;
  let next = current;
  if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = Math.min(count - 1, current + 1);
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = Math.max(0, current - 1);
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = count - 1;
  else return;
  event.preventDefault();
  activeIndex.value = next;
  hoveredDetail.value = null;
}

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
        class="status-badge inline-flex items-center rounded-[6px] border px-[0.55rem] py-[0.18rem] text-[0.75rem] font-semibold leading-[1.3]"
        :class="statusClass(monitor.status)"
      >
        {{ statusLabel(monitor.status) }}
      </span>
    </div>

    <div v-if="visibleTags.length > 0" class="flex flex-wrap gap-[0.4rem]">
      <span
        v-for="(tag, idx) in visibleTags"
        :key="`${tag.name ?? ''}-${tag.value ?? ''}-${idx}`"
        class="status-tag inline-flex items-center gap-[0.3rem] rounded-[6px] border px-[0.52rem] py-[0.18rem] text-[0.76rem] leading-[1.3]"
        :class="tagModifierClass(tag)"
      >
        <span v-if="tag.name">{{ tag.name }}:</span>
        <span v-if="tag.value" class="status-tag-value tabular-nums">{{ tag.value }}</span>
      </span>
    </div>

    <div class="mt-auto flex flex-col gap-[0.45rem]">
      <div
        class="status-hb-bar grid h-6 min-h-6 cursor-pointer grid-cols-50 items-stretch gap-[3px] max-[600px]:gap-[2px]"
        role="slider"
        :tabindex="ticks.length ? 0 : -1"
        :aria-label="`${monitor.name || 'Service'} recent heartbeat history`"
        :aria-valuemin="ticks.length ? 1 : 0"
        :aria-valuemax="Math.max(ticks.length, 1)"
        :aria-valuenow="resolvedIndex + 1"
        :aria-valuetext="committedDetail"
        :aria-disabled="ticks.length === 0 ? 'true' : undefined"
        @keydown="onBarKeydown"
        @mousemove="onBarPointerMove"
        @mouseleave="hoveredDetail = null"
        @click="onBarClick"
      >
        <span
          v-for="n in padCount"
          :key="`pad-${n}`"
          class="status-tick m-0 h-full min-w-0 rounded-[3px] opacity-40"
          aria-hidden="true"
        />
        <span
          v-for="(hb, idx) in ticks"
          :key="`hb-${idx}-${hb.time ?? idx}`"
          class="status-tick m-0 h-full min-w-0 rounded-[3px]"
          :class="[statusClass(hb.status), { 'is-current': idx === resolvedIndex && activeIndex !== null }]"
          aria-hidden="true"
        />
      </div>

      <div class="flex flex-wrap items-baseline justify-between gap-3 text-[0.78rem] text-muted tabular-nums">
        <span class="status-hb-meta min-w-0 truncate">{{ readout }}</span>
        <span class="whitespace-nowrap font-medium text-ink">{{ summaryText }}</span>
      </div>
    </div>
  </article>
</template>
