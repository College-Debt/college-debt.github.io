<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import type { CdLightboxItem } from '@/env';
import { bindContentImagePreview } from '@/lib/lightbox/contentImages';

const MAX_PAINTING_BLOCKS = 4;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 6.0;

const modalRef = ref<HTMLElement | null>(null);
const stageRef = ref<HTMLElement | null>(null);
const imgRef = ref<HTMLImageElement | null>(null);
const barRef = ref<HTMLElement | null>(null);
const closeBtnRef = ref<HTMLButtonElement | null>(null);
const infoBtnRef = ref<HTMLButtonElement | null>(null);

const isOpen = ref(false);
const items = ref<CdLightboxItem[]>([]);
const index = ref(0);
const zoom = ref(1);
const panX = ref(0);
const panY = ref(0);
const infoOpen = ref(false);
const isDragging = ref(false);
const statusText = ref('');

const stagePaddingBottom = ref<string | undefined>(undefined);
const imgWidthPx = ref<number | null>(null);
const imgHeightPx = ref<number | null>(null);

let lastTrigger: HTMLElement | null = null;
let unbindContentImages: (() => void) | null = null;

const activePointers = new Map<number, { x: number; y: number }>();
let dragging = false;
let sx = 0;
let sy = 0;
let spx = 0;
let spy = 0;
let pinchDist = 0;
let pinchZoom = 1;

const currentItem = computed<CdLightboxItem | null>(() => items.value[index.value] ?? null);

const currentDescription = computed(() => {
  const item = currentItem.value;
  if (!item) return '';
  return String(item.description || item.alt || '').trim();
});

const hasDescription = computed(() => Boolean(currentDescription.value));

const imgStyle = computed(() => {
  const style: Record<string, string> = {
    transform: `translate3d(${panX.value}px, ${panY.value}px, 0)`,
  };
  if (imgWidthPx.value !== null) style.width = `${imgWidthPx.value}px`;
  if (imgHeightPx.value !== null) style.height = `${imgHeightPx.value}px`;
  return style;
});

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function updateLayout(): void {
  if (!isOpen.value || !stageRef.value || !imgRef.value) return;
  const item = currentItem.value;
  if (!item) return;

  if (barRef.value) {
    const barRect = barRef.value.getBoundingClientRect();
    if (barRect.height > 0 && window.innerHeight > 0) {
      const bottomReserved = Math.max(84, Math.ceil(window.innerHeight - barRect.top + 20));
      stagePaddingBottom.value = `${bottomReserved}px`;
    }
  }

  const cs = window.getComputedStyle(stageRef.value);
  const padX = (parseFloat(cs.paddingLeft) || 20) + (parseFloat(cs.paddingRight) || 20);
  const padY = (parseFloat(cs.paddingTop) || 20) + (parseFloat(cs.paddingBottom) || 84);
  const rect = stageRef.value.getBoundingClientRect();
  const availW = Math.max(180, (rect.width || window.innerWidth) - padX - 16);
  const availH = Math.max(180, (rect.height || window.innerHeight) - padY - 16);

  let baseW: number;
  let baseH: number;
  if (item.pixelated && item.widthBlocks && item.heightBlocks) {
    const pxPerBlock = Math.min(availW / MAX_PAINTING_BLOCKS, availH / MAX_PAINTING_BLOCKS);
    baseW = item.widthBlocks * pxPerBlock;
    baseH = item.heightBlocks * pxPerBlock;
  } else {
    const natW = imgRef.value.naturalWidth || 800;
    const natH = imgRef.value.naturalHeight || 600;
    const fitScale = Math.min(availW / natW, availH / natH);
    baseW = natW * fitScale;
    baseH = natH * fitScale;
  }

  imgWidthPx.value = Math.round(baseW * zoom.value);
  imgHeightPx.value = Math.round(baseH * zoom.value);
}

function showAt(nextIdx: number): void {
  const len = items.value.length;
  if (!len) return;
  const idx = ((nextIdx % len) + len) % len;
  index.value = idx;
  zoom.value = 1;
  panX.value = 0;
  panY.value = 0;

  const item = items.value[idx];
  if (!String(item?.description || item?.alt || '').trim()) {
    infoOpen.value = false;
  }
  statusText.value = `${String(item?.description || item?.alt || 'Image').trim()} (${idx + 1} of ${len})`;
  void nextTick(updateLayout);
}

