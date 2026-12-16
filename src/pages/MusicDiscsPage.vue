<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import CdBanner from '@/components/CdBanner.vue';
import CdDropdown, { type DropdownOption } from '@/components/CdDropdown.vue';
import CdStepper from '@/components/CdStepper.vue';
import CdTabs, { type TabItem } from '@/components/CdTabs.vue';
import AudioPackBanner from '@/components/audio/AudioPackBanner.vue';
import AudioSessionBanner from '@/components/audio/AudioSessionBanner.vue';
import AudioWaveformEditor from '@/components/audio/AudioWaveformEditor.vue';
import DiscPreviewCanvas from '@/components/audio/DiscPreviewCanvas.vue';
import { useAudioEditor } from '@/composables/useAudioEditor';
import { useAudioSession } from '@/composables/useAudioSession';
import { useOnlineStatus } from '@/composables/useOnlineStatus';
import {
  generateRandomPresets,
  getSiteAccentHex,
  intToHex,
  isLightHex,
  normalizeHex,
} from '@/lib/audio/discPixelArt';
import {
  formatBytes,
  formatDuration,
  readPackCache,
  resetInlineAudioPlayers,
  setSystemMediaMetadata,
  writePackCache,
  type PackStatus,
} from '@/lib/audio/format';

interface MusicDiscItem {
  slug: string;
  title: string;
  artist?: string;
  durationSeconds: number;
  audioBytes: number;
  comparatorOutput: number;
  discColor: number;
  submittedBy?: string;
  canEdit?: boolean;
  audioUrl: string;
}

const { isOffline } = useOnlineStatus();
const { identity, checkIdentity } = useAudioSession();

const editor = useAudioEditor({
  maxSeconds: 360,
  maxBytes: 10485760,
  trimStep: 1.0,
  seekStep: 5.0,
  mediaAlbum: 'College Debt SMP · Music Discs',
  forceMono: false,
  vbrQuality: 3.0,
});

const activeTab = ref<'studio' | 'library'>('studio');
const srAnnouncement = ref('');
const isDragOver = ref(false);
const fileInputRef = ref<HTMLInputElement | null>(null);
const libraryGridRef = ref<HTMLElement | null>(null);

const discs = ref<MusicDiscItem[]>([]);
const limits = reactive({
  discMaxBytes: 10485760,
  discMaxSeconds: 360,
  packLimitBytes: 262144000,
});
const packStatus = ref<PackStatus | null>(null);

const titleInput = ref('');
const artistInput = ref('');
const comparatorOutput = ref(15);
const busy = ref(false);

const randomPresets = ref<string[]>(generateRandomPresets(9));
const selectedColor = ref(randomPresets.value[0]);
const customColor = ref(getSiteAccentHex());
const customColorEdited = ref(false);
const colorSource = ref<'preset' | 'custom' | 'hex'>('preset');
const colorHexInput = ref(selectedColor.value);

const librarySearch = ref('');
const filterMode = ref<'all' | 'mine'>('all');
const editingSlug = ref<string | null>(null);
const confirmDeleteSlug = ref<string | null>(null);
const editForm = reactive({
  title: '',
  artist: '',
  comparatorOutput: 15,
  discColor: '#55ff55',
});
const editSaving = ref(false);
const deleteBusy = ref(false);

const studioBanner = ref<{ kind: 'info' | 'success' | 'warning' | 'error'; message: string } | null>(
  null,
);
const libraryBanner = ref<{ kind: 'info' | 'success' | 'warning' | 'error'; message: string } | null>(
  null,
);

const filterOptions: DropdownOption<'all' | 'mine'>[] = [
  { value: 'all', label: 'All discs' },
  { value: 'mine', label: 'My discs' },
];

const tabs = computed<TabItem[]>(() => [
  { id: 'studio', label: 'Create & Publish' },
  { id: 'library', label: 'Server Library', badge: discs.value.length || null },
]);

