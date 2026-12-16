<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import CdDropdown, { type DropdownOption } from '@/components/CdDropdown.vue';
import CdSlider from '@/components/CdSlider.vue';
import CdStepper from '@/components/CdStepper.vue';
import {
  ALLOWED_SCALES,
  BASE_PX_PER_BLOCK,
  canvasToPngBlob,
  clamp,
  computeCropWindow,
  DEFAULT_AUTHOR,
  MAX_BLOCKS,
  MAX_CROP_ZOOM,
  renderPaintingToCanvas,
  triggerBlobDownload,
  type SlugPrediction,
  type StagedPainting,
} from '@/lib/paintings/cropMath';
import { FRAME_MAP, FRAME_PRESETS } from '@/lib/paintings/frames';

const props = defineProps<{
  item: StagedPainting;
  slugPrediction: SlugPrediction;
}>();

const emit = defineEmits<{
  update: [id: number, patch: Partial<StagedPainting>];
  remove: [id: number, title: string];
  announce: [msg: string];
}>();

const canvasRef = ref<HTMLCanvasElement | null>(null);
const isDragging = ref(false);
const hoverCell = ref<{ w: number; h: number } | null>(null);

const activePointers = new Map<number, { x: number; y: number }>();
let startX = 0;
let startY = 0;
let startPanX = 0;
let startPanY = 0;
let pinchStartDist = 0;
let pinchStartZoom = 1;

const cropWin = computed(() => computeCropWindow(props.item));
const isPannable = computed(() => cropWin.value.canPanX || cropWin.value.canPanY);

const previewStyle = computed(() => {
  const maxW = 288;
  const maxH = 190;
  const dispScale = Math.min(maxW / props.item.blocksW, maxH / props.item.blocksH);
  return {
    width: `${Math.round(props.item.blocksW * dispScale)}px`,
    height: `${Math.round(props.item.blocksH * dispScale)}px`,
  };
});

const pxW = computed(() => props.item.blocksW * BASE_PX_PER_BLOCK * props.item.scale);
const pxH = computed(() => props.item.blocksH * BASE_PX_PER_BLOCK * props.item.scale);
const srcW = computed(() => props.item.img.naturalWidth || props.item.img.width);
const srcH = computed(() => props.item.img.naturalHeight || props.item.img.height);
const isUpscaled = computed(() => srcW.value < pxW.value || srcH.value < pxH.value);

const scaleOptions = computed<DropdownOption<number>[]>(() =>
  ALLOWED_SCALES.map((sc) => ({
    value: sc,
    label: `${sc}× (${props.item.blocksW * BASE_PX_PER_BLOCK * sc}×${props.item.blocksH * BASE_PX_PER_BLOCK * sc} px)`,
  })),
);

const scalingModeOptions: DropdownOption<'smooth' | 'pixel'>[] = [
  { value: 'smooth', label: 'Smooth (Photos & Art)' },
  { value: 'pixel', label: 'Crisp (Pixel Art)' },
];

const activeFrameLabel = computed(
  () => (FRAME_MAP[props.item.frame] || FRAME_MAP['dark-oak']).label,
);

const zoomPct = computed({
  get: () => Math.round(props.item.zoom * 100),
  set: (v: number) => emit('update', props.item.id, { zoom: clamp(v / 100, 1, MAX_CROP_ZOOM) }),
});

const panXPct = computed({
  get: () => Math.round(props.item.panX * 100),
  set: (v: number) => emit('update', props.item.id, { panX: clamp(v / 100, 0, 1) }),
});

const panYPct = computed({
  get: () => Math.round(props.item.panY * 100),
  set: (v: number) => emit('update', props.item.id, { panY: clamp(v / 100, 0, 1) }),
});

const blocksW = computed({
  get: () => props.item.blocksW,
  set: (v: number) => {
    emit('update', props.item.id, { blocksW: v });
    emit('announce', `Width set to ${v} blocks`);
  },
});

const blocksH = computed({
  get: () => props.item.blocksH,
  set: (v: number) => {
    emit('update', props.item.id, { blocksH: v });
    emit('announce', `Height set to ${v} blocks`);
  },
});

