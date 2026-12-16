<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { drawDiscPreview } from '@/lib/audio/discPixelArt';

const props = withDefaults(
  defineProps<{
    hexColor: string;
    size?: number;
    ariaLabel?: string;
  }>(),
  {
    size: 64,
    ariaLabel: undefined,
  },
);

const canvasRef = ref<HTMLCanvasElement | null>(null);

function render(): void {
  drawDiscPreview(canvasRef.value, props.hexColor);
}

onMounted(render);
watch(() => props.hexColor, render, { flush: 'post' });
</script>

<template>
  <canvas
    ref="canvasRef"
    class="au-disc-canvas"
    :width="size"
    :height="size"
    :style="{ width: `${size}px`, height: `${size}px` }"
    :aria-label="ariaLabel"
  />
</template>
