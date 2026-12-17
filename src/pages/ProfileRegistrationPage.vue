<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import CdBanner from '@/components/CdBanner.vue';
import AdminAccountsTable, {
  type AdminWhitelistAccount,
} from '@/components/account/AdminAccountsTable.vue';
import { useOnlineStatus } from '@/composables/useOnlineStatus';
import { ApiError, apiFetchJson } from '@/lib/api';

interface ProfileViewer {
  email?: string;
  name?: string;
  isAdmin?: boolean;
}

interface PlayerProfile {
  isBlocked?: boolean;
  javaName?: string | null;
  javaUuid?: string | null;
  bedrockGamertag?: string | null;
  bedrockXuid?: string | null;
  bedrockFloodgateUuid?: string | null;
}

interface ProfileApiResponse {
  viewer?: ProfileViewer;
  profile?: PlayerProfile;
}

interface AdminListResponse {
  accounts?: AdminWhitelistAccount[];
}

type BannerState = { kind: 'info' | 'success' | 'warning' | 'error'; message: string } | null;

const PROFILE_API = '/api/profile';
const SESSION_HINT_TTL_MS = 900000;

const { isOffline } = useOnlineStatus();

const signedOut = ref(false);
const signedOutMessage = ref(
  'Sign in with your College Debt Microsoft account to manage your whitelist profile.',
);

const viewer = ref<ProfileViewer | null>(null);
const profile = ref<PlayerProfile | null>(null);
const accounts = ref<AdminWhitelistAccount[]>([]);
const busy = ref(false);

const mainBanner = ref<BannerState>(null);
const adminBanner = ref<BannerState>(null);
const srAnnouncement = ref('');

const javaInputRef = ref<HTMLInputElement | null>(null);
const bedrockInputRef = ref<HTMLInputElement | null>(null);
const javaFieldError = ref('');
const bedrockFieldError = ref('');
const confirmJavaRemove = ref(false);
const confirmBedrockRemove = ref(false);
const javaUsernameInput = ref('');
const bedrockGamertagInput = ref('');

const isBlocked = computed(() => Boolean(profile.value?.isBlocked));
const hasJava = computed(() => Boolean(profile.value?.javaUuid));
const hasBedrock = computed(() => Boolean(profile.value?.bedrockFloodgateUuid));
const isProfileLocked = computed(() => busy.value || isBlocked.value || isOffline.value);

const activeMainBanner = computed<BannerState>(() => {
  if (isBlocked.value) {
    return {
      kind: 'error',
      message:
        'Your account is currently blocked from whitelist registration. Contact a server admin if you believe this is a mistake.',
    };
  }
  if (isOffline.value) {
    return {
      kind: 'warning',
      message: 'You are offline — viewing cached account data. Changes are disabled until reconnected.',
    };
  }
  return mainBanner.value;
});

function offlineProfileTitle(): string | undefined {
  return isOffline.value ? 'Reconnect to update your whitelist profile.' : undefined;
}

function setMainBanner(next: BannerState): void {
  mainBanner.value = next;
  if (next?.message) srAnnouncement.value = next.message;
}

function setAdminBanner(next: BannerState): void {
  adminBanner.value = next;
  if (next?.message) srAnnouncement.value = next.message;
}

function applyProfile(next: PlayerProfile): void {
  profile.value = next;
  if (document.activeElement !== javaInputRef.value) {
    javaUsernameInput.value = next.javaUuid ? next.javaName || '' : '';
  }
  if (document.activeElement !== bedrockInputRef.value) {
    bedrockGamertagInput.value = next.bedrockFloodgateUuid ? next.bedrockGamertag || '' : '';
  }
}

function hasAdminHint(): boolean {
  try {
    if (sessionStorage.getItem('collegedebt_auth_hint') === '0') return false;
    const raw = sessionStorage.getItem('collegedebt_session_hint');
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { ts?: number; isAdmin?: boolean } | null;
    if (!parsed || typeof parsed.ts !== 'number') return false;
    const age = Date.now() - parsed.ts;
    return age >= 0 && age < SESSION_HINT_TTL_MS && parsed.isAdmin === true;
  } catch {
    return false;
  }
}

function handleApiError(err: unknown, fallback: string, target: 'main' | 'admin' = 'main'): void {
  if (err instanceof ApiError && err.unauthorized) {
    signedOutMessage.value = 'Your session has expired or you are not signed in.';
    signedOut.value = true;
    return;
  }
  const msg = err instanceof Error ? err.message : fallback;
  if (target === 'admin') {
    setAdminBanner({ kind: 'error', message: msg });
  } else if (!signedOut.value) {
    setMainBanner({ kind: 'error', message: msg });
  }
}

