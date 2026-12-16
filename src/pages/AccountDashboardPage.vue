<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import CdBanner from '@/components/CdBanner.vue';
import { useAvatarLoader, fetchAccessIdentity } from '@/composables/useIdentity';
import { useOnlineStatus } from '@/composables/useOnlineStatus';
import { ApiError, apiFetchJson } from '@/lib/api';

interface DashboardSummary {
  email: string;
  name: string;
  isAdmin: boolean;
  isBlocked: boolean;
  javaName: string;
  bedrockGamertag: string;
  paintingsTotal: number;
  paintingsYours: number;
  discsTotal: number;
  discsYours: number;
  hornsTotal: number;
  hornsYours: number;
  audioPackBytes: number;
  audioPackLimitBytes: number;
  audioPackExceeds: boolean;
  ts: number;
}

interface DashboardApiResponse {
  viewer?: {
    email?: string;
    name?: string;
    isAdmin?: boolean;
  };
  profile?: {
    isBlocked?: boolean;
    javaName?: string;
    javaUuid?: string;
    bedrockGamertag?: string;
    bedrockFloodgateUuid?: string;
  };
  paintings?: { total?: number; yours?: number };
  musicDiscs?: { total?: number; yours?: number };
  goatHorns?: { total?: number; yours?: number };
  audioPack?: {
    limitBytes?: number;
    releaseZipBytes?: number;
    sourceAudioBytes?: number;
    exceedsServerLimit?: boolean;
  };
}

const DASHBOARD_CACHE_KEY = 'collegedebt_dashboard_cache';
const LEGACY_DASHBOARD_HINT_KEY = 'collegedebt_dashboard_hint';
const SESSION_HINT_KEY = 'collegedebt_session_hint';
const AUTH_SNAPSHOT_KEY = 'collegedebt_auth_snapshot';
const DASHBOARD_CACHE_TTL_MS = 900000;

const { isOffline } = useOnlineStatus();
const { avatarUrl, loadAvatar } = useAvatarLoader();

const signedOut = ref(false);
const unavailable = ref(false);
const summary = ref<DashboardSummary | null>(null);
const fallbackIdentity = ref<{ name: string; email: string; isAdmin: boolean } | null>(null);