const detailScale = computed({
  get: () => props.item.scale,
  set: (v: number) => emit('update', props.item.id, { scale: v }),
});

const scalingMode = computed<'smooth' | 'pixel'>({
  get: () => (props.item.pixelArt ? 'pixel' : 'smooth'),
  set: (v) => emit('update', props.item.id, { pixelArt: v === 'pixel' }),
});

function renderPreview(): void {
  if (canvasRef.value) {
    renderPaintingToCanvas(props.item, canvasRef.value);
  }
}

onMounted(renderPreview);
watch(
  () => [
    props.item.blocksW,
    props.item.blocksH,
    props.item.scale,
    props.item.frame,
    props.item.panX,
    props.item.panY,
    props.item.zoom,
    props.item.pixelArt,
  ],
  renderPreview,
  { flush: 'post' },
);

function distance(p1: { x: number; y: number }, p2: { x: number; y: number }): number {
  const dx = p1.x - p2.x;
  const dy = p1.y - p2.y;
  return Math.sqrt(dx * dx + dy * dy);
}

function onPointerDown(e: PointerEvent): void {
  const canvas = canvasRef.value;
  if (!canvas) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try {
    canvas.setPointerCapture?.(e.pointerId);
  } catch {
    // ignore
  }

  if (activePointers.size === 2) {
    const pts = Array.from(activePointers.values());
    pinchStartDist = Math.max(1, distance(pts[0], pts[1]));
    pinchStartZoom = props.item.zoom || 1;
    isDragging.value = false;
    return;
  }

  if (activePointers.size === 1 && isPannable.value) {
    isDragging.value = true;
    startX = e.clientX;
    startY = e.clientY;
    startPanX = props.item.panX;
    startPanY = props.item.panY;
  }
}

function onPointerMove(e: PointerEvent): void {
  if (!activePointers.has(e.pointerId)) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (activePointers.size === 2) {
    const pts = Array.from(activePointers.values());
    const dist = distance(pts[0], pts[1]);
    if (pinchStartDist > 0) {
      emit('update', props.item.id, {
        zoom: clamp(pinchStartZoom * (dist / pinchStartDist), 1, MAX_CROP_ZOOM),
      });
    }
    return;
  }

  if (!isDragging.value || !canvasRef.value) return;
  const rect = canvasRef.value.getBoundingClientRect();
  const win = cropWin.value;
  const zoomFactor = Math.max(1, props.item.zoom || 1);
  const patch: Partial<StagedPainting> = {};

  if (win.canPanX && rect.width > 0) {
    const dx = (e.clientX - startX) / rect.width / (zoomFactor * 0.75);
    patch.panX = clamp(startPanX - dx, 0, 1);
  }
  if (win.canPanY && rect.height > 0) {
    const dy = (e.clientY - startY) / rect.height / (zoomFactor * 0.75);
    patch.panY = clamp(startPanY - dy, 0, 1);
  }
  if (patch.panX !== undefined || patch.panY !== undefined) {
    emit('update', props.item.id, patch);
  }
}

function endPointer(e: PointerEvent): void {
  activePointers.delete(e.pointerId);
  try {
    canvasRef.value?.releasePointerCapture?.(e.pointerId);
  } catch {
    // ignore
  }
  if (activePointers.size < 2) {
    pinchStartDist = 0;
  }
  if (activePointers.size === 0) {
    isDragging.value = false;
  }
}

function onStageWheel(e: WheelEvent): void {
  const factor = Math.exp(-e.deltaY * 0.0022);
  emit('update', props.item.id, {
    zoom: clamp((props.item.zoom || 1) * factor, 1, MAX_CROP_ZOOM),
  });
}

function resetCrop(): void {
  emit('update', props.item.id, { zoom: 1.0, panX: 0.5, panY: 0.5 });
}

function selectGridSize(cw: number, ch: number): void {
  emit('update', props.item.id, { blocksW: cw, blocksH: ch });
  emit('announce', `Size set to ${cw} by ${ch} blocks`);
}

async function downloadPng(): Promise<void> {
  const outCvs = renderPaintingToCanvas(props.item);
  const blob = await canvasToPngBlob(outCvs);
  triggerBlobDownload(blob, `${props.slugPrediction.predicted || 'painting'}.png`);
}

