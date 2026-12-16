<script setup lang="ts">
import { computed } from 'vue';
import CdBanner from '@/components/CdBanner.vue';

const props = defineProps<{
  visible: boolean;
  returnPath: string;
}>();

const loginUrl = computed(
  () => `/api/login?next=${encodeURIComponent(window.location.pathname || props.returnPath)}`,
);
</script>

<template>
  <CdBanner v-if="visible" class="pt-session-callout" kind="warning" data-pagefind-ignore>
    <span>Sign in with your College Debt Microsoft account to publish or manage custom audio. </span>
    <a :href="loginUrl" class="pt-btn pt-btn-primary" style="margin-left: 0.5rem">Sign in</a>
  </CdBanner>
</template>
