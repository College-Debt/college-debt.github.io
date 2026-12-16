import { mountIsland } from '@/lib/mountIsland';
import PaintingsStudioPage from '@/pages/PaintingsStudioPage.vue';

function boot(): void {
  mountIsland('#pt-app-root', PaintingsStudioPage);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