function swatchStyle(colors: [string, string, string, string, string] | null) {
  if (!colors) return undefined;
  return {
    borderColor: colors[2],
    boxShadow: `inset 1px 1px 0 ${colors[4]}, inset -1px -1px 0 ${colors[0]}`,
  };
}
</script>

<template>
  <article class="pt-card" :aria-label="`Painting editor: ${item.title}`">
    <div class="pt-preview-stage" @wheel.prevent="onStageWheel">
      <canvas
        ref="canvasRef"
        class="pt-preview-canvas"
        :class="{ 'is-pannable': isPannable, 'is-dragging': isDragging }"
        :style="previewStyle"
        title="Scroll or pinch to zoom; drag to pan crop"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="endPointer"
        @pointercancel="endPointer"
      />

      <div class="pt-stage-actions">
        <button
          type="button"
          class="pt-stage-icon-btn"
          :aria-label="`Download PNG for ${item.title}`"
          title="Download PNG"
          @click="downloadPng"
        >
          <i class="fa-solid fa-download" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="pt-stage-icon-btn pt-card-remove"
          :aria-label="`Remove ${item.title}`"
          title="Remove painting"
          @click="emit('remove', item.id, item.title)"
        >
          <i class="fa-solid fa-trash-can" aria-hidden="true" />
        </button>
      </div>

      <div class="pt-chip-row">
        <span class="pt-chip">{{ item.blocksW }}&times;{{ item.blocksH }} blocks &middot; {{ pxW }}&times;{{ pxH }} px</span>
        <span class="pt-chip" :class="{ 'pt-chip-warn': isUpscaled }">
          {{ isUpscaled ? `Source ${srcW}×${srcH} (upscaled)` : `${item.scale}× detail` }}
        </span>
      </div>
    </div>

    <div class="pt-crop-box">
      <div class="pt-crop-row">
        <label class="pt-crop-axis" :for="`pt-zoom-${item.id}`">Zoom</label>
        <CdSlider
          :id="`pt-zoom-${item.id}`"
          v-model="zoomPct"
          input-class="pt-range cd-slider"
          :min="100"
          :max="Math.round(MAX_CROP_ZOOM * 100)"
        />
        <span class="pt-crop-val">{{ item.zoom.toFixed(1) }}&times;</span>
      </div>

      <div class="pt-crop-row">
        <label class="pt-crop-axis" :for="`pt-panx-${item.id}`">Crop X</label>
        <CdSlider
          :id="`pt-panx-${item.id}`"
          v-model="panXPct"
          input-class="pt-range cd-slider"
          :min="0"
          :max="100"
          :disabled="!cropWin.canPanX"
        />
        <span class="pt-crop-val">{{ cropWin.canPanX ? `${Math.round(item.panX * 100)}%` : '—' }}</span>
      </div>

      <div class="pt-crop-row">
        <label class="pt-crop-axis" :for="`pt-pany-${item.id}`">Crop Y</label>
        <CdSlider
          :id="`pt-pany-${item.id}`"
          v-model="panYPct"
          input-class="pt-range cd-slider"
          :min="0"
          :max="100"
          :disabled="!cropWin.canPanY"
        />
        <span class="pt-crop-val">{{ cropWin.canPanY ? `${Math.round(item.panY * 100)}%` : '—' }}</span>
      </div>

      <div class="pt-crop-footer">
        <span class="pt-crop-tip">Scroll or pinch preview to zoom &middot; drag to pan</span>
        <button type="button" class="pt-btn pt-btn-xs" @click="resetCrop">Reset crop</button>
      </div>
    </div>

    <div class="pt-field-grid">
      <div>
        <label class="pt-field-label" :for="`pt-title-${item.id}`">Painting Title</label>
        <input
          :id="`pt-title-${item.id}`"
          type="text"
          class="pt-input"
          maxlength="64"
          :value="item.title"
          placeholder="Enter display title"
          @input="emit('update', item.id, { title: ($event.target as HTMLInputElement).value })"
        >
        <div class="pt-slug-preview">
          <span>ID:</span> <code>cdsmp:{{ slugPrediction.predicted }}</code>
          <span v-if="slugPrediction.collided" class="pt-slug-collision"> (auto-suffixed)</span>
        </div>
      </div>

      <div>
        <label class="pt-field-label" :for="`pt-author-${item.id}`">Author</label>
        <input
          :id="`pt-author-${item.id}`"
          type="text"
          class="pt-input"
          maxlength="64"
          :value="item.author"
          :placeholder="DEFAULT_AUTHOR"
          @input="emit('update', item.id, { author: ($event.target as HTMLInputElement).value })"
        >
      </div>
    </div>

    <div class="pt-size-row">
      <div class="pt-size-block">
        <div class="pt-size-stack">
          <div>
            <span :id="`pt-w-${item.id}-lbl`" class="pt-field-label">Width</span>
            <CdStepper
              v-model="blocksW"
              :min="1"
              :max="MAX_BLOCKS"
              :step="1"
              label="Width"
              decrement-label="Decrease width"
              increment-label="Increase width"
            />
          </div>
          <div>
            <span :id="`pt-h-${item.id}-lbl`" class="pt-field-label">Height</span>
            <CdStepper
              v-model="blocksH"
              :min="1"
              :max="MAX_BLOCKS"
              :step="1"
              label="Height"
              decrement-label="Decrease height"
              increment-label="Increase height"
            />
          </div>
        </div>

        <div class="pt-grid-picker-wrap">
          <span class="pt-field-label">Size Grid</span>
          <div
            class="pt-grid-picker"
            role="group"
            aria-label="Quick 1x1 to 4x4 block size grid"
            @mouseleave="hoverCell = null"
          >
            <template v-for="gy in MAX_BLOCKS" :key="gy">
              <button
                v-for="gx in MAX_BLOCKS"
                :key="`${gx}x${gy}`"
                type="button"
                class="pt-grid-cell"
                :class="{
                  'is-selected': gx <= item.blocksW && gy <= item.blocksH,
                  'is-hovered': hoverCell !== null && gx <= hoverCell.w && gy <= hoverCell.h,
                }"
                :aria-label="`${gx} by ${gy} blocks`"
                :title="`${gx}×${gy} blocks`"
                @mouseenter="hoverCell = { w: gx, h: gy }"
                @click="selectGridSize(gx, gy)"
              />
            </template>
          </div>
        </div>
      </div>

      <div class="pt-scale-col">
        <div>
          <span :id="`pt-scale-lbl-${item.id}`" class="pt-field-label">Detail Scale (max 8&times;)</span>
          <CdDropdown
            v-model="detailScale"
            :options="scaleOptions"
            :labelled-by="`pt-scale-lbl-${item.id}`"
          />
        </div>

        <div>
          <span :id="`pt-scaling-lbl-${item.id}`" class="pt-field-label">Canvas Scaling</span>
          <CdDropdown
            v-model="scalingMode"
            :options="scalingModeOptions"
            :labelled-by="`pt-scaling-lbl-${item.id}`"
          />
        </div>
      </div>
    </div>

    <div>
      <div class="pt-frame-header">
        <span :id="`pt-frame-lbl-${item.id}`" class="pt-field-label">Frame Style</span>
        <span class="pt-frame-active-name">{{ activeFrameLabel }}</span>
      </div>
      <div
        class="pt-frame-swatches"
        role="radiogroup"
        :aria-labelledby="`pt-frame-lbl-${item.id}`"
      >
        <button
          v-for="preset in FRAME_PRESETS"
          :key="preset.id"
          type="button"
          class="pt-frame-swatch"
          :class="{ 'is-selected': item.frame === preset.id }"
          :data-frame="preset.id"
          role="radio"
          :aria-checked="item.frame === preset.id ? 'true' : 'false'"
          :aria-label="preset.label"
          :title="preset.label"
          @click="emit('update', item.id, { frame: preset.id })"
        >
          <span
            class="pt-frame-swatch-preview"
            aria-hidden="true"
            :style="swatchStyle(preset.colors)"
          />
        </button>
      </div>
    </div>
  </article>
</template>
