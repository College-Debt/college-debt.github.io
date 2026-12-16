import { mountIsland } from '@/lib/mountIsland';
import GoatHornsPage from '@/pages/GoatHornsPage.vue';

function boot(): void {
  mountIsland('#gh-app-root', GoatHornsPage);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