function openGallery(
  nextItems: CdLightboxItem[],
  startIndex: number,
  triggerEl?: HTMLElement | null,
): void {
  if (!Array.isArray(nextItems) || !nextItems.length) return;
  try {
    window.dispatchEvent(new CustomEvent('collegedebt:closemodals', { detail: { except: 'lightbox' } }));
  } catch {
    // ignore
  }
  isOpen.value = true;
  items.value = nextItems;
  lastTrigger = triggerEl || (document.activeElement as HTMLElement | null);

  document.documentElement.classList.add('has-modal-open');
  document.body.classList.add('has-modal-open');
  window.__cdA11y?.setBackgroundInert(modalRef.value, true);

  showAt(startIndex || 0);
  window.setTimeout(() => {
    closeBtnRef.value?.focus();
  }, 20);
}

function closeLightbox(restoreInert = true): void {
  if (!isOpen.value) return;
  isOpen.value = false;
  infoOpen.value = false;
  document.documentElement.classList.remove('has-modal-open');
  document.body.classList.remove('has-modal-open');
  if (restoreInert) {
    window.__cdA11y?.setBackgroundInert(modalRef.value, false);
  }
  const trig = lastTrigger;
  lastTrigger = null;
  if (trig && trig.offsetParent !== null) {
    trig.focus();
  }
}

function zoomIn(): void {
  zoom.value = clamp(zoom.value * 1.25, MIN_ZOOM, MAX_ZOOM);
  void nextTick(updateLayout);
}

function zoomOut(): void {
  zoom.value = clamp(zoom.value / 1.25, MIN_ZOOM, MAX_ZOOM);
  if (zoom.value <= 1) {
    panX.value = 0;
    panY.value = 0;
  }
  void nextTick(updateLayout);
}

function resetZoom(): void {
  zoom.value = 1;
  panX.value = 0;
  panY.value = 0;
  void nextTick(updateLayout);
}

function onStageClick(e: MouseEvent): void {
  if (e.target === stageRef.value && !dragging) {
    closeLightbox();
  }
}

function onStageWheel(e: WheelEvent): void {
  const nextZoom = clamp(zoom.value * Math.exp(-e.deltaY * 0.0022), MIN_ZOOM, MAX_ZOOM);
  zoom.value = nextZoom;
  if (nextZoom <= 1) {
    panX.value = 0;
    panY.value = 0;
  }
  void nextTick(updateLayout);
}

function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
}

function onImgPointerDown(e: PointerEvent): void {
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try {
    imgRef.value?.setPointerCapture?.(e.pointerId);
  } catch {
    // ignore
  }
  if (activePointers.size === 2) {
    const pts = Array.from(activePointers.values());
    pinchDist = Math.max(1, dist(pts[0], pts[1]));
    pinchZoom = zoom.value;
    dragging = false;
    isDragging.value = false;
    return;
  }
  if (activePointers.size === 1 && zoom.value > 1.01) {
    dragging = true;
    isDragging.value = true;
    sx = e.clientX;
    sy = e.clientY;
    spx = panX.value;
    spy = panY.value;
  }
}

function onImgPointerMove(e: PointerEvent): void {
  if (!activePointers.has(e.pointerId)) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activePointers.size === 2 && pinchDist > 0) {
    const pts = Array.from(activePointers.values());
    zoom.value = clamp(pinchZoom * (dist(pts[0], pts[1]) / pinchDist), MIN_ZOOM, MAX_ZOOM);
    void nextTick(updateLayout);
    return;
  }
  if (dragging) {
    panX.value = spx + (e.clientX - sx);
    panY.value = spy + (e.clientY - sy);
    void nextTick(updateLayout);
  }
}

function endPointer(e: PointerEvent): void {
  activePointers.delete(e.pointerId);
  try {
    imgRef.value?.releasePointerCapture?.(e.pointerId);
  } catch {
    // ignore
  }
  if (activePointers.size < 2) pinchDist = 0;
  if (activePointers.size === 0) {
    dragging = false;
    isDragging.value = false;
  }
}

