import { mountIsland } from '@/lib/mountIsland';
import ProfileRegistrationPage from '@/pages/ProfileRegistrationPage.vue';

function boot(): void {
  mountIsland('#pr-app', ProfileRegistrationPage);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
