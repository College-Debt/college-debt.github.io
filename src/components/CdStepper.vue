<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    modelValue: number;
    min?: number;
    max?: number;
    step?: number;
    inputStep?: number;
    editable?: boolean;
    fullWidth?: boolean;
    wide?: boolean;
    disabled?: boolean;
    inputId?: string;
    labelId?: string;
    label?: string;
    decrementLabel?: string;
    incrementLabel?: string;
    unitSuffix?: string;
    decimals?: number;
  }>(),
  {
    min: 0,
    max: 100,
    step: 1,
    inputStep: undefined,
    editable: false,
    fullWidth: false,
    wide: false,
    disabled: false,
    inputId: undefined,
    labelId: undefined,
    label: 'Value',
    decrementLabel: 'Decrease value',
    incrementLabel: 'Increase value',
    unitSuffix: '',
    decimals: 0,
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: number];
}>();

function clamp(val: number): number {
  const clamped = Math.max(props.min, Math.min(props.max, val));
  if (props.decimals > 0) {
    return Number(clamped.toFixed(props.decimals));
  }
  return Math.round(clamped);
}

const canDec = computed(() => !props.disabled && props.modelValue > props.min + 1e-6);
const canInc = computed(() => !props.disabled && props.modelValue < props.max - 1e-6);

const displayText = computed(() => {
  const formatted =
    props.decimals > 0 ? props.modelValue.toFixed(props.decimals) : String(props.modelValue);
  return props.unitSuffix ? `${formatted}${props.unitSuffix}` : formatted;
});

function adjust(delta: number): void {
  if (props.disabled) return;
  emit('update:modelValue', clamp(props.modelValue + delta));
}

function onInputLive(e: Event): void {
  const raw = Number((e.target as HTMLInputElement).value);
  if (Number.isFinite(raw)) {
    emit('update:modelValue', clamp(raw));
  }
}

function onInputChange(e: Event): void {
  const input = e.target as HTMLInputElement;
  const raw = Number(input.value);
  const next = Number.isFinite(raw) ? clamp(raw) : props.modelValue;
  emit('update:modelValue', next);
  input.value = props.decimals > 0 ? next.toFixed(props.decimals) : String(next);
}
</script>

<template>
  <div
    class="pt-stepper"
    :class="{
      'au-stepper-full': fullWidth,
      'au-stepper-wide': wide,
    }"
    role="group"
    :aria-labelledby="labelId"
    :aria-label="!labelId ? label : undefined"
  >
    <button
      type="button"
      class="pt-stepper-btn"
      :aria-label="decrementLabel"
      :disabled="!canDec"
      @click="adjust(-step)"
    >
      &minus;
    </button>

    <input
      v-if="editable"
      :id="inputId"
      type="number"
      class="au-stepper-input"
      :value="decimals > 0 ? modelValue.toFixed(decimals) : modelValue"
      :min="min"
      :max="max"
      :step="inputStep ?? step"
      :disabled="disabled"
      :aria-labelledby="labelId"
      :aria-label="!labelId ? label : undefined"
      @input="onInputLive"
      @change="onInputChange"
    >
    <span v-else class="pt-stepper-val">{{ displayText }}</span>

    <button
      type="button"
      class="pt-stepper-btn"
      :aria-label="incrementLabel"
      :disabled="!canInc"
      @click="adjust(step)"
    >
      +
    </button>
  </div>
</template>