function readDashboardHint(): DashboardSummary | null {
  try {
    try {
      localStorage.removeItem(DASHBOARD_CACHE_KEY);
    } catch {
      // ignore
    }
    const raw =
      sessionStorage.getItem(DASHBOARD_CACHE_KEY) ||
      sessionStorage.getItem(LEGACY_DASHBOARD_HINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DashboardSummary | null;
    if (!parsed || typeof parsed.ts !== 'number') return null;
    const age = Date.now() - parsed.ts;
    if (age < 0 || age >= DASHBOARD_CACHE_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeDashboardHint(next: DashboardSummary): void {
  try {
    sessionStorage.setItem(DASHBOARD_CACHE_KEY, JSON.stringify(next));
    sessionStorage.removeItem(LEGACY_DASHBOARD_HINT_KEY);
    try {
      localStorage.removeItem(DASHBOARD_CACHE_KEY);
    } catch {
      // ignore
    }
    if (next.email) {
      sessionStorage.setItem(
        SESSION_HINT_KEY,
        JSON.stringify({ email: next.email, isAdmin: next.isAdmin, ts: Date.now() }),
      );
      localStorage.setItem(
        AUTH_SNAPSHOT_KEY,
        JSON.stringify({
          authenticated: true,
          email: next.email,
          name: next.name || next.email,
          isAdmin: next.isAdmin,
          ts: Date.now(),
        }),
      );
    }
  } catch {
    // Ignore storage quota errors.
  }
}

function clearDashboardHint(): void {
  if (window.__cdNet?.clearAllAuth) {
    window.__cdNet.clearAllAuth();
    return;
  }
  try {
    localStorage.removeItem(DASHBOARD_CACHE_KEY);
    localStorage.removeItem(AUTH_SNAPSHOT_KEY);
    sessionStorage.removeItem(DASHBOARD_CACHE_KEY);
    sessionStorage.removeItem(LEGACY_DASHBOARD_HINT_KEY);
    sessionStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    // ignore
  }
}

function hydrateInitialFromCache(): boolean {
  const cached = readDashboardHint();
  if (cached) {
    summary.value = cached;
    if (cached.email) void loadAvatar(cached.email);
    return true;
  }

  try {
    const snapRaw = localStorage.getItem(AUTH_SNAPSHOT_KEY);
    if (snapRaw) {
      const snap = JSON.parse(snapRaw) as {
        authenticated?: boolean;
        email?: string;
        name?: string;
        isAdmin?: boolean;
      } | null;
      if (snap?.authenticated && snap.email) {
        fallbackIdentity.value = {
          name: snap.name || snap.email,
          email: snap.email,
          isAdmin: Boolean(snap.isAdmin),
        };
        void loadAvatar(snap.email);
      }
    }
  } catch {
    // ignore
  }
  return false;
}

const displayName = computed(
  () => summary.value?.name || summary.value?.email || fallbackIdentity.value?.name || 'Signed-in Member',
);

const displayEmail = computed(
  () => summary.value?.email || fallbackIdentity.value?.email || 'Checking College Debt session...',
);

const isAdmin = computed(() => summary.value?.isAdmin ?? fallbackIdentity.value?.isAdmin ?? false);

const profileStatus = computed(() => {
  const s = summary.value;
  if (!s) {
    return unavailable.value
      ? { label: 'Unavailable', badgeClass: '' }
      : { label: 'Loading...', badgeClass: '' };
  }
  if (s.isBlocked) return { label: 'Blocked', badgeClass: 'is-blocked' };
  if (s.javaName || s.bedrockGamertag) return { label: 'Whitelisted', badgeClass: 'is-linked' };
  return { label: 'Not linked', badgeClass: '' };
});

const javaSummary = computed(() => {
  if (!summary.value) return unavailable.value ? 'Unable to load' : 'Checking...';
  return summary.value.javaName || 'Not linked';
});

const bedrockSummary = computed(() => {
  if (!summary.value) return unavailable.value ? 'Unable to load' : 'Checking...';
  return summary.value.bedrockGamertag || 'Not linked';
});

function pluralCount(count: number, singular: string, plural: string): string {
  return count === 1 ? `1 ${singular}` : `${count} ${plural}`;
}

function catalogStatus(total: number | undefined, yours: number | undefined, singular: string, plural: string) {
  if (!summary.value) {
    const fallback = unavailable.value ? 'Unable to load' : 'Checking...';
    return {
      badge: unavailable.value ? 'Unavailable' : 'Loading...',
      badgeClass: '',
      yoursText: fallback,
      totalText: fallback,
    };
  }
  const t = Number(total || 0);
  const y = Number(yours || 0);
  return {
    badge: `${t} total`,
    badgeClass: 'is-linked',
    yoursText: pluralCount(y, singular, plural),
    totalText: pluralCount(t, singular, plural),
  };
}

const paintingsInfo = computed(() =>
  catalogStatus(summary.value?.paintingsTotal, summary.value?.paintingsYours, 'painting', 'paintings'),
);
const discsInfo = computed(() =>
  catalogStatus(summary.value?.discsTotal, summary.value?.discsYours, 'disc', 'discs'),
);
const hornsInfo = computed(() =>
  catalogStatus(summary.value?.hornsTotal, summary.value?.hornsYours, 'horn', 'horns'),
);

async function loadDashboard(): Promise<void> {
  const hasCached = hydrateInitialFromCache();
  unavailable.value = false;

  const [identity, dashResult] = await Promise.all([
    fetchAccessIdentity(),
    apiFetchJson<DashboardApiResponse>('/api/account/dashboard')
      .then((data) => ({ ok: true as const, data }))
      .catch((err: unknown) => {
        if (err instanceof ApiError) {
          return {
            ok: false as const,
            unauthorized: err.unauthorized,
            offline: err.offline,
          };
        }
        return { ok: false as const, unauthorized: false, offline: true };
      }),
  ]);

  if (!dashResult.ok) {
    if (dashResult.unauthorized) {
      clearDashboardHint();
      signedOut.value = true;
      return;
    }
    if (!hasCached) {
      unavailable.value = true;
    }
    return;
  }

  signedOut.value = false;
  const data = dashResult.data;
  const viewer = data.viewer || {};
  const profile = data.profile || {};
  const paintings = data.paintings || {};
  const musicDiscs = data.musicDiscs || {};
  const goatHorns = data.goatHorns || {};
  const audioPack = data.audioPack || {};

  const resolvedEmail = (viewer.email || identity.email || '').trim().toLowerCase();
  const resolvedName = identity.name || viewer.name || resolvedEmail || 'Signed-in Member';

  const next: DashboardSummary = {
    email: resolvedEmail,
    name: resolvedName,
    isAdmin: Boolean(viewer.isAdmin),
    isBlocked: Boolean(profile.isBlocked),
    javaName: profile.javaUuid ? profile.javaName || profile.javaUuid : '',
    bedrockGamertag: profile.bedrockFloodgateUuid
      ? profile.bedrockGamertag || profile.bedrockFloodgateUuid
      : '',
    paintingsTotal: Number(paintings.total || 0),
    paintingsYours: Number(paintings.yours || 0),
    discsTotal: Number(musicDiscs.total || 0),
    discsYours: Number(musicDiscs.yours || 0),
    hornsTotal: Number(goatHorns.total || 0),
    hornsYours: Number(goatHorns.yours || 0),
    audioPackBytes: Math.max(
      Number(audioPack.releaseZipBytes || 0),
      Number(audioPack.sourceAudioBytes || 0),
    ),
    audioPackLimitBytes: Number(audioPack.limitBytes || 262144000),
    audioPackExceeds: Boolean(audioPack.exceedsServerLimit),
    ts: Date.now(),
  };

  summary.value = next;
  if (next.email) void loadAvatar(next.email);
  writeDashboardHint(next);
}

function onOfflineDownloadClick(e: MouseEvent): void {
  if (isOffline.value) {
    e.preventDefault();
  }
}

watch(isOffline, (offline) => {
  if (!offline) {
    void loadDashboard();
  }
});

onMounted(() => {
  void loadDashboard();
});
</script>

<template>
  <CdBanner
    v-if="signedOut"
    id="acct-session-callout"
    class="pt-session-callout"
    kind="warning"
    data-pagefind-ignore
  >
    Sign in with your College Debt Microsoft account to view your player dashboard.
    {{ ' ' }}
    <a href="/api/login?next=%2Faccount%2F">Sign in now</a>
  </CdBanner>

  <div v-else class="acct-app" data-pagefind-ignore>
    <CdBanner
      v-if="isOffline"
      kind="warning"
      message="You are offline — My College Debt requires an internet connection."
    />

    <div class="pt-card acct-identity-card" id="acct-identity-card">
      <div class="acct-identity-main">
        <span
          class="site-account-avatar is-signed-in acct-identity-avatar"
          :class="{ 'has-photo': Boolean(avatarUrl) }"
          id="acct-avatar-wrap"
          aria-hidden="true"
        >
          <i class="fa-solid fa-user site-account-avatar-fallback" aria-hidden="true" />
          <img
            v-show="Boolean(avatarUrl)"
            class="site-account-avatar-photo"
            id="acct-avatar-img"
            :src="avatarUrl || undefined"
            alt=""
            width="44"
            height="44"
            decoding="async"
          >
        </span>
        <div class="acct-identity-text">
          <div class="acct-identity-name-row">
            <span class="acct-identity-name" id="acct-member-name">{{ displayName }}</span>
            <span v-if="isAdmin" class="site-account-admin-badge" id="acct-admin-badge">Admin</span>
          </div>
          <div class="acct-identity-email" id="acct-member-email">{{ displayEmail }}</div>
        </div>
      </div>
      <div class="acct-identity-actions">
        <a
          href="https://myaccount.microsoft.com/"
          target="_blank"
          rel="noopener noreferrer"
          class="pt-btn"
        >Manage Microsoft Account &#8599;</a>
      </div>
    </div>

    <div class="pr-grid acct-summary-grid">
      <section class="pt-card pr-card" aria-labelledby="acct-card-profile-heading">
        <div class="pr-card-head">
          <h2 class="pr-card-title" id="acct-card-profile-heading">Profile Registration</h2>
          <span class="pr-badge" :class="profileStatus.badgeClass" id="acct-profile-badge">
            {{ profileStatus.label }}
          </span>
        </div>
        <p class="pr-card-desc">Your whitelisted Minecraft Java and Bedrock username.</p>

        <dl class="pr-meta-dl">
          <div class="pr-meta-row">
            <dt>Java Edition</dt>
            <dd id="acct-java-summary">{{ javaSummary }}</dd>
          </div>
          <div class="pr-meta-row">
            <dt>Bedrock Edition</dt>
            <dd id="acct-bedrock-summary">{{ bedrockSummary }}</dd>
          </div>
        </dl>

        <div class="pr-actions">
          <a href="/account/profile-registration/" class="pt-btn pt-btn-primary">Manage Profile</a>
        </div>
      </section>

      <section class="pt-card pr-card" aria-labelledby="acct-card-paintings-heading">
        <div class="pr-card-head">
          <h2 class="pr-card-title" id="acct-card-paintings-heading">Paintings</h2>
          <span class="pr-badge" :class="paintingsInfo.badgeClass" id="acct-paintings-badge">
            {{ paintingsInfo.badge }}
          </span>
        </div>
        <p class="pr-card-desc">Uploaded custom paintings catalog</p>

        <dl class="pr-meta-dl">
          <div class="pr-meta-row">
            <dt>Your Paintings</dt>
            <dd id="acct-paintings-yours">{{ paintingsInfo.yoursText }}</dd>
          </div>
          <div class="pr-meta-row">
            <dt>Server Catalog</dt>
            <dd id="acct-paintings-total">{{ paintingsInfo.totalText }}</dd>
          </div>
        </dl>

        <div class="pr-actions">
          <a href="/account/paintings/" class="pt-btn pt-btn-primary">Open Editor</a>
        </div>
      </section>

      <section class="pt-card pr-card" aria-labelledby="acct-card-discs-heading">
        <div class="pr-card-head">
          <h2 class="pr-card-title" id="acct-card-discs-heading">Music Discs</h2>
          <span class="pr-badge" :class="discsInfo.badgeClass" id="acct-discs-badge">
            {{ discsInfo.badge }}
          </span>
        </div>
        <p class="pr-card-desc">Uploaded custom music discs for jukebox</p>

        <dl class="pr-meta-dl">
          <div class="pr-meta-row">
            <dt>Your Discs</dt>
            <dd id="acct-discs-yours">{{ discsInfo.yoursText }}</dd>
          </div>
          <div class="pr-meta-row">
            <dt>Server Catalog</dt>
            <dd id="acct-discs-total">{{ discsInfo.totalText }}</dd>
          </div>
        </dl>

        <div class="pr-actions">
          <a href="/account/music-discs/" class="pt-btn pt-btn-primary">Open Editor</a>
        </div>
      </section>

      <section class="pt-card pr-card" aria-labelledby="acct-card-horns-heading">
        <div class="pr-card-head">
          <h2 class="pr-card-title" id="acct-card-horns-heading">Goat Horns</h2>
          <span class="pr-badge" :class="hornsInfo.badgeClass" id="acct-horns-badge">
            {{ hornsInfo.badge }}
          </span>
        </div>
        <p class="pr-card-desc">Added custom goat horn sounds</p>

        <dl class="pr-meta-dl">
          <div class="pr-meta-row">
            <dt>Your Horns</dt>
            <dd id="acct-horns-yours">{{ hornsInfo.yoursText }}</dd>
          </div>
          <div class="pr-meta-row">
            <dt>Server Catalog</dt>
            <dd id="acct-horns-total">{{ hornsInfo.totalText }}</dd>
          </div>
        </dl>

        <div class="pr-actions">
          <a href="/account/goat-horns/" class="pt-btn pt-btn-primary">Open Editor</a>
          <a
            v-if="summary?.audioPackExceeds"
            href="/api/audio-pack/download"
            class="pt-btn"
            :class="{ 'cd-offline-disabled': isOffline }"
            :aria-disabled="isOffline ? 'true' : undefined"
            :title="isOffline ? 'Reconnect to download the Audio Pack.' : undefined"
            id="acct-audio-pack-dl"
            @click="onOfflineDownloadClick"
          >Download Audio Pack</a>
        </div>
      </section>
    </div>
  </div>
</template>