function onKeydown(e: KeyboardEvent): void {
  if (!isOpen.value) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    if (infoOpen.value) {
      infoOpen.value = false;
      if (infoBtnRef.value && infoBtnRef.value.offsetParent !== null) {
        infoBtnRef.value.focus();
      }
    } else {
      closeLightbox();
    }
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    showAt(index.value - 1);
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    showAt(index.value + 1);
  } else if (e.key === 'Tab') {
    window.__cdA11y?.trapTab(e, modalRef.value);
  }
}

function onResize(): void {
  if (isOpen.value) updateLayout();
}

function onCloseModals(e: Event): void {
  const detail = (e as CustomEvent<{ except?: string }>).detail;
  if (isOpen.value && (!detail || detail.except !== 'lightbox')) {
    closeLightbox(false);
  }
}

onMounted(() => {
  window.__cdLightbox = {
    openGallery,
    close: () => closeLightbox(),
  };
  unbindContentImages = bindContentImagePreview(() => isOpen.value, openGallery);
  window.addEventListener('resize', onResize);
  document.addEventListener('keydown', onKeydown);
  window.addEventListener('collegedebt:closemodals', onCloseModals);
});

onUnmounted(() => {
  unbindContentImages?.();
  window.removeEventListener('resize', onResize);
  document.removeEventListener('keydown', onKeydown);
  window.removeEventListener('collegedebt:closemodals', onCloseModals);
});
</script>

