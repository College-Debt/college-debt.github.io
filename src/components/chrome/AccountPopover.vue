<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useHeaderPopover } from '@/composables/useHeaderPopover';
import {
  ACCOUNT_LOGOUT_URL,
  buildLoginHref,
  initSiteAuth,
  refreshSessionRole,
  signOutCleanup,
  siteAuthState,
  siteAvatarUrl,
} from '@/composables/useSiteAuth';

const modalRef = ref<HTMLElement | null>(null);
const dialogRef = ref<HTMLElement | null>(null);
const signInLinkRef = ref<HTMLAnchorElement | null>(null);
const dashboardLinkRef = ref<HTMLAnchorElement | null>(null);

const loginHref = ref('/api/login?next=%2F');

const { isOpen, dialogStyle, close } = useHeaderPopover({
  modalKey: 'account',
  triggerSelector: '.site-account-btn',
  modalRef,
  dialogRef,
  getInitialFocusEl: () =>
    siteAuthState.authenticated ? dashboardLinkRef.value : signInLinkRef.value,
  onBeforeOpen: () => {
    loginHref.value = buildLoginHref();
    if (siteAuthState.authenticated) {
      void refreshSessionRole();
    }
  },
});

const displayName = computed(
  () => siteAuthState.name || siteAuthState.email || 'Signed-in Member',
);

const isOffline = computed(
  () => Boolean(siteAuthState.offline || window.__cdNet?.isOffline()),
);

function onDashboardClick(e: MouseEvent): void {
  if (isOffline.value) {
    e.preventDefault();
  }
}

onMounted(() => {
  initSiteAuth();
  loginHref.value = buildLoginHref();
});
</script>

