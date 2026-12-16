<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import CdBanner from '@/components/CdBanner.vue';
import CdTabs, { type TabItem } from '@/components/CdTabs.vue';
import PaintingEditorCard from '@/components/paintings/PaintingEditorCard.vue';
import PaintingsGallery from '@/components/paintings/PaintingsGallery.vue';
import { useOnlineStatus } from '@/composables/useOnlineStatus';
import {
  blobToBase64,
  canvasToPngBlob,
  cleanTitleFromFilename,
  DEFAULT_AUTHOR,
  formatBytes,
  loadImageFile,
  MAX_BATCH,
  pickInitialBlockSize,
  predictSlugsForStaged,
  renderPaintingToCanvas,
  sanitizeSlug,
  type GalleryPainting,
  type StagedPainting,
} from '@/lib/paintings/cropMath';

const WORKER_BASE = '/api/paintings';
const IDENTITY_URL = '/cdn-cgi/access/get-identity';
const GITHUB_CONTENTS_URL =
  'https://api.github.com/repos/College-Debt/resource-pack/contents/data-pack/data/cdsmp/painting_variant?ref=main';
const GITHUB_RAW_BASE = 'https://raw.githubusercontent.com/College-Debt/resource-pack/main';

type BannerInfo = {
  kind: 'info' | 'success' | 'warning' | 'error';
  message: string;
  publishedList?: Array<{ title: string; author: string; width: number; height: number }>;
  publishedTitle?: string;
} | null;

const { isOffline } = useOnlineStatus();

const activeTab = ref<'studio' | 'gallery'>('studio');
const srAnnouncement = ref('');
const isDragOver = ref(false);
const fileInputRef = ref<HTMLInputElement | null>(null);
const galleryRef = ref<InstanceType<typeof PaintingsGallery> | null>(null);

let nextStagedId = 1;
const staged = ref<StagedPainting[]>([]);
const busy = ref(false);
const publishPhaseLabel = ref('Publish Paintings');

const identity = reactive({
  checked: false,
  authenticated: false,
  email: '',
  name: '',
  isAdmin: false,
  anomalyReason: '',
});

const gallery = reactive({
  loaded: false,
  loading: false,
  readOnlyFallback: false,
  items: [] as GalleryPainting[],
});

const studioBanner = ref<BannerInfo>(null);
const galleryBanner = ref<{ kind: 'info' | 'success' | 'warning' | 'error'; message: string } | null>(null);

function isLocalHost(): boolean {
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
}

const tabs = computed<TabItem[]>(() => [
  { id: 'studio', label: 'Create & Publish', badge: staged.value.length || null },
  { id: 'gallery', label: 'Server Gallery', badge: gallery.items.length || null },
]);

const slugPredictions = computed(() => predictSlugsForStaged(staged.value, gallery.items));

const sessionWarning = computed(() => {
  if (!identity.checked && !identity.anomalyReason) return null;
  if (identity.authenticated && !identity.anomalyReason) return null;
  const msg =
    identity.anomalyReason ||
    (isLocalHost()
      ? 'Local preview mode: Login protection is inactive here, so publishing is unavailable.'
      : 'Your login session could not be verified. Please sign in again before publishing or editing paintings.');
  return {
    message: msg,
    showLogin: !isLocalHost(),
    loginUrl: `/api/login?next=${encodeURIComponent(window.location.pathname || '/account/paintings/')}`,
  };
});

const activeStudioBanner = computed<BannerInfo>(() => {
  if (studioBanner.value) return studioBanner.value;
  if (isOffline.value && staged.value.length > 0) {
    return {
      kind: 'warning',
      message:
        'You are offline — local crop & PNG download remain available, but publishing is disabled until reconnected.',
    };
  }
  return null;
});

function announce(msg: string): void {
  srAnnouncement.value = msg;
}

function broadcastAuthChange(): void {
  try {
    window.dispatchEvent(
      new CustomEvent('collegedebt:authchange', {
        detail: {
          authenticated: identity.authenticated,
          email: identity.email,
          name: identity.name,
          isAdmin: identity.isAdmin,
        },
      }),
    );
  } catch {
    // ignore
  }
}

function markSessionExpired(reason?: string): void {
  identity.checked = true;
  identity.authenticated = false;
  identity.email = '';
  identity.name = '';
  identity.isAdmin = false;
  identity.anomalyReason = reason || 'Your login session expired. Please sign back in.';
  broadcastAuthChange();
}