const dropzoneHint = computed(
  () =>
    `MP3, WAV, OGG, M4A, or FLAC · Up to ${formatDuration(limits.discMaxSeconds)} (${formatBytes(limits.discMaxBytes)} .ogg max) · Encoded to Ogg Vorbis in your browser`,
);

const publishSummary = computed(() => {
  const title = titleInput.value.trim() || 'Untitled Disc';
  if (!editor.hasAudio.value) return 'Ready to publish';
  return `${title} (${formatDuration(editor.trimDuration.value)}) ready to publish`;
});

const publishDisabled = computed(
  () => !editor.hasAudio.value || editor.overLimit.value || busy.value || isOffline.value,
);

const activeStudioBanner = computed(() => {
  if (studioBanner.value) return studioBanner.value;
  if (isOffline.value) {
    return {
      kind: 'warning' as const,
      message:
        'You are offline — local trimming & preview work, but publishing is disabled until reconnected.',
    };
  }
  return null;
});

const activeLibraryBanner = computed(() => {
  if (libraryBanner.value) return libraryBanner.value;
  if (isOffline.value) {
    return {
      kind: 'warning' as const,
      message: 'You are offline — showing cached music discs in read-only mode.',
    };
  }
  return null;
});

const isCustomSwatchActive = computed(
  () =>
    colorSource.value === 'custom' ||
    (colorSource.value !== 'preset' && !randomPresets.value.includes(selectedColor.value)),
);

const filteredDiscs = computed(() => {
  const q = librarySearch.value.trim().toLowerCase();
  return discs.value.filter((d) => {
    if (filterMode.value === 'mine' && d.submittedBy !== identity.value.email) return false;
    if (!q) return true;
    return (
      (d.title || '').toLowerCase().includes(q) ||
      (d.artist || '').toLowerCase().includes(q) ||
      (d.submittedBy || '').toLowerCase().includes(q)
    );
  });
});

function selectDiscColor(hex: string, source: 'preset' | 'custom' | 'hex'): void {
  const normalized = normalizeHex(hex, selectedColor.value);
  selectedColor.value = normalized;
  colorHexInput.value = normalized;

  const matchedPreset = source !== 'custom' && randomPresets.value.includes(normalized);
  if (source === 'custom' || (!matchedPreset && source !== 'preset')) {
    colorSource.value = 'custom';
    customColor.value = normalized;
    customColorEdited.value = true;
  } else {
    colorSource.value = 'preset';
  }
}

function shufflePresets(): void {
  randomPresets.value = generateRandomPresets(9);
  selectDiscColor(randomPresets.value[0], 'preset');
}

function commitHexInput(): void {
  selectDiscColor(colorHexInput.value, 'hex');
}

function applyLimitsAndPack(
  data: { limits?: Record<string, number> | null; packStatus?: PackStatus },
  opts?: { skipCacheWrite?: boolean },
): void {
  if (data.limits) {
    limits.discMaxBytes = Number(data.limits.discMaxBytes) || 10485760;
    limits.discMaxSeconds = Number(data.limits.discMaxSeconds) || 360;
    limits.packLimitBytes = Number(data.limits.packLimitBytes) || 262144000;
    editor.setLimits({
      maxSeconds: limits.discMaxSeconds,
      maxBytes: limits.discMaxBytes,
    });
  }
  if (data.packStatus) {
    packStatus.value = data.packStatus;
    if (!opts?.skipCacheWrite) {
      writePackCache(data);
    }
  }
}

function syncMediaMeta(): void {
  editor.setMetadata({
    title: titleInput.value,
    artist: artistInput.value,
    album: 'College Debt SMP · Music Discs',
  });
}

async function handleFileSelect(file: File | undefined | null): Promise<void> {
  if (!file) return;
  studioBanner.value = { kind: 'info', message: 'Decoding audio in your browser...' };
  try {
    await editor.loadFile(file);
    const baseName = (file.name || 'custom_disc')
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    titleInput.value = baseName.slice(0, 64);
    artistInput.value = (identity.value.name || '').slice(0, 64);
    syncMediaMeta();
    studioBanner.value = null;
    srAnnouncement.value = `Loaded ${file.name} for editing.`;
    await nextTick();
    window.requestAnimationFrame(() => editor.drawWaveform());
  } catch (err) {
    studioBanner.value = {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Could not decode that audio file.',
    };
  }
}

