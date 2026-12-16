import { mountIsland } from '@/lib/mountIsland';
import StatusPage from '@/pages/StatusPage.vue';

function boot(): void {
  const el = document.getElementById('status-app');
  if (!el) return;

  mountIsland(el, StatusPage, {
    title: el.dataset.title || 'Status',
    description: el.dataset.description || 'Service monitoring for College Debt online servers.',
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