async function loadAdminData(): Promise<void> {
  if (!viewer.value?.isAdmin) return;
  try {
    const data = await apiFetchJson<AdminListResponse>(`${PROFILE_API}/admin`);
    accounts.value = data.accounts || [];
  } catch (err) {
    handleApiError(err, 'Failed to load admin accounts list.', 'admin');
  }
}

async function loadProfile(): Promise<void> {
  try {
    const data = await apiFetchJson<ProfileApiResponse>(PROFILE_API);
    signedOut.value = false;
    viewer.value = data.viewer || null;
    applyProfile(data.profile || {});
    if (viewer.value?.isAdmin) {
      void loadAdminData();
    }
  } catch (err) {
    handleApiError(err, 'Unable to load registration status.');
  }
}

async function loadInitialProfile(): Promise<void> {
  if (!hasAdminHint()) {
    await loadProfile();
    return;
  }

  try {
    const [profileData, adminData] = await Promise.all([
      apiFetchJson<ProfileApiResponse>(PROFILE_API),
      apiFetchJson<AdminListResponse>(`${PROFILE_API}/admin`).catch(() => null),
    ]);
    signedOut.value = false;
    viewer.value = profileData.viewer || null;
    applyProfile(profileData.profile || {});
    if (viewer.value?.isAdmin) {
      if (adminData && Array.isArray(adminData.accounts)) {
        accounts.value = adminData.accounts;
      } else {
        void loadAdminData();
      }
    }
  } catch (err) {
    handleApiError(err, 'Unable to load registration status.');
  }
}

