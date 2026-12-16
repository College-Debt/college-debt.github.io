<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    modelValue: number;
    min?: number;
    max?: number;
    step?: number;
    disabled?: boolean;
    inputClass?: string;
    ariaLabel?: string;
  }>(),
  {
    min: 0,
    max: 100,
    step: 1,
    disabled: false,
    inputClass: 'cd-slider',
    ariaLabel: undefined,
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: number];
}>();

const inputRef = ref<HTMLInputElement | null>(null);

function syncTrack(): void {
  window.__cdSliderSync?.(inputRef.value);
}

function onInput(e: Event): void {
  const next = Number((e.target as HTMLInputElement).value);
  if (Number.isFinite(next)) {
    emit('update:modelValue', next);
  }
  syncTrack();
}

onMounted(syncTrack);
watch(() => [props.modelValue, props.min, props.max], syncTrack, { flush: 'post' });
</script>

<template>
  <input
    ref="inputRef"
    type="range"
    :class="inputClass"
    :value="modelValue"
    :min="min"
    :max="max"
    :step="step"
    :disabled="disabled"
    :aria-label="ariaLabel"
    @input="onInput"
  >
</template>