async function detectSsoIdentity(): Promise<void> {
  try {
    const res = await fetch(IDENTITY_URL, {
      credentials: 'same-origin',
      redirect: 'manual',
      headers: { Accept: 'application/json' },
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && ct.includes('application/json')) {
      const data = (await res.json()) as { email?: string; name?: string } | null;
      if (data && (data.email || data.name)) {
        identity.authenticated = true;
        identity.email = data.email || '';
        identity.name = data.name || (data.email ? data.email.split('@')[0] : '');
        identity.anomalyReason = '';
        broadcastAuthChange();
      }
    } else if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
      identity.anomalyReason = 'Your login session expired. Please sign back in.';
    }
  } catch {
    let restored = false;
    try {
      const snapRaw = localStorage.getItem('collegedebt_auth_snapshot');
      if (snapRaw) {
        const snap = JSON.parse(snapRaw) as {
          authenticated?: boolean;
          email?: string;
          name?: string;
          isAdmin?: boolean;
          ts?: number;
        } | null;
        if (
          snap?.authenticated &&
          typeof snap.ts === 'number' &&
          Date.now() - snap.ts < 604800000
        ) {
          identity.authenticated = true;
          identity.email = snap.email || '';
          identity.name = snap.name || '';
          identity.isAdmin = Boolean(snap.isAdmin);
          identity.anomalyReason = '';
          restored = true;
        }
      }
    } catch {
      // ignore
    }
    if (!restored && !isLocalHost()) {
      identity.anomalyReason =
        'Unable to verify your login session right now. Please refresh the page or check your connection.';
    }
  } finally {
    identity.checked = true;
  }
}

async function addFiles(fileList: FileList | null): Promise<void> {
  studioBanner.value = null;
  const files = Array.from(fileList || []);
  if (!files.length) return;

  const remaining = MAX_BATCH - staged.value.length;
  if (remaining <= 0) {
    studioBanner.value = {
      kind: 'warning',
      message: `Upload limit reached (${MAX_BATCH} paintings). Publish or remove an item before adding more.`,
    };
    announce(`Upload limit of ${MAX_BATCH} paintings reached.`);
    return;
  }

  const toAdd = files.slice(0, remaining);
  const skippedNames: string[] = [];
  let addedCount = 0;

  for (const file of toAdd) {
    if (!file.type || !file.type.startsWith('image/')) {
      if (!/\.(png|jpe?g|webp|gif)$/i.test(file.name)) {
        skippedNames.push(file.name);
        continue;
      }
    }
    const img = await loadImageFile(file);
    if (!img) {
      skippedNames.push(file.name);
      continue;
    }

    const size = pickInitialBlockSize(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const authorDefault = identity.authenticated && identity.name ? identity.name : DEFAULT_AUTHOR;

    staged.value.push({
      id: nextStagedId++,
      filename: file.name,
      title: cleanTitleFromFilename(file.name),
      author: authorDefault,
      img,
      blocksW: size.w,
      blocksH: size.h,
      scale: 4,
      frame: 'dark-oak',
      panX: 0.5,
      panY: 0.5,
      zoom: 1.0,
      pixelArt: false,
    });
    addedCount += 1;
  }

  const warnings: string[] = [];
  if (files.length > remaining) {
    warnings.push(`Only added ${remaining} of ${files.length} files (max ${MAX_BATCH} per upload).`);
  }
  if (skippedNames.length) {
    warnings.push(`Skipped unreadable or unsupported file(s): ${skippedNames.join(', ')}.`);
  }
  if (warnings.length) {
    studioBanner.value = { kind: 'warning', message: warnings.join(' ') };
  }
  if (addedCount > 0) {
    announce(`Added ${addedCount} painting${addedCount === 1 ? '' : 's'}.`);
  }
}

function updateStagedItem(id: number, patch: Partial<StagedPainting>): void {
  const target = staged.value.find((it) => it.id === id);
  if (target) {
    Object.assign(target, patch);
  }
}

function removeStagedItem(id: number, title: string): void {
  staged.value = staged.value.filter((it) => it.id !== id);
  announce(`Removed ${title}.`);
}

function onFileChange(e: Event): void {
  const input = e.target as HTMLInputElement;
  void addFiles(input.files);
  input.value = '';
}

function onDrop(e: DragEvent): void {
  isDragOver.value = false;
  void addFiles(e.dataTransfer?.files || null);
}

async function publishPaintings(): Promise<void> {
  if (busy.value || !staged.value.length || isOffline.value) return;
  studioBanner.value = null;
  busy.value = true;

  try {
    publishPhaseLabel.value = 'Preparing…';
    studioBanner.value = {
      kind: 'info',
      message: `Preparing ${staged.value.length} painting(s)…`,
    };

    const payloadItems = [];
    let totalBytes = 0;

    for (const item of staged.value) {
      const cvs = renderPaintingToCanvas(item);
      const blob = await canvasToPngBlob(cvs);
      if (blob.size > 2 * 1024 * 1024) {
        throw new Error(
          `"${item.title}" image file is too large (${formatBytes(blob.size)}). Try lowering its detail scale.`,
        );
      }
      totalBytes += blob.size;
      const b64 = await blobToBase64(blob);
      payloadItems.push({
        title: (item.title || '').trim() || cleanTitleFromFilename(item.filename),
        author: (item.author || '').trim() || DEFAULT_AUTHOR,
        width: item.blocksW,
        height: item.blocksH,
        scale: item.scale,
        filenameHint: sanitizeSlug(item.title || item.filename),
        pngBase64: b64,
      });
    }

    if (totalBytes > 8 * 1024 * 1024) {
      throw new Error(
        `Total upload size (${formatBytes(totalBytes)}) exceeds 8 MB. Try publishing in two smaller groups.`,
      );
    }

    publishPhaseLabel.value = 'Publishing…';
    studioBanner.value = {
      kind: 'info',
      message: 'Saving your paintings to the server pack…',
    };

    const res = await fetch(WORKER_BASE, {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ items: payloadItems }),
    });

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (
      res.type === 'opaqueredirect' ||
      res.status === 401 ||
      res.status === 403 ||
      (res.redirected && ct.includes('text/html'))
    ) {
      markSessionExpired('Your login session expired. Please sign back in.');
      throw new Error('Your login session expired. Please sign back in.');
    }
    if (res.status === 404 || !ct.includes('application/json')) {
      throw new Error(
        'Publishing is not active yet. You can still download your PNG using the download button on each painting.',
      );
    }

    const result = (await res.json()) as {
      error?: string;
      paintings?: Array<{ title: string; author: string; width: number; height: number }>;
    };
    if (!res.ok) {
      throw new Error(result?.error || `Server error (${res.status})`);
    }

    const committed = Array.isArray(result.paintings) ? result.paintings : [];
    studioBanner.value = {
      kind: 'success',
      publishedTitle: `Published ${committed.length} painting${committed.length === 1 ? '' : 's'}!`,
      message:
        'The server pack is updating, and you can edit or remove them anytime in the Server Gallery.',
      publishedList: committed,
    };
    announce(`Published ${committed.length} paintings.`);

    staged.value = [];
    gallery.loaded = false;
    void loadGallery(true);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to publish paintings.';
    studioBanner.value = { kind: 'error', message: msg };
    announce(`Publish failed: ${msg}`);
  } finally {
    busy.value = false;
    publishPhaseLabel.value = 'Publish Paintings';
  }
}