<template>
  <div
    ref="modalRef"
    class="site-account-modal"
    :class="{ 'is-open': isOpen }"
    id="site-account-modal"
    :aria-hidden="isOpen ? 'false' : 'true'"
    role="dialog"
    aria-modal="true"
    aria-label="Account"
  >
    <div class="site-account-backdrop" @click.prevent="close(false, true)" />

    <div
      ref="dialogRef"
      class="site-account-dialog"
      id="site-account-dialog"
      :style="dialogStyle"
    >
      <div v-if="!siteAuthState.authenticated" id="site-account-signed-out">
        <p class="m-0 mb-[0.85rem] text-[0.84rem] leading-[1.48] text-muted">
          For members only, sign in with your College Debt Microsoft account to access My College Debt.
        </p>
        <a
          ref="signInLinkRef"
          class="cd-btn-primary w-full px-[0.9rem] focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
          id="site-account-signin-link"
          :href="loginHref"
        >
          Sign in with Microsoft
        </a>
      </div>

      <div v-else id="site-account-signed-in">
        <div class="flex items-center gap-[0.7rem]">
          <span
            class="site-account-avatar is-signed-in inline-flex size-[38px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent-muted text-accent"
            :class="{ 'has-avatar': Boolean(siteAvatarUrl) }"
            aria-hidden="true"
          >
            <i class="fa-solid fa-user site-account-avatar-fallback text-base leading-none" aria-hidden="true" />
            <img
              v-show="Boolean(siteAvatarUrl)"
              class="site-account-avatar-photo size-full rounded-full object-cover"
              :src="siteAvatarUrl || undefined"
              alt=""
              width="38"
              height="38"
              decoding="async"
            >
          </span>

          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-[0.45rem]">
              <span
                class="text-[0.94rem] font-semibold leading-[1.25] text-ink [overflow-wrap:anywhere]"
                id="site-account-name"
              >
                {{ displayName }}
              </span>
              <span
                v-if="siteAuthState.isAdmin === true"
                class="rounded-[5px] bg-accent-muted px-[0.45rem] py-[0.22rem] text-[0.7rem] font-semibold leading-none text-accent"
                id="site-account-admin-badge"
              >
                Admin
              </span>
              <span
                v-if="isOffline"
                class="rounded-[5px] bg-[#b45309]/15 px-[0.45rem] py-[0.22rem] text-[0.7rem] font-semibold leading-none text-[#b45309] dark:bg-[#f59e0b]/16 dark:text-[#fbbf24]"
                id="site-account-offline-badge"
              >
                Offline
              </span>
            </div>
            <div
              v-if="siteAuthState.email"
              class="mt-[0.16rem] text-[0.78rem] text-muted [overflow-wrap:anywhere]"
              id="site-account-email"
            >
              {{ siteAuthState.email }}
            </div>
          </div>
        </div>

        <div class="my-[var(--popover-inset)] h-px bg-border opacity-65" />

        <div class="flex flex-col gap-[0.2rem]">
          <a
            ref="dashboardLinkRef"
            class="site-account-link-item flex items-center justify-between gap-[0.65rem] rounded-[6px] border-none bg-transparent px-[0.65rem] py-[0.42rem] text-[0.92rem] font-normal leading-[1.35] text-ink no-underline transition-colors duration-150 hover:bg-black/4 active:bg-black/4 dark:hover:bg-white/5 dark:active:bg-white/5 dark:hover:text-white dark:active:text-white focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 box-border"
            :class="{ 'cd-offline-disabled': isOffline }"
            id="site-account-dashboard-link"
            href="/account/"
            :aria-disabled="isOffline ? 'true' : undefined"
            :tabindex="isOffline ? -1 : undefined"
            :title="isOffline ? 'My College Debt requires an internet connection.' : undefined"
            @click="onDashboardClick"
          >
            <span class="inline-flex min-w-0 items-center gap-[0.65rem]">
              <i class="fa-solid fa-wrench site-account-link-icon inline-flex w-4 shrink-0 items-center justify-center text-center text-[0.88rem] leading-none text-muted" aria-hidden="true" />
              <span>My College Debt</span>
            </span>
          </a>

          <a
            class="site-account-link-item flex items-center justify-between gap-[0.65rem] rounded-[6px] border-none bg-transparent px-[0.65rem] py-[0.42rem] text-[0.92rem] font-normal leading-[1.35] text-ink no-underline transition-colors duration-150 hover:bg-black/4 active:bg-black/4 dark:hover:bg-white/5 dark:active:bg-white/5 dark:hover:text-white dark:active:text-white focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 box-border"
            href="https://myaccount.microsoft.com/"
            target="_blank"
            rel="noopener noreferrer"
          >
            <span class="inline-flex min-w-0 items-center gap-[0.65rem]">
              <i class="fa-brands fa-microsoft site-account-link-icon inline-flex w-4 shrink-0 items-center justify-center text-center text-[0.88rem] leading-none text-muted" aria-hidden="true" />
              <span>Manage Account</span>
            </span>
            <span class="shrink-0 text-[0.95rem] leading-none text-muted" aria-hidden="true">&#8599;</span>
          </a>
        </div>

        <div class="my-[var(--popover-inset)] h-px bg-border opacity-65" />

        <div class="flex flex-col gap-[0.2rem]">
          <a
            class="site-account-link-item flex items-center justify-between gap-[0.65rem] rounded-[6px] border-none bg-transparent px-[0.65rem] py-[0.42rem] text-[0.92rem] font-normal leading-[1.35] text-ink no-underline transition-colors duration-150 hover:bg-black/4 active:bg-black/4 dark:hover:bg-white/5 dark:active:bg-white/5 dark:hover:text-white dark:active:text-white focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 box-border"
            id="site-account-signout-link"
            :href="ACCOUNT_LOGOUT_URL"
            @click="signOutCleanup"
          >
            <span class="inline-flex min-w-0 items-center gap-[0.65rem]">
              <i class="fa-solid fa-right-from-bracket site-account-link-icon inline-flex w-4 shrink-0 items-center justify-center text-center text-[0.88rem] leading-none text-muted" aria-hidden="true" />
              <span>Sign out</span>
            </span>
          </a>
        </div>
      </div>
    </div>
  </div>
</template>
