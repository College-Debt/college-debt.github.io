<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    kind?: 'info' | 'success' | 'warning' | 'error';
    variant?: 'account' | 'status';
    title?: string;
    message?: string;
  }>(),
  {
    kind: 'info',
    variant: 'account',
    title: '',
    message: '',
  },
);

const role = computed(() => (props.kind === 'error' ? 'alert' : 'status'));
const baseClass = computed(() =>
  props.variant === 'status'
    ? 'status-banner rounded-[var(--radius-default)] border border-border bg-surface px-4 py-[0.8rem] text-[0.9rem] leading-[1.48] text-ink'
    : 'pt-banner',
);
const kindClass = computed(() => (props.kind ? `is-${props.kind}` : ''));
</script>

<template>
  <div
    :class="[baseClass, kindClass]"
    :role="role"
    aria-live="polite"
  >
    <strong v-if="title" class="mb-[0.15rem] block font-semibold">{{ title }}</strong>
    <slot>{{ message }}</slot>
  </div>
</template>
