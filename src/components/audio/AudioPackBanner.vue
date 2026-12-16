<script setup lang="ts">
import { computed } from 'vue';
import { formatBytes, type PackStatus } from '@/lib/audio/format';

const props = defineProps<{
  packStatus: PackStatus;
}>();

const limitBytes = computed(() => Number(props.packStatus.limitBytes) || 262144000);
const usedBytes = computed(() =>
  Math.max(
    Number(props.packStatus.releaseZipBytes) || 0,
    Number(props.packStatus.sourceAudioBytes) || 0,
  ),
);
const pct = computed(() =>
  Math.min(100, Math.round((usedBytes.value / limitBytes.value) * 1000) / 10),
);
const exceeds = computed(() => Boolean(props.packStatus.exceedsServerLimit));
</script>

<template>
  <div class="au-pack-banner" :class="{ 'is-warning': exceeds }" data-pagefind-ignore>
    <div class="au-pack-banner-info">
      <p class="au-pack-banner-title">
        {{
          exceeds
            ? `Manual Audio Pack Download Required (${formatBytes(usedBytes)} / ${formatBytes(limitBytes)})`
            : `Audio Pack Size: ${formatBytes(usedBytes)} / ${formatBytes(limitBytes)} (${pct}%)`
        }}
      </p>
      <p class="au-pack-banner-desc">
        {{
          exceeds
            ? `The server audio pack has reached the automatic push cap (${formatBytes(limitBytes)}). Uploads still work, but members must download and enable the latest audio pack manually.`
            : `Audio files are stored in College-Debt/audio-pack and automatically pushed to Java clients while under ${formatBytes(limitBytes)}.`
        }}
      </p>
      <div class="au-pack-meter">
        <div class="au-pack-meter-fill" :style="{ width: `${pct}%` }" />
      </div>
    </div>

    <a
      v-if="packStatus.downloadUrl"
      :href="packStatus.downloadUrl"
      :class="exceeds ? 'pt-btn pt-btn-primary' : 'pt-btn'"
    >
      {{ exceeds ? 'Download Audio Pack (.zip)' : 'Latest Audio Pack (.zip)' }}
    </a>
  </div>
</template>