function onFileChange(e: Event): void {
  const input = e.target as HTMLInputElement;
  void handleFileSelect(input.files?.[0]);
  input.value = '';
}

function onDrop(e: DragEvent): void {
  isDragOver.value = false;
  void handleFileSelect(e.dataTransfer?.files?.[0]);
}

async function publishDisc(): Promise<void> {
  if (busy.value || isOffline.value) return;
  if (!identity.value.authenticated) {
    studioBanner.value = {
      kind: 'warning',
      message: 'Please sign in first before publishing a music disc.',
    };
    return;
  }

  const title = titleInput.value.trim();
  const artist = artistInput.value.trim();
  if (!title) {
    studioBanner.value = { kind: 'error', message: 'Enter a track title before publishing.' };
    return;
  }

  busy.value = true;
  editor.stopPlayback();

  try {
    const encoded = await editor.exportOggBlob((msg) => {
      studioBanner.value = { kind: 'info', message: msg };
    });

    studioBanner.value = { kind: 'info', message: 'Uploading Ogg Vorbis track to server packs...' };
    const form = new FormData();
    form.append('audio', new File([encoded.blob], `${title}.ogg`, { type: 'audio/ogg' }));
    form.append(
      'metadata',
      JSON.stringify({
        title,
        artist,
        comparatorOutput: comparatorOutput.value,
        discColor: selectedColor.value,
        filenameHint: title,
      }),
    );

    const res = await fetch('/api/music-discs', {
      method: 'POST',
      credentials: 'same-origin',
      body: form,
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      disc?: MusicDiscItem;
      limits?: Record<string, number>;
      packStatus?: PackStatus;
    };
    if (!res.ok) {
      throw new Error(body.error || 'Failed to publish music disc.');
    }

    applyLimitsAndPack(body);
    if (body.disc) {
      discs.value.unshift(body.disc);
    }
    studioBanner.value = {
      kind: 'success',
      message: `Published "${title}" (${formatDuration(encoded.durationSeconds)}). Both pack releases have been triggered and will apply in-game after the next server restart.`,
    };
    srAnnouncement.value = `Published music disc ${title}`;
  } catch (err) {
    studioBanner.value = {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Publish failed.',
    };
  } finally {
    busy.value = false;
  }
}

async function loadDiscs(refresh: boolean): Promise<void> {
  try {
    const res = await fetch(`/api/music-discs${refresh ? '?refresh=1' : ''}`, {
      credentials: 'same-origin',
      redirect: 'manual',
    });
    if (res.type === 'opaqueredirect' || res.status === 401) return;
    if (!res.ok) throw new Error('Failed to load music discs.');
    const data = (await res.json()) as {
      discs?: MusicDiscItem[];
      limits?: Record<string, number>;
      packStatus?: PackStatus;
    };
    applyLimitsAndPack(data);
    discs.value = Array.isArray(data.discs) ? data.discs : [];
    libraryBanner.value = null;
  } catch (err) {
    if (!isOffline.value) {
      libraryBanner.value = {
        kind: 'error',
        message: err instanceof Error ? err.message : 'Failed to load server discs.',
      };
    }
  }
}

function onInlinePlay(disc: MusicDiscItem, e: Event): void {
  editor.stopPlayback();
  resetInlineAudioPlayers(libraryGridRef.value, e.target as HTMLAudioElement | null);
  setSystemMediaMetadata({
    title: disc.title,
    artist: disc.artist || 'College Debt SMP',
    album: 'College Debt SMP · Music Discs',
  });
}

function startEdit(disc: MusicDiscItem): void {
  confirmDeleteSlug.value = null;
  editingSlug.value = disc.slug;
  editForm.title = disc.title;
  editForm.artist = disc.artist || '';
  editForm.comparatorOutput = disc.comparatorOutput;
  editForm.discColor = intToHex(disc.discColor);
}

async function saveEdit(disc: MusicDiscItem): Promise<void> {
  if (editSaving.value || isOffline.value) return;
  editSaving.value = true;
  try {
    const res = await fetch(`/api/music-discs/${encodeURIComponent(disc.slug)}`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: editForm.title.trim(),
        artist: editForm.artist.trim(),
        comparatorOutput: editForm.comparatorOutput,
        discColor: editForm.discColor,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      disc?: MusicDiscItem;
    };
    if (!res.ok) throw new Error(body.error || 'Update failed.');
    if (body.disc) {
      discs.value = discs.value.map((item) => (item.slug === disc.slug ? body.disc! : item));
    }
    editingSlug.value = null;
    libraryBanner.value = { kind: 'success', message: `Updated "${editForm.title.trim()}".` };
  } catch (err) {
    libraryBanner.value = {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Could not update disc.',
    };
  } finally {
    editSaving.value = false;
  }
}

async function confirmDelete(disc: MusicDiscItem): Promise<void> {
  if (deleteBusy.value || isOffline.value) return;
  deleteBusy.value = true;
  try {
    const res = await fetch(`/api/music-discs/${encodeURIComponent(disc.slug)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      limits?: Record<string, number>;
      packStatus?: PackStatus;
    };
    if (!res.ok) throw new Error(body.error || 'Delete failed.');
    applyLimitsAndPack(body);
    discs.value = discs.value.filter((item) => item.slug !== disc.slug);
    confirmDeleteSlug.value = null;
    libraryBanner.value = { kind: 'success', message: `Removed "${disc.title}".` };
  } catch (err) {
    libraryBanner.value = {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Delete failed.',
    };
  } finally {
    deleteBusy.value = false;
  }
}

let accentObserver: MutationObserver | null = null;
let darkMq: MediaQueryList | null = null;

function syncAccentSwatch(): void {
  if (!customColorEdited.value) {
    customColor.value = getSiteAccentHex();
  }
}

watch(activeTab, (tab) => {
  if (tab === 'studio') {
    window.requestAnimationFrame(() => editor.drawWaveform());
  }
});

watch(isOffline, (offline) => {
  if (!offline) {
    studioBanner.value = null;
    libraryBanner.value = null;
    void loadDiscs(false);
  }
});

onMounted(async () => {
  const cachedPack = readPackCache();
  if (cachedPack) {
    applyLimitsAndPack(cachedPack, { skipCacheWrite: true });
  }

  if (typeof MutationObserver === 'function') {
    accentObserver = new MutationObserver(syncAccentSwatch);
    accentObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-accent', 'data-theme'],
    });
  }
  if (window.matchMedia) {
    darkMq = window.matchMedia('(prefers-color-scheme: dark)');
    darkMq.addEventListener?.('change', syncAccentSwatch);
  }

  let authHint = '';
  try {
    authHint = sessionStorage.getItem('collegedebt_auth_hint') || '';
    if (!authHint && localStorage.getItem('collegedebt_auth_snapshot')) {
      authHint = '1';
    }
  } catch {
    // ignore
  }

  const tasks: [ReturnType<typeof checkIdentity>, Promise<void>?] = [checkIdentity()];
  if (authHint !== '0') {
    tasks.push(loadDiscs(false));
  }
  const [resolvedId] = await Promise.all(tasks);
  if (resolvedId.authenticated && authHint === '0') {
    await loadDiscs(false);
  }
});

onUnmounted(() => {
  accentObserver?.disconnect();
  darkMq?.removeEventListener?.('change', syncAccentSwatch);
});
</script>

<template>
  <div>
    <AudioSessionBanner
      :visible="identity.checked && !identity.authenticated"
      return-path="/account/music-discs/"
    />

    <AudioPackBanner v-if="packStatus" :pack-status="packStatus" />

    <div class="pt-app" data-pagefind-ignore>
      <div class="sr-only" id="md-sr-status" aria-live="polite" aria-atomic="true">
        {{ srAnnouncement }}
      </div>

      <CdTabs v-model="activeTab" :tabs="tabs" aria-label="Music Discs Workspace">
        <template #studio>
          <div
            class="pt-dropzone"
            :class="{ 'is-dragover': isDragOver }"
            id="md-dropzone"
            tabindex="0"
            role="button"
            aria-label="Upload an audio file for a music disc. Press Enter or Space to browse files, or drag and drop an audio file here."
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
              id="md-file-input"
              class="pt-file-input"
              accept="audio/*,.ogg,.mp3,.wav,.m4a,.flac,.webm"
              tabindex="-1"
              aria-hidden="true"
              @change="onFileChange"
            >
            <div class="pt-dropzone-icon" aria-hidden="true">
              <i class="fa-solid fa-compact-disc" aria-hidden="true" />
            </div>
            <p class="pt-dropzone-title">Drop an audio file here or <span>browse files</span></p>
            <p class="pt-dropzone-hint" id="md-dropzone-hint">{{ dropzoneHint }}</p>
          </div>

          <div v-show="editor.hasAudio.value" class="au-studio-layout" id="md-editor-layout">
            <AudioWaveformEditor :editor="editor" prefix="md" />

            <form class="pt-card au-panel-card" id="md-publish-form" novalidate @submit.prevent>
              <h2 class="au-section-title">Music Disc Details</h2>
              <div class="au-controls-stack" style="margin-top: 0; padding-top: 0; border-top: 0">
                <div class="au-field">
                  <label for="md-title-input">Track Title</label>
                  <input
                    v-model="titleInput"
                    type="text"
                    id="md-title-input"
                    class="pt-input"
                    maxlength="64"
                    required
                    placeholder="e.g. Sweden"
                    @input="syncMediaMeta"
                  >
                </div>

                <div class="au-field">
                  <label for="md-artist-input">Artist</label>
                  <input
                    v-model="artistInput"
                    type="text"
                    id="md-artist-input"
                    class="pt-input"
                    maxlength="64"
                    placeholder="e.g. C418"
                    @input="syncMediaMeta"
                  >
                </div>

                <div class="au-field">
                  <span class="au-field-label" id="md-comparator-label">Redstone Comparator Output (0&ndash;15)</span>
                  <CdStepper
                    v-model="comparatorOutput"
                    :min="0"
                    :max="15"
                    :step="1"
                    :decimals="0"
                    label-id="md-comparator-label"
                    label="Redstone Comparator Output"
                  />
                </div>

                <div class="au-field">
                  <span class="au-field-label">Disc Center Label Color</span>
                  <div class="au-disc-section">
                    <div class="au-disc-visual-box">
                      <DiscPreviewCanvas
                        :hex-color="selectedColor"
                        :size="64"
                        aria-label="Music disc pixel preview"
                      />
                    </div>

                    <div class="au-swatch-grid" id="md-swatch-grid">
                      <button
                        v-for="(hex, idx) in randomPresets"
                        :key="`${hex}-${idx}`"
                        type="button"
                        class="au-swatch-btn"
                        :class="{ 'is-active': !isCustomSwatchActive && hex === selectedColor }"
                        :style="{ backgroundColor: hex }"
                        :title="`Preset ${idx + 1} (${hex})`"
                        :aria-label="`Preset color ${idx + 1} (${hex})`"
                        @click="selectDiscColor(hex, 'preset')"
                      />

                      <label
                        class="au-picker-swatch"
                        :class="{
                          'is-active': isCustomSwatchActive,
                          'is-light-bg': isLightHex(customColor),
                        }"
                        :style="{ backgroundColor: customColor }"
                        id="md-picker-swatch"
                        title="Pick a custom color"
                      >
                        <svg
                          class="au-picker-swatch-icon"
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
                          <circle cx="13.5" cy="6.5" r="1.1" fill="currentColor" stroke="none" />
                          <circle cx="17.5" cy="10.5" r="1.1" fill="currentColor" stroke="none" />
                          <circle cx="8.5" cy="7.5" r="1.1" fill="currentColor" stroke="none" />
                          <circle cx="6.5" cy="12.5" r="1.1" fill="currentColor" stroke="none" />
                        </svg>
                        <input
                          type="color"
                          id="md-color-picker"
                          class="au-color-input"
                          :value="customColor"
                          aria-label="Pick a custom disc center color"
                          @input="selectDiscColor(($event.target as HTMLInputElement).value, 'custom')"
                          @change="selectDiscColor(($event.target as HTMLInputElement).value, 'custom')"
                        >
                      </label>
                    </div>

                    <div class="au-color-row">
                      <input
                        v-model="colorHexInput"
                        type="text"
                        id="md-color-hex"
                        class="pt-input"
                        maxlength="7"
                        aria-label="Hex color code"
                        style="max-width: 7rem"
                        @change="commitHexInput"
                        @keydown.enter.prevent="commitHexInput"
                      >
                      <button
                        type="button"
                        class="pt-btn"
                        id="md-shuffle-colors"
                        title="Generate 9 new preset colors"
                        @click="shufflePresets"
                      >
                        Shuffle
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </form>
          </div>

          <div v-if="editor.hasAudio.value" class="pt-publish-card" id="md-publish-card">
            <div class="pt-publish-meta">
              <div class="pt-publish-summary" id="md-publish-summary">{{ publishSummary }}</div>
              <p class="pt-publish-note">Your music disc will be added to the server audio and resource packs, craftable in-game by putting any music disc in a Stonecutter. Edit title, artist, or color later in the Server Library.</p>
            </div>
            <div class="pt-publish-buttons">
              <button
                type="button"
                class="pt-btn pt-btn-sharp"
                :class="{ 'cd-offline-disabled': isOffline }"
                id="md-publish-btn"
                :disabled="publishDisabled"
                :aria-disabled="isOffline ? 'true' : undefined"
                :title="isOffline ? 'Reconnect to publish music discs.' : undefined"
                @click="publishDisc"
              >
                <span>Publish Music Disc</span>
              </button>
            </div>
          </div>

          <CdBanner
            v-if="activeStudioBanner && activeStudioBanner.message"
            id="md-studio-banner"
            :kind="activeStudioBanner.kind"
            :message="activeStudioBanner.message"
          />
        </template>

        <template #library>
          <div class="pt-gallery-toolbar">
            <div class="pt-gallery-search-wrap">
              <label for="md-library-search" class="sr-only">Search music discs</label>
              <input
                v-model="librarySearch"
                type="search"
                id="md-library-search"
                class="pt-input"
                placeholder="Search by title, artist, or uploader..."
              >
            </div>
            <div class="pt-gallery-filter-wrap">
              <span id="md-library-filter-label" class="sr-only">Filter ownership</span>
              <CdDropdown
                v-model="filterMode"
                :options="filterOptions"
                labelled-by="md-library-filter-label"
              />
            </div>
            <button
              type="button"
              class="pt-btn"
              :class="{ 'cd-offline-disabled': isOffline }"
              id="md-library-refresh"
              :disabled="isOffline"
              :aria-disabled="isOffline ? 'true' : undefined"
              :title="isOffline ? 'Reconnect to refresh from GitHub.' : undefined"
              @click="loadDiscs(true)"
            >
              Refresh
            </button>
          </div>

          <CdBanner
            v-if="activeLibraryBanner && activeLibraryBanner.message"
            id="md-library-banner"
            :kind="activeLibraryBanner.kind"
            :message="activeLibraryBanner.message"
          />

          <div ref="libraryGridRef" class="au-library-list" id="md-library-grid">
            <p v-if="filteredDiscs.length === 0" class="au-field-hint">
              {{ discs.length === 0 ? 'No custom music discs published yet.' : 'No music discs match your filter.' }}
            </p>

            <article v-for="disc in filteredDiscs" v-else :key="disc.slug" class="pt-card au-lib-card">
              <div class="au-lib-head">
                <DiscPreviewCanvas :hex-color="intToHex(disc.discColor)" :size="48" />
                <div class="au-lib-title-wrap">
                  <h3 class="au-lib-title">{{ disc.title }}</h3>
                  <p class="au-lib-sub">
                    {{ disc.artist || 'College Debt SMP' }}{{ disc.submittedBy ? ` · ${disc.submittedBy}` : '' }}
                  </p>
                </div>
              </div>

              <div class="au-lib-meta">
                <span>{{ formatDuration(disc.durationSeconds) }}</span>
                <span>{{ formatBytes(disc.audioBytes) }}</span>
                <span>Comparator: {{ disc.comparatorOutput }}</span>
              </div>

              <audio
                class="au-lib-player"
                controls
                preload="none"
                :src="disc.audioUrl"
                @play="onInlinePlay(disc, $event)"
              />

              <template v-if="disc.canEdit">
                <form
                  v-if="editingSlug === disc.slug"
                  class="au-lib-edit-form"
                  @submit.prevent="saveEdit(disc)"
                >
                  <input
                    v-model="editForm.title"
                    type="text"
                    class="pt-input"
                    maxlength="64"
                    aria-label="Edit track title"
                  >
                  <input
                    v-model="editForm.artist"
                    type="text"
                    class="pt-input"
                    maxlength="64"
                    placeholder="Artist"
                    aria-label="Edit artist"
                  >
                  <div class="au-lib-edit-color-wrap">
                    <CdStepper
                      v-model="editForm.comparatorOutput"
                      :min="0"
                      :max="15"
                      :step="1"
                      :decimals="0"
                      label="Comparator output"
                    />
                    <label
                      class="au-picker-swatch is-active"
                      :class="{ 'is-light-bg': isLightHex(editForm.discColor) }"
                      :style="{ backgroundColor: editForm.discColor }"
                    >
                      <svg
                        class="au-picker-swatch-icon"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
                        <circle cx="13.5" cy="6.5" r="1.1" fill="currentColor" stroke="none" />
                        <circle cx="17.5" cy="10.5" r="1.1" fill="currentColor" stroke="none" />
                        <circle cx="8.5" cy="7.5" r="1.1" fill="currentColor" stroke="none" />
                        <circle cx="6.5" cy="12.5" r="1.1" fill="currentColor" stroke="none" />
                      </svg>
                      <input
                        v-model="editForm.discColor"
                        type="color"
                        class="au-color-input"
                        aria-label="Disc center color"
                      >
                    </label>
                  </div>
                  <div class="au-lib-actions">
                    <button type="button" class="pt-btn" @click="editingSlug = null">Cancel</button>
                    <button
                      type="submit"
                      class="pt-btn pt-btn-primary"
                      :disabled="editSaving || isOffline"
                    >
                      Save
                    </button>
                  </div>
                </form>

                <div v-else class="au-lib-actions">
                  <template v-if="confirmDeleteSlug === disc.slug">
                    <button type="button" class="pt-btn" @click="confirmDeleteSlug = null">
                      Cancel
                    </button>
                    <button
                      type="button"
                      class="pt-btn pt-btn-danger"
                      :disabled="deleteBusy || isOffline"
                      @click="confirmDelete(disc)"
                    >
                      Confirm Delete
                    </button>
                  </template>
                  <template v-else>
                    <button
                      type="button"
                      class="pt-btn"
                      :class="{ 'cd-offline-disabled': isOffline }"
                      :disabled="isOffline"
                      :aria-disabled="isOffline ? 'true' : undefined"
                      :title="isOffline ? 'Reconnect to edit music discs.' : undefined"
                      @click="startEdit(disc)"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      class="pt-btn"
                      :class="{ 'cd-offline-disabled': isOffline }"
                      :disabled="isOffline"
                      :aria-disabled="isOffline ? 'true' : undefined"
                      :title="isOffline ? 'Reconnect to delete music discs.' : undefined"
                      @click="
                        confirmDeleteSlug = disc.slug;
                        editingSlug = null;
                      "
                    >
                      Delete
                    </button>
                  </template>
                </div>
              </template>
            </article>
          </div>
        </template>
      </CdTabs>
    </div>
  </div>
</template>
