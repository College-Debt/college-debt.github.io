<script setup lang="ts">
import { nextTick, ref, useId } from 'vue';

export interface TabItem {
  id: string;
  label: string;
  badge?: number | string | null;
}

const props = withDefaults(
  defineProps<{
    modelValue: string;
    tabs: TabItem[];
    ariaLabel?: string;
  }>(),
  {
    ariaLabel: 'Workspace Tabs',
  },
);

const emit = defineEmits<{
  'update:modelValue': [tabId: string];
}>();

const uid = useId();
const btnRefs = ref<HTMLButtonElement[]>([]);

function tabDomId(id: string): string {
  return `cd-tab-${uid}-${id}`;
}

function panelDomId(id: string): string {
  return `cd-panel-${uid}-${id}`;
}

function selectTab(id: string, focusBtn = false): void {
  emit('update:modelValue', id);
  if (focusBtn) {
    void nextTick(() => {
      const idx = props.tabs.findIndex((t) => t.id === id);
      btnRefs.value[idx]?.focus();
    });
  }
}

function onKeydown(e: KeyboardEvent, idx: number): void {
  const count = props.tabs.length;
  if (count === 0) return;
  let nextIdx = -1;
  if (e.key === 'ArrowRight') nextIdx = (idx + 1) % count;
  else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + count) % count;
  else if (e.key === 'Home') nextIdx = 0;
  else if (e.key === 'End') nextIdx = count - 1;

  if (nextIdx >= 0) {
    e.preventDefault();
    selectTab(props.tabs[nextIdx].id, true);
  }
}
</script>

<template>
  <div>
    <div class="pt-tablist" role="tablist" :aria-label="ariaLabel">
      <button
        v-for="(tab, idx) in tabs"
        :id="tabDomId(tab.id)"
        :key="tab.id"
        ref="btnRefs"
        type="button"
        class="pt-tab-btn"
        :class="{ 'is-active': tab.id === modelValue }"
        role="tab"
        :aria-selected="tab.id === modelValue ? 'true' : 'false'"
        :aria-controls="panelDomId(tab.id)"
        :tabindex="tab.id === modelValue ? 0 : -1"
        @click="selectTab(tab.id)"
        @keydown="onKeydown($event, idx)"
      >
        <span>{{ tab.label }}</span>
        <span
          v-if="tab.badge !== undefined && tab.badge !== null && tab.badge !== 0 && tab.badge !== ''"
          class="pt-tab-badge"
        >
          {{ tab.badge }}
        </span>
      </button>
    </div>

    <template v-for="tab in tabs" :key="tab.id">
      <section
        :id="panelDomId(tab.id)"
        class="pt-panel"
        role="tabpanel"
        :aria-labelledby="tabDomId(tab.id)"
        :hidden="tab.id !== modelValue"
      >
        <slot :name="tab.id" />
      </section>
    </template>
  </div>
</template>
