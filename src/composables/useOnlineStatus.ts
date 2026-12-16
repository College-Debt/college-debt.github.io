import { onMounted, onUnmounted, ref } from 'vue';

function readOfflineState(): boolean {
  if (typeof window !== 'undefined' && window.__cdNet) {
    return window.__cdNet.isOffline();
  }
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/**
 * Reactive online/offline state synchronized with static/js/pwa.js (`collegedebt:netchange`).
 */
export function useOnlineStatus() {
  const isOffline = ref<boolean>(readOfflineState());

  function onNetChange(event: Event) {
    const detail = (event as CustomEvent<{ offline?: boolean }>).detail;
    if (detail && typeof detail.offline === 'boolean') {
      isOffline.value = detail.offline;
      return;
    }
    isOffline.value = readOfflineState();
  }

  onMounted(() => {
    isOffline.value = readOfflineState();
    window.addEventListener('collegedebt:netchange', onNetChange);
    window.addEventListener('online', onNetChange);
    window.addEventListener('offline', onNetChange);
  });

  onUnmounted(() => {
    window.removeEventListener('collegedebt:netchange', onNetChange);
    window.removeEventListener('online', onNetChange);
    window.removeEventListener('offline', onNetChange);
  });

  return { isOffline };
}
