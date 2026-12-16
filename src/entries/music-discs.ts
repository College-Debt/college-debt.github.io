import { mountIsland } from '@/lib/mountIsland';
import MusicDiscsPage from '@/pages/MusicDiscsPage.vue';

function boot(): void {
  mountIsland('#md-app-root', MusicDiscsPage);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