<template>
  <div
    ref="modalRef"
    class="site-lightbox"
    :class="{ 'is-open': isOpen }"
    id="site-lightbox"
    :aria-hidden="isOpen ? 'false' : 'true'"
    role="dialog"
    aria-modal="true"
    aria-label="Image Preview"
  >
    <div
      class="fixed inset-0 bg-[var(--backdrop-scrim)] backdrop-blur-md"
      id="site-lightbox-backdrop"
      aria-hidden="true"
      @click="closeLightbox()"
    />

    <button
      ref="closeBtnRef"
      type="button"
      class="fixed top-4 right-5 z-[3] inline-flex size-10 cursor-pointer items-center justify-center border-none bg-transparent p-0 text-ink hover:text-accent active:text-accent focus-visible:rounded-[var(--radius-default)] focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
      id="site-lightbox-close"
      aria-label="Close image preview"
      @click="closeLightbox()"
    >
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
      </svg>
    </button>

    <div
      ref="stageRef"
      class="relative z-[1] box-border flex size-full items-center justify-center overflow-hidden p-5 pb-[84px] touch-none"
      id="site-lightbox-stage"
      :style="stagePaddingBottom ? { paddingBottom: stagePaddingBottom } : undefined"
      @click="onStageClick"
      @wheel.prevent="onStageWheel"
    >
      <img
        ref="imgRef"
        class="site-lightbox-img block max-w-none max-h-none shrink-0 object-contain select-none shadow-[0_12px_36px_rgba(0,0,0,0.22)] touch-none [-webkit-user-drag:none]"
        :class="{
          'is-pixelated': Boolean(currentItem?.pixelated),
          'is-draggable': zoom > 1.01,
          'is-dragging': isDragging,
        }"
        id="site-lightbox-img"
        :src="currentItem?.src"
        :alt="currentItem?.alt || 'Image preview'"
        :style="imgStyle"
        @load="isOpen && updateLayout()"
        @pointerdown="onImgPointerDown"
        @pointermove="onImgPointerMove"
        @pointerup="endPointer"
        @pointercancel="endPointer"
      >
    </div>

    <div class="pointer-events-none fixed bottom-[calc(1.15rem+env(safe-area-inset-bottom,0px))] left-1/2 z-[3] flex max-w-[calc(100vw-2*var(--popover-inset))] -translate-x-1/2 flex-col items-center gap-[10px]">
      <div
        v-show="infoOpen && hasDescription"
        class="site-lightbox-info-popover pointer-events-auto box-border w-max max-w-[min(420px,calc(100vw-2*var(--popover-inset)))] rounded-[var(--radius-popover)] border border-border bg-surface px-[0.9rem] py-[0.65rem] shadow-[var(--shadow-popover)]"
        id="site-lightbox-info-popover"
        role="region"
        aria-label="Image description"
      >
        <p class="site-lightbox-info-text m-0 text-center text-[0.88rem] leading-[1.45] text-ink [overflow-wrap:anywhere]" id="site-lightbox-info-text">
          {{ currentDescription }}
        </p>
      </div>

      <div
        ref="barRef"
        class="relative pointer-events-auto inline-flex items-center gap-2 rounded-[var(--radius-popover)] border border-border bg-surface px-2 py-[0.3rem] shadow-[0_8px_24px_rgba(0,0,0,var(--shadow-popover-opacity,0.14))]"
        id="site-lightbox-bar"
        role="toolbar"
        aria-label="Image preview controls"
      >
        <div class="inline-flex items-center gap-[0.15rem]">
          <button
            type="button"
            class="inline-flex size-8 cursor-pointer items-center justify-center border-none bg-transparent p-0 font-inherit text-ink hover:text-accent active:text-accent disabled:cursor-default disabled:opacity-30 focus-visible:rounded-[var(--radius-default)] focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
            id="site-lightbox-prev"
            aria-label="Previous image"
            :disabled="items.length <= 1"
            @click="showAt(index - 1)"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <button
            type="button"
            class="inline-flex size-8 cursor-pointer items-center justify-center border-none bg-transparent p-0 font-inherit text-ink hover:text-accent active:text-accent disabled:cursor-default disabled:opacity-30 focus-visible:rounded-[var(--radius-default)] focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
            id="site-lightbox-next"
            aria-label="Next image"
            :disabled="items.length <= 1"
            @click="showAt(index + 1)"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        </div>

        <span class="h-[18px] w-px bg-border" aria-hidden="true" />

        <div class="inline-flex items-center gap-[0.15rem]">
          <button
            type="button"
            class="inline-flex size-8 cursor-pointer items-center justify-center border-none bg-transparent p-0 font-inherit text-ink hover:text-accent active:text-accent disabled:cursor-default disabled:opacity-30 focus-visible:rounded-[var(--radius-default)] focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
            id="site-lightbox-zoom-out"
            aria-label="Zoom out"
            @click="zoomOut"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>
          <button
            type="button"
            class="inline-flex h-8 min-w-[3.1rem] cursor-pointer items-center justify-center border-none bg-transparent px-1 py-0 font-inherit text-[0.84rem] font-medium text-ink tabular-nums hover:text-accent active:text-accent focus-visible:rounded-[var(--radius-default)] focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
            id="site-lightbox-zoom-reset"
            aria-label="Reset zoom"
            @click="resetZoom"
          >
            {{ Math.round(zoom * 100) }}%
          </button>
          <button
            type="button"
            class="inline-flex size-8 cursor-pointer items-center justify-center border-none bg-transparent p-0 font-inherit text-ink hover:text-accent active:text-accent disabled:cursor-default disabled:opacity-30 focus-visible:rounded-[var(--radius-default)] focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
            id="site-lightbox-zoom-in"
            aria-label="Zoom in"
            @click="zoomIn"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>
        </div>

        <span
          v-show="hasDescription"
          class="h-[18px] w-px bg-border"
          id="site-lightbox-info-divider"
          aria-hidden="true"
        />

        <div
          v-show="hasDescription"
          class="inline-flex items-center gap-[0.15rem]"
          id="site-lightbox-info-group"
        >
          <button
            ref="infoBtnRef"
            type="button"
            class="inline-flex size-8 cursor-pointer items-center justify-center border-none bg-transparent p-0 font-inherit text-ink hover:text-accent active:text-accent aria-expanded:text-accent focus-visible:rounded-[var(--radius-default)] focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
            id="site-lightbox-info"
            aria-label="Image description"
            :aria-expanded="infoOpen ? 'true' : 'false'"
            aria-controls="site-lightbox-info-popover"
            :disabled="!hasDescription"
            @click="infoOpen = !infoOpen && hasDescription"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </svg>
          </button>
        </div>
      </div>
    </div>

    <div class="sr-only" id="site-lightbox-status" aria-live="polite" aria-atomic="true">
      {{ statusText }}
    </div>
  </div>
</template>