function componentText(val: unknown, fallback: string): string {
  if (typeof val === 'string') return val;
  if (val && typeof val === 'object' && typeof (val as { text?: string }).text === 'string') {
    return (val as { text: string }).text;
  }
  return fallback || '';
}

async function fetchGalleryFromGitHubFallback(): Promise<GalleryPainting[]> {
  const listRes = await fetch(GITHUB_CONTENTS_URL, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (!listRes.ok) {
    throw new Error(`Could not load paintings (${listRes.status})`);
  }
  const entries = (await listRes.json()) as Array<{ name?: string; download_url?: string }>;
  const jsonFiles = (Array.isArray(entries) ? entries : []).filter(
    (f) => f?.name && /\.json$/i.test(f.name),
  );

  const items = await Promise.all(
    jsonFiles.map(async (entry) => {
      const name = entry.name || '';
      const slug = name.replace(/\.json$/i, '');
      const rawJsonUrl =
        entry.download_url || `${GITHUB_RAW_BASE}/data-pack/data/cdsmp/painting_variant/${name}`;
      const vRes = await fetch(rawJsonUrl);
      const vData = vRes.ok ? ((await vRes.json()) as Record<string, unknown>) : {};
      return {
        slug,
        title: componentText(vData.title, slug),
        author: componentText(vData.author, DEFAULT_AUTHOR),
        width: Number(vData.width) || 1,
        height: Number(vData.height) || 1,
        textureUrl: `${GITHUB_RAW_BASE}/resource-pack/assets/cdsmp/textures/painting/${slug}.png`,
        submittedBy: null,
        canEdit: false,
      };
    }),
  );

  items.sort((a, b) => a.title.localeCompare(b.title));
  return items;
}

async function loadGallery(_silentRefresh: boolean, forceRefresh = false): Promise<void> {
  if (gallery.loading) return;
  gallery.loading = true;
  galleryBanner.value = null;

  try {
    let usedFallback = false;
    let items: GalleryPainting[] = [];

    try {
      const res = await fetch(WORKER_BASE + (forceRefresh ? '?refresh=1' : ''), {
        credentials: 'same-origin',
        redirect: 'manual',
        headers: { Accept: 'application/json' },
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.type === 'opaqueredirect' || res.status === 401) {
        markSessionExpired('Your login session expired. Please sign back in.');
        usedFallback = true;
        items = await fetchGalleryFromGitHubFallback();
      } else if (res.ok && ct.includes('application/json')) {
        const data = (await res.json()) as {
          viewer?: { email?: string; name?: string; isAdmin?: boolean };
          paintings?: GalleryPainting[];
        };
        if (data?.viewer) {
          identity.checked = true;
          identity.authenticated = Boolean(data.viewer.email || data.viewer.name);
          identity.email = data.viewer.email || identity.email;
          if (data.viewer.name) identity.name = data.viewer.name;
          identity.isAdmin = Boolean(data.viewer.isAdmin);
          if (identity.authenticated) identity.anomalyReason = '';
          broadcastAuthChange();
        }
        items = Array.isArray(data.paintings) ? data.paintings : [];
      } else {
        usedFallback = true;
        items = await fetchGalleryFromGitHubFallback();
      }
    } catch {
      usedFallback = true;
      items = await fetchGalleryFromGitHubFallback();
    }

    gallery.items = items;
    gallery.loaded = true;
    gallery.readOnlyFallback = usedFallback;
  } catch (err) {
    galleryBanner.value = {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Unable to load server paintings.',
    };
  } finally {
    gallery.loading = false;
  }
}

async function savePaintingEdit(slug: string, title: string, author: string): Promise<void> {
  galleryBanner.value = null;
  try {
    const res = await fetch(`${WORKER_BASE}/${encodeURIComponent(slug)}`, {
      method: 'PATCH',
      credentials: 'same-origin',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ title, author }),
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.type === 'opaqueredirect' || res.status === 401) {
      markSessionExpired('Your login session expired. Please sign back in.');
      throw new Error('Your login session expired. Please sign back in.');
    }
    if (res.status === 403) {
      const errBody = ct.includes('application/json')
        ? ((await res.json()) as { error?: string })
        : null;
      throw new Error(errBody?.error || 'You do not have permission to edit this painting.');
    }
    if (!res.ok) {
      const bad = ct.includes('application/json')
        ? ((await res.json()) as { error?: string })
        : null;
      throw new Error(bad?.error || `Failed to save changes (${res.status})`);
    }
    galleryRef.value?.clearActionState();
    galleryBanner.value = {
      kind: 'success',
      message: 'Saved changes. The server pack will update shortly.',
    };
    await loadGallery(true);
  } catch (err) {
    galleryRef.value?.resetBusyOnly();
    galleryBanner.value = {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Failed to save changes.',
    };
  }
}

async function deletePainting(slug: string): Promise<void> {
  galleryBanner.value = null;
  try {
    const res = await fetch(`${WORKER_BASE}/${encodeURIComponent(slug)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      redirect: 'manual',
      headers: { Accept: 'application/json' },
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.type === 'opaqueredirect' || res.status === 401) {
      markSessionExpired('Your login session expired. Please sign back in.');
      throw new Error('Your login session expired. Please sign back in.');
    }
    if (res.status === 403) {
      const errBody = ct.includes('application/json')
        ? ((await res.json()) as { error?: string })
        : null;
      throw new Error(errBody?.error || 'You do not have permission to delete this painting.');
    }
    if (!res.ok) {
      const bad = ct.includes('application/json')
        ? ((await res.json()) as { error?: string })
        : null;
      throw new Error(bad?.error || `Failed to delete painting (${res.status})`);
    }
    galleryRef.value?.clearActionState();
    galleryBanner.value = {
      kind: 'success',
      message: 'Painting removed. The server pack will update shortly.',
    };
    await loadGallery(true);
  } catch (err) {
    galleryRef.value?.resetBusyOnly();
    galleryBanner.value = {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Failed to delete painting.',
    };
  }
}

function refreshGallery(): void {
  gallery.loaded = false;
  void loadGallery(false, true);
}

watch(activeTab, (tab) => {
  if (tab === 'gallery' && !gallery.loaded && !gallery.loading) {
    void loadGallery(false);
  }
});

watch(isOffline, (offline) => {
  if (!offline) {
    studioBanner.value = null;
    galleryBanner.value = null;
    void detectSsoIdentity();
    void loadGallery(true);
  }
});

onMounted(() => {
  void detectSsoIdentity();
  void loadGallery(true);
});
</script>

<template>
  <div>
    <CdBanner
      v-if="sessionWarning"
      id="pt-session-callout"
      class="pt-session-callout"
      kind="warning"
      data-pagefind-ignore
    >
      <span class="sr-only">Warning: </span>{{ sessionWarning.message }}
      <template v-if="sessionWarning.showLogin">
        {{ ' ' }}<a :href="sessionWarning.loginUrl">Sign in</a>
      </template>
    </CdBanner>

    <div class="pt-app" data-pagefind-ignore>
      <div class="sr-only" id="pt-sr-status" aria-live="polite" aria-atomic="true">
        {{ srAnnouncement }}
      </div>

      <CdTabs v-model="activeTab" :tabs="tabs" aria-label="Paintings Workspace">
        <template #studio>
          <div
            class="pt-dropzone"
            :class="{ 'is-dragover': isDragOver }"
            id="pt-dropzone"
            tabindex="0"
            role="button"
            aria-label="Upload painting images. Press Enter or Space to browse files, or drag and drop images here."
            @click="fileInputRef?.click()"
            @keydown.enter.prevent="fileInputRef?.click()"
            @keydown.space.prevent="fileInputRef?.click()"
            @dragover.prevent="isDragOver = true"
            @dragleave="isDragOver = false"
            @drop.prevent="onDrop"
          >
            <input
              ref="fileInputRef"
              type="file"
              id="pt-file-input"
              class="pt-file-input"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              tabindex="-1"
              aria-hidden="true"
              @change="onFileChange"
            >
            <div class="pt-dropzone-icon" aria-hidden="true">
              <i class="fa-solid fa-images" aria-hidden="true" />
            </div>
            <p class="pt-dropzone-title">Drop painting images here or <span>browse files</span></p>
            <p class="pt-dropzone-hint">PNG, JPG, WebP, or GIF &middot; Up to 10 paintings per upload &middot; Sizes 1&times;1 to 4&times;4 blocks</p>
          </div>

          <div class="pt-studio-grid" id="pt-studio-grid">
            <PaintingEditorCard
              v-for="(item, idx) in staged"
              :key="item.id"
              :item="item"
              :slug-prediction="slugPredictions[idx]"
              @update="updateStagedItem"
              @remove="removeStagedItem"
              @announce="announce"
            />
          </div>

          <div v-if="staged.length > 0" class="pt-publish-card" id="pt-publish-card">
            <div class="pt-publish-meta">
              <div class="pt-publish-summary" id="pt-publish-summary">
                {{ staged.length }} painting{{ staged.length === 1 ? '' : 's' }} ready to publish
              </div>
              <p class="pt-publish-note">Your paintings will be added to the server pack and appear in-game after the pack updates. You can edit titles, authors, or remove paintings later in the Server Gallery.</p>
            </div>
            <div class="pt-publish-buttons">
              <button
                type="button"
                class="pt-btn pt-btn-sharp"
                :class="{ 'cd-offline-disabled': isOffline }"
                id="pt-publish-btn"
                :disabled="busy || isOffline"
                :aria-disabled="isOffline ? 'true' : undefined"
                :title="isOffline ? 'Reconnect to publish paintings.' : undefined"
                @click="publishPaintings"
              >
                <span>{{ publishPhaseLabel }}</span>
              </button>
            </div>
          </div>

          <CdBanner
            v-if="activeStudioBanner"
            id="pt-studio-banner"
            :kind="activeStudioBanner.kind"
          >
            <template v-if="activeStudioBanner.publishedTitle">
              <strong>{{ activeStudioBanner.publishedTitle }}</strong>{{ ' ' }}
            </template>
            {{ activeStudioBanner.message }}
            <ul
              v-if="activeStudioBanner.publishedList && activeStudioBanner.publishedList.length > 0"
              class="pt-banner-list"
            >
              <li
                v-for="(p, pIdx) in activeStudioBanner.publishedList"
                :key="`${p.title}-${pIdx}`"
              >
                <strong>{{ p.title }}</strong> by {{ p.author }} ({{ p.width }}&times;{{ p.height }})
              </li>
            </ul>
          </CdBanner>
        </template>

        <template #gallery>
          <PaintingsGallery
            ref="galleryRef"
            :items="gallery.items"
            :loading="gallery.loading"
            :loaded="gallery.loaded"
            :read-only-fallback="gallery.readOnlyFallback"
            :is-offline="isOffline"
            :banner="galleryBanner"
            @refresh="refreshGallery"
            @save-edit="savePaintingEdit"
            @delete-item="deletePainting"
            @banner="galleryBanner = $event"
          />
        </template>
      </CdTabs>
    </div>
  </div>
</template>
