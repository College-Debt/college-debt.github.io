<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import CdSlider from '@/components/CdSlider.vue';
import CdStepper from '@/components/CdStepper.vue';
import type { useAudioEditor } from '@/composables/useAudioEditor';
import { formatDuration } from '@/lib/audio/format';

const props = defineProps<{
  editor: ReturnType<typeof useAudioEditor>;
  prefix: 'md' | 'gh';
  monoHint?: string;
}>();

const canvasRef = ref<HTMLCanvasElement | null>(null);
const seekRailRef = ref<HTMLElement | null>(null);

const startModel = computed({
  get: () => props.editor.startSec.value,
  set: (v: number) => props.editor.setTrimRange(v, props.editor.endSec.value),
});

const endModel = computed({
  get: () => props.editor.endSec.value,
  set: (v: number) => props.editor.setTrimRange(props.editor.startSec.value, v),
});

const gainDbModel = computed({
  get: () => props.editor.gainDb.value,
  set: (v: number) => props.editor.setGainDb(v),
});

const playLabel = computed(() =>
  props.editor.playing.value ? 'Pause' : props.editor.paused.value ? 'Resume' : 'Play',
);

const volumeLabel = computed(() => {
  const g = props.editor.gainDb.value;
  return `${g > 0 ? '+' : ''}${g.toFixed(1)} dB`;
});

const rewindTitle = computed(() =>
  `Rewind ${props.editor.seekStep === 1 ? '1 second' : `${props.editor.seekStep} seconds`}`,
);
const forwardTitle = computed(() =>
  `Fast forward ${props.editor.seekStep === 1 ? '1 second' : `${props.editor.seekStep} seconds`}`,
);

onMounted(() => {
  props.editor.bindElements(canvasRef.value, seekRailRef.value);
});
</script>

