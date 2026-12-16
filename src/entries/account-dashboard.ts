import { mountIsland } from '@/lib/mountIsland';
import AccountDashboardPage from '@/pages/AccountDashboardPage.vue';

function boot(): void {
  mountIsland('#acct-app', AccountDashboardPage);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