async function saveFields(payload: Record<string, string | null>, successMsg: string): Promise<void> {
  if (busy.value || isOffline.value) return;
  setMainBanner(null);
  busy.value = true;

  try {
    const data = await apiFetchJson<ProfileApiResponse>(PROFILE_API, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (data.viewer) viewer.value = data.viewer;
    if (data.profile) applyProfile(data.profile);
    setMainBanner({ kind: 'success', message: successMsg });
    if (viewer.value?.isAdmin) {
      void loadAdminData();
    }
  } catch (err) {
    handleApiError(err, 'Failed to save profile.');
  } finally {
    busy.value = false;
  }
}

function submitJava(): void {
  const val = javaUsernameInput.value.trim();
  if (!val) {
    javaFieldError.value = 'Enter a Minecraft Java username or use Remove to clear it.';
    mainBanner.value = null;
    javaInputRef.value?.focus();
    return;
  }
  javaFieldError.value = '';
  void saveFields(
    { javaUsername: val },
    'Minecraft Java username saved. The server whitelist syncs within ~60 seconds.',
  );
}

function askClearJava(): void {
  if (isProfileLocked.value) return;
  confirmJavaRemove.value = true;
  confirmBedrockRemove.value = false;
  void nextTick(() => {
    document.getElementById('pr-java-confirm')?.focus();
  });
}

function cancelClearJava(): void {
  confirmJavaRemove.value = false;
  void nextTick(() => {
    document.getElementById('pr-java-clear')?.focus();
  });
}

function clearJava(): void {
  confirmJavaRemove.value = false;
  void saveFields({ javaUsername: null }, 'Minecraft Java username removed from your profile.');
}

function submitBedrock(): void {
  const val = bedrockGamertagInput.value.trim();
  if (!val) {
    bedrockFieldError.value = 'Enter an Xbox Gamertag or use Remove to clear it.';
    mainBanner.value = null;
    bedrockInputRef.value?.focus();
    return;
  }
  bedrockFieldError.value = '';
  void saveFields(
    { bedrockGamertag: val },
    'Xbox Gamertag saved. Floodgate whitelist entry will sync automatically.',
  );
}

function askClearBedrock(): void {
  if (isProfileLocked.value) return;
  confirmBedrockRemove.value = true;
  confirmJavaRemove.value = false;
  void nextTick(() => {
    document.getElementById('pr-bedrock-confirm')?.focus();
  });
}

function cancelClearBedrock(): void {
  confirmBedrockRemove.value = false;
  void nextTick(() => {
    document.getElementById('pr-bedrock-clear')?.focus();
  });
}

function clearBedrock(): void {
  confirmBedrockRemove.value = false;
  void saveFields({ bedrockGamertag: null }, 'Xbox Gamertag removed from your profile.');
}

watch(javaUsernameInput, () => {
  javaFieldError.value = '';
});

watch(bedrockGamertagInput, () => {
  bedrockFieldError.value = '';
});

function reloadAll(): void {
  void Promise.all([loadProfile(), loadAdminData()]);
}

watch(isOffline, (offline) => {
  if (!offline) {
    mainBanner.value = null;
    adminBanner.value = null;
    void loadInitialProfile();
  } else {
    srAnnouncement.value =
      'You are offline — viewing cached account data. Changes are disabled until reconnected.';
  }
});

onMounted(() => {
  void loadInitialProfile();
});
</script>

<template>
  <CdBanner
    v-if="signedOut"
    id="pr-session-callout"
    class="pt-session-callout"
    kind="warning"
    data-pagefind-ignore
  >
    {{ signedOutMessage }}
    {{ ' ' }}
    <a href="/api/login?next=%2Faccount%2Fprofile-registration%2F">Sign in now</a>
  </CdBanner>

  <div v-else class="pr-app" data-pagefind-ignore>
    <div class="sr-only" id="pr-sr-status" aria-live="polite" aria-atomic="true">
      {{ srAnnouncement }}
    </div>

    <CdBanner
      v-if="activeMainBanner && activeMainBanner.message"
      id="pr-banner"
      :kind="activeMainBanner.kind"
      :message="activeMainBanner.message"
    />

    <div class="pr-grid">
      <section class="pt-card pr-card" aria-labelledby="pr-java-heading">
        <div class="pr-card-head">
          <h2 class="pr-card-title" id="pr-java-heading">Minecraft: Java Edition</h2>
          <span
            class="pr-badge"
            :class="isBlocked ? 'is-blocked' : hasJava ? 'is-linked' : ''"
            id="pr-java-badge"
          >
            {{ isBlocked ? 'Blocked' : hasJava ? 'Registered' : 'Not linked' }}
          </span>
        </div>
        <p class="pr-card-desc">Register one Java username for your College Debt account. Updating it immediately replaces your previous whitelisted Java account (syncs within ~60 seconds).</p>

        <form class="pr-form" id="pr-java-form" novalidate @submit.prevent="submitJava">
          <div class="pr-field">
            <label for="pr-java-input" class="pt-field-label">Java Username</label>
            <input
              ref="javaInputRef"
              v-model="javaUsernameInput"
              type="text"
              id="pr-java-input"
              name="javaUsername"
              class="pt-input"
              :class="{ 'cd-offline-disabled': isOffline }"
              maxlength="16"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              placeholder="e.g. Technoblade"
              :disabled="isProfileLocked"
              :aria-disabled="isOffline ? 'true' : undefined"
              :aria-invalid="javaFieldError ? 'true' : undefined"
              :aria-describedby="javaFieldError ? 'pr-java-error' : undefined"
              :title="offlineProfileTitle()"
            >
            <p v-if="javaFieldError" id="pr-java-error" class="pr-field-error">{{ javaFieldError }}</p>
          </div>

          <dl v-if="hasJava" class="pr-meta-dl" id="pr-java-meta">
            <div class="pr-meta-row">
              <dt>Canonical Username</dt>
              <dd id="pr-java-name-val">{{ profile?.javaName || '' }}</dd>
            </div>
            <div class="pr-meta-row">
              <dt>Mojang UUID</dt>
              <dd><code id="pr-java-uuid-val">{{ profile?.javaUuid || '' }}</code></dd>
            </div>
          </dl>

          <div class="pr-actions">
            <button
              type="submit"
              class="pt-btn pt-btn-primary"
              :class="{ 'cd-offline-disabled': isOffline }"
              id="pr-java-save"
              :disabled="isProfileLocked"
              :aria-disabled="isOffline ? 'true' : undefined"
              :title="offlineProfileTitle()"
            >
              Save Java Username
            </button>
            <button
              v-if="hasJava && !confirmJavaRemove"
              type="button"
              class="pt-btn pt-btn-danger-outline"
              :class="{ 'cd-offline-disabled': isOffline }"
              id="pr-java-clear"
              :disabled="isProfileLocked"
              :aria-disabled="isOffline ? 'true' : undefined"
              :title="offlineProfileTitle()"
              @click="askClearJava"
            >
              Remove
            </button>
          </div>
          <div v-if="hasJava && confirmJavaRemove" class="pt-inline-confirm">
            <p>Remove your Java username from the whitelist?</p>
            <div class="pt-inline-btn-row">
              <button
                type="button"
                id="pr-java-confirm"
                class="pt-btn pt-btn-danger pt-btn-xs"
                :disabled="isProfileLocked"
                @click="clearJava"
              >
                Confirm
              </button>
              <button type="button" class="pt-btn pt-btn-xs" @click="cancelClearJava">
                Cancel
              </button>
            </div>
          </div>
        </form>
      </section>

      <section class="pt-card pr-card" aria-labelledby="pr-bedrock-heading">
        <div class="pr-card-head">
          <h2 class="pr-card-title" id="pr-bedrock-heading">Minecraft: Bedrock Edition</h2>
          <span
            class="pr-badge"
            :class="isBlocked ? 'is-blocked' : hasBedrock ? 'is-linked' : ''"
            id="pr-bedrock-badge"
          >
            {{ isBlocked ? 'Blocked' : hasBedrock ? 'Registered' : 'Not linked' }}
          </span>
        </div>
        <p class="pr-card-desc">Register one Xbox Gamertag for Bedrock Edition crossplay on compatible server.</p>

        <form class="pr-form" id="pr-bedrock-form" novalidate @submit.prevent="submitBedrock">
          <div class="pr-field">
            <label for="pr-bedrock-input" class="pt-field-label">Xbox Gamertag</label>
            <input
              ref="bedrockInputRef"
              v-model="bedrockGamertagInput"
              type="text"
              id="pr-bedrock-input"
              name="bedrockGamertag"
              class="pt-input"
              :class="{ 'cd-offline-disabled': isOffline }"
              maxlength="16"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              placeholder="e.g. stampylongnose"
              :disabled="isProfileLocked"
              :aria-disabled="isOffline ? 'true' : undefined"
              :aria-invalid="bedrockFieldError ? 'true' : undefined"
              :aria-describedby="bedrockFieldError ? 'pr-bedrock-error' : undefined"
              :title="offlineProfileTitle()"
            >
            <p v-if="bedrockFieldError" id="pr-bedrock-error" class="pr-field-error">{{ bedrockFieldError }}</p>
          </div>

          <dl v-if="hasBedrock" class="pr-meta-dl" id="pr-bedrock-meta">
            <div class="pr-meta-row">
              <dt>Xbox Gamertag</dt>
              <dd id="pr-bedrock-tag-val">{{ profile?.bedrockGamertag || '' }}</dd>
            </div>
            <div class="pr-meta-row">
              <dt>Xbox XUID</dt>
              <dd><code id="pr-bedrock-xuid-val">{{ profile?.bedrockXuid || '' }}</code></dd>
            </div>
            <div class="pr-meta-row">
              <dt>Floodgate UUID</dt>
              <dd><code id="pr-bedrock-uuid-val">{{ profile?.bedrockFloodgateUuid || '' }}</code></dd>
            </div>
          </dl>

          <div class="pr-actions">
            <button
              type="submit"
              class="pt-btn pt-btn-primary"
              :class="{ 'cd-offline-disabled': isOffline }"
              id="pr-bedrock-save"
              :disabled="isProfileLocked"
              :aria-disabled="isOffline ? 'true' : undefined"
              :title="offlineProfileTitle()"
            >
              Save Xbox Gamertag
            </button>
            <button
              v-if="hasBedrock && !confirmBedrockRemove"
              type="button"
              class="pt-btn pt-btn-danger-outline"
              :class="{ 'cd-offline-disabled': isOffline }"
              id="pr-bedrock-clear"
              :disabled="isProfileLocked"
              :aria-disabled="isOffline ? 'true' : undefined"
              :title="offlineProfileTitle()"
              @click="askClearBedrock"
            >
              Remove
            </button>
          </div>
          <div v-if="hasBedrock && confirmBedrockRemove" class="pt-inline-confirm">
            <p>Remove your Xbox Gamertag from the whitelist?</p>
            <div class="pt-inline-btn-row">
              <button
                type="button"
                id="pr-bedrock-confirm"
                class="pt-btn pt-btn-danger pt-btn-xs"
                :disabled="isProfileLocked"
                @click="clearBedrock"
              >
                Confirm
              </button>
              <button type="button" class="pt-btn pt-btn-xs" @click="cancelClearBedrock">
                Cancel
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>

    <AdminAccountsTable
      v-if="viewer?.isAdmin"
      :accounts="accounts"
      :is-offline="isOffline"
      :banner="adminBanner"
      @refresh="loadAdminData"
      @reload-all="reloadAll"
      @banner="setAdminBanner"
    />
  </div>
</template>
