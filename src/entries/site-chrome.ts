import AccountPopover from '@/components/chrome/AccountPopover.vue';
import PersonalizePopover from '@/components/chrome/PersonalizePopover.vue';
import SiteLightbox from '@/components/chrome/SiteLightbox.vue';
import { mountIsland } from '@/lib/mountIsland';

function boot(): void {
  mountIsland('#site-account-root', AccountPopover);
  mountIsland('#site-personalize-root', PersonalizePopover);
  mountIsland('#site-lightbox-root', SiteLightbox);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