<template>
  <div class="pt-card au-panel-card">
    <h2 class="au-section-title">Trim &amp; Audio Adjustments</h2>

    <div class="au-waveform-stage">
      <div
        ref="seekRailRef"
        :id="`${prefix}-seek-rail`"
        class="au-seek-rail"
        :style="{ cursor: editor.hasAudio.value ? 'pointer' : 'default' }"
        aria-label="Seek audio position"
        @pointerdown="editor.onRailPointerDown"
        @pointermove="editor.onRailPointerMove"
        @pointerup="editor.finishPlayheadDrag"
        @pointercancel="editor.finishPlayheadDrag"
      >
        <div
          v-show="editor.hasAudio.value"
          :id="`${prefix}-seek-pin`"
          class="au-seek-pin"
          role="slider"
          tabindex="0"
          aria-label="Playback position"
          aria-valuemin="0"
          :aria-valuemax="editor.hasAudio.value ? editor.trimDuration.value.toFixed(3) : '0'"
          :aria-valuenow="editor.hasAudio.value ? editor.relPlayheadSec.value.toFixed(3) : '0'"
          :aria-valuetext="formatDuration(editor.relPlayheadSec.value)"
          :style="{ left: `${editor.playheadPct.value.toFixed(4)}%` }"
          @keydown="editor.onSeekPinKeydown"
        />
      </div>

      <div class="au-waveform-wrap">
        <canvas
          ref="canvasRef"
          :id="`${prefix}-waveform-canvas`"
          class="au-waveform-canvas"
          :style="{ cursor: editor.canvasCursor.value }"
          aria-label="Audio waveform trimmer"
          @pointerdown="editor.onCanvasPointerDown"
          @pointermove="editor.onCanvasPointerMove"
          @pointerup="editor.finishPlayheadDrag"
          @pointercancel="editor.finishPlayheadDrag"
        />
      </div>

      <div class="au-seek-line-layer" aria-hidden="true">
        <div class="au-seek-line-track">
          <div
            v-show="editor.hasAudio.value"
            :id="`${prefix}-seek-line`"
            class="au-seek-line"
            :style="{ left: `${editor.playheadPct.value.toFixed(4)}%` }"
          />
        </div>
      </div>
    </div>

    <div :id="`${prefix}-trim-readout`" class="au-trim-readout">
      <template v-if="!editor.hasAudio.value">
        <span>No audio loaded</span>
        <span>Max length: {{ formatDuration(editor.maxSeconds.value) }}</span>
      </template>
      <template v-else>
        <span>
          <span class="au-time-pair">{{ formatDuration(editor.relPlayheadSec.value) }} / {{ formatDuration(editor.trimDuration.value) }}</span>
          (Source: {{ formatDuration(editor.totalDuration.value) }})
        </span>
        <span :class="{ 'is-over-limit': editor.overLimit.value }">
          Max length: {{ formatDuration(editor.maxSeconds.value) }}
        </span>
      </template>
    </div>

    <div class="au-transport-row">
      <button
        type="button"
        class="pt-btn au-transport-btn"
        :id="`${prefix}-step-back-btn`"
        aria-label="Step back to start"
        title="Step back to start (0)"
        :disabled="!editor.hasAudio.value"
        @click="editor.stepBack"
      >
        <i class="fa-solid fa-backward-step" aria-hidden="true" />
      </button>

      <button
        type="button"
        class="pt-btn au-transport-btn"
        :id="`${prefix}-rewind-btn`"
        :aria-label="rewindTitle"
        :title="`${rewindTitle} (J)`"
        :disabled="!editor.hasAudio.value"
        @click="editor.seekBy(-editor.seekStep)"
      >
        <i class="fa-solid fa-backward" aria-hidden="true" />
      </button>

      <button
        type="button"
        class="pt-btn pt-btn-primary au-transport-btn"
        :id="`${prefix}-play-btn`"
        :aria-label="playLabel"
        :title="`${playLabel} (K)`"
        :disabled="!editor.hasAudio.value"
        @click="editor.togglePlayPause"
      >
        <i
          class="fa-solid"
          :class="editor.playing.value ? 'fa-pause' : 'fa-play'"
          aria-hidden="true"
        />
      </button>

      <button
        type="button"
        class="pt-btn au-transport-btn"
        :id="`${prefix}-forward-btn`"
        :aria-label="forwardTitle"
        :title="`${forwardTitle} (L)`"
        :disabled="!editor.hasAudio.value"
        @click="editor.seekBy(editor.seekStep)"
      >
        <i class="fa-solid fa-forward" aria-hidden="true" />
      </button>

      <button
        type="button"
        class="pt-btn au-transport-btn"
        :class="{ 'is-active': editor.repeat.value }"
        :id="`${prefix}-repeat-btn`"
        aria-label="Repeat selection"
        :title="editor.repeat.value ? 'Repeat: On (R)' : 'Repeat: Off (R)'"
        :aria-pressed="editor.repeat.value ? 'true' : 'false'"
        :disabled="!editor.hasAudio.value"
        @click="editor.toggleRepeat"
      >
        <i class="fa-solid fa-repeat" aria-hidden="true" />
      </button>
    </div>

    <div class="au-trim-inputs">
      <div class="au-field">
        <label :id="`${prefix}-start-label`" :for="`${prefix}-start-sec`">Start (seconds)</label>
        <CdStepper
          v-model="startModel"
          :input-id="`${prefix}-start-sec`"
          :label-id="`${prefix}-start-label`"
          label="Start time in seconds"
          :min="0"
          :max="Math.max(0, editor.endSec.value - 0.01)"
          :step="editor.trimStep"
          :input-step="0.01"
          :decimals="2"
          editable
          full-width
        />
      </div>

      <div class="au-field">
        <label :id="`${prefix}-end-label`" :for="`${prefix}-end-sec`">End (seconds)</label>
        <CdStepper
          v-model="endModel"
          :input-id="`${prefix}-end-sec`"
          :label-id="`${prefix}-end-label`"
          label="End time in seconds"
          :min="Math.min(editor.totalDuration.value || 0.01, editor.startSec.value + 0.01)"
          :max="editor.totalDuration.value || 3600"
          :step="editor.trimStep"
          :input-step="0.01"
          :decimals="2"
          editable
          full-width
        />
      </div>
    </div>

    <div class="au-controls-stack">
      <div class="au-field">
        <div class="au-label-row">
          <label :for="`${prefix}-volume-slider`">Volume Adjustment</label>
          <span :id="`${prefix}-volume-val`" class="au-slider-val">{{ volumeLabel }}</span>
        </div>
        <CdSlider
          :id="`${prefix}-volume-slider`"
          v-model="gainDbModel"
          input-class="cd-slider au-full-slider"
          :min="-12"
          :max="12"
          :step="0.5"
        />
      </div>

      <div class="au-checks-row">
        <label class="au-check-label">
          <input
            type="checkbox"
            :checked="editor.normalize.value"
            @change="editor.setNormalize(($event.target as HTMLInputElement).checked)"
          >
          Auto-normalize loudness
        </label>
        <label class="au-check-label">
          <input
            type="checkbox"
            :checked="editor.fadeEdges.value"
            @change="editor.setFadeEdges(($event.target as HTMLInputElement).checked)"
          >
          Anti-click edge fade (10 ms)
        </label>
        <label v-if="!editor.forceMono" class="au-check-label">
          <input
            type="checkbox"
            :checked="editor.mono.value"
            @change="editor.setMono(($event.target as HTMLInputElement).checked)"
          >
          Mono (recommended for 3D jukebox fade)
        </label>
      </div>

      <p v-if="monoHint" class="au-field-hint" style="margin: 0">{{ monoHint }}</p>
    </div>
  </div>
</template>
