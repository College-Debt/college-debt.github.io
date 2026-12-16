<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import CdBanner from '@/components/CdBanner.vue';
import CdDropdown, { type DropdownOption } from '@/components/CdDropdown.vue';
import CdStepper from '@/components/CdStepper.vue';
import CdTabs, { type TabItem } from '@/components/CdTabs.vue';
import AudioPackBanner from '@/components/audio/AudioPackBanner.vue';
import AudioSessionBanner from '@/components/audio/AudioSessionBanner.vue';
import AudioWaveformEditor from '@/components/audio/AudioWaveformEditor.vue';
import { useAudioEditor } from '@/composables/useAudioEditor';
import { useAudioSession } from '@/composables/useAudioSession';
import { useOnlineStatus } from '@/composables/useOnlineStatus';
import {
  formatBytes,
  formatDuration,
  readPackCache,
  resetInlineAudioPlayers,
  setSystemMediaMetadata,
  writePackCache,
  type PackStatus,
} from '@/lib/audio/format';

interface GoatHornItem {
  slug: string;
  title: string;
  useDuration: number;
  range: number;
  durationSeconds: number;
  audioBytes: number;
  submittedBy?: string;
  canEdit?: boolean;
  audioUrl: string;
}

const RANGE_OPTIONS: DropdownOption<string>[] = [
  { value: '64', label: 'Short (64 blocks)' },
  { value: '128', label: 'Medium (128 blocks)' },
  { value: '256', label: 'Vanilla (256 blocks)' },
];

const EDIT_RANGE_OPTIONS: DropdownOption<string>[] = [
  { value: '64', label: '64 blocks' },
  { value: '128', label: '128 blocks' },
  { value: '256', label: '256 blocks' },
];

const FILTER_OPTIONS: DropdownOption<'all' | 'mine'>[] = [
  { value: 'all', label: 'All horns' },
  { value: 'mine', label: 'My horns' },
];

const { isOffline } = useOnlineStatus();
const { identity, checkIdentity } = useAudioSession();

const editor = useAudioEditor({
  maxSeconds: 10,
  maxBytes: 524288,
  trimStep: 0.2,
  seekStep: 1.0,
  mediaAlbum: 'College Debt SMP · Goat Horns',
  forceMono: true,
  vbrQuality: 3.0,
});

const activeTab = ref<'studio' | 'library'>('studio');
const srAnnouncement = ref('');
const isDragOver = ref(false);
const fileInputRef = ref<HTMLInputElement | null>(null);
const libraryGridRef = ref<HTMLElement | null>(null);

const horns = ref<GoatHornItem[]>([]);
const limits = reactive({
  hornMaxBytes: 524288,
  hornMaxSeconds: 10,
  packLimitBytes: 262144000,
});
const packStatus = ref<PackStatus | null>(null);

const titleInput = ref('');
const useDuration = ref(7.0);
const rangeValue = ref('256');
const busy = ref(false);

const librarySearch = ref('');
const filterMode = ref<'all' | 'mine'>('all');
const editingSlug = ref<string | null>(null);
const confirmDeleteSlug = ref<string | null>(null);
const editForm = reactive({
  title: '',
  useDuration: 7.0,
  range: '256',
});
const editSaving = ref(false);
const deleteBusy = ref(false);

const studioBanner = ref<{ kind: 'info' | 'success' | 'warning' | 'error'; message: string } | null>(
  null,
);
const libraryBanner = ref<{ kind: 'info' | 'success' | 'warning' | 'error'; message: string } | null>(
  null,
);

const tabs = computed<TabItem[]>(() => [
  { id: 'studio', label: 'Create & Publish' },
  { id: 'library', label: 'Server Library', badge: horns.value.length || null },
]);

const dropzoneHint = computed(
  () =>
    `MP3, WAV, OGG, M4A, or FLAC · Up to ${limits.hornMaxSeconds} seconds (${formatBytes(limits.hornMaxBytes)} .ogg max) · Mono Ogg Vorbis`,
);

const publishSummary = computed(() => {
  const title = titleInput.value.trim() || 'Untitled Goat Horn';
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
      message: 'You are offline — showing cached goat horns in read-only mode.',
    };
  }
  return null;
});

const filteredHorns = computed(() => {
  const q = librarySearch.value.trim().toLowerCase();
  return horns.value.filter((h) => {
    if (filterMode.value === 'mine' && h.submittedBy !== identity.value.email) return false;
    if (!q) return true;
    return (
      (h.title || '').toLowerCase().includes(q) ||
      (h.submittedBy || '').toLowerCase().includes(q)
    );
  });
});

function applyLimitsAndPack(
  data: { limits?: Record<string, number> | null; packStatus?: PackStatus },
  opts?: { skipCacheWrite?: boolean },
): void {
  if (data.limits) {
    limits.hornMaxBytes = Number(data.limits.hornMaxBytes) || 524288;
    limits.hornMaxSeconds = Number(data.limits.hornMaxSeconds) || 10;
    limits.packLimitBytes = Number(data.limits.packLimitBytes) || 262144000;
    editor.setLimits({
      maxSeconds: limits.hornMaxSeconds,
      maxBytes: limits.hornMaxBytes,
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
    artist: identity.value.name || 'College Debt SMP',
    album: 'College Debt SMP · Goat Horns',
  });
}

async function handleFileSelect(file: File | undefined | null): Promise<void> {
  if (!file) return;
  studioBanner.value = { kind: 'info', message: 'Decoding audio in your browser...' };
  try {
    await editor.loadFile(file);
    const baseName = (file.name || 'custom_horn')
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    titleInput.value = baseName.slice(0, 64);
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

async function publishHorn(): Promise<void> {
  if (busy.value || isOffline.value) return;
  if (!identity.value.authenticated) {
    studioBanner.value = {
      kind: 'warning',
      message: 'Please sign in first before publishing a goat horn.',
    };
    return;
  }

  const title = titleInput.value.trim();
  if (!title) {
    studioBanner.value = { kind: 'error', message: 'Enter a horn call name before publishing.' };
    return;
  }

  busy.value = true;
  editor.stopPlayback();

  try {
    const encoded = await editor.exportOggBlob((msg) => {
      studioBanner.value = { kind: 'info', message: msg };
    });

    studioBanner.value = { kind: 'info', message: 'Uploading Ogg Vorbis clip to server packs...' };
    const form = new FormData();
    form.append('audio', new File([encoded.blob], `${title}.ogg`, { type: 'audio/ogg' }));
    form.append(
      'metadata',
      JSON.stringify({
        title,
        useDuration: useDuration.value,
        range: parseFloat(rangeValue.value),
        filenameHint: title,
      }),
    );

    const res = await fetch('/api/goat-horns', {
      method: 'POST',
      credentials: 'same-origin',
      body: form,
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      horn?: GoatHornItem;
      limits?: Record<string, number>;
      packStatus?: PackStatus;
    };
    if (!res.ok) {
      throw new Error(body.error || 'Failed to publish goat horn.');
    }

    applyLimitsAndPack(body);
    if (body.horn) {
      horns.value.unshift(body.horn);
    }
    studioBanner.value = {
      kind: 'success',
      message: `Published "${title}" (${formatDuration(encoded.durationSeconds)}). Both pack releases have been triggered and will apply in-game after the next server restart.`,
    };
    srAnnouncement.value = `Published goat horn ${title}`;
  } catch (err) {
    studioBanner.value = {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Publish failed.',
    };
  } finally {
    busy.value = false;
  }
}

async function loadHorns(refresh: boolean): Promise<void> {
  try {
    const res = await fetch(`/api/goat-horns${refresh ? '?refresh=1' : ''}`, {
      credentials: 'same-origin',
      redirect: 'manual',
    });
    if (res.type === 'opaqueredirect' || res.status === 401) return;
    if (!res.ok) throw new Error('Failed to load goat horns.');
    const data = (await res.json()) as {
      horns?: GoatHornItem[];
      limits?: Record<string, number>;
      packStatus?: PackStatus;
    };
    applyLimitsAndPack(data);
    horns.value = Array.isArray(data.horns) ? data.horns : [];
    libraryBanner.value = null;
  } catch (err) {
    if (!isOffline.value) {
      libraryBanner.value = {
        kind: 'error',
        message: err instanceof Error ? err.message : 'Failed to load server goat horns.',
      };
    }
  }
}

function onInlinePlay(horn: GoatHornItem, e: Event): void {
  editor.stopPlayback();
  resetInlineAudioPlayers(libraryGridRef.value, e.target as HTMLAudioElement | null);
  setSystemMediaMetadata({
    title: horn.title,
    artist: horn.submittedBy || 'College Debt SMP',
    album: 'College Debt SMP · Goat Horns',
  });
}

function startEdit(horn: GoatHornItem): void {
  confirmDeleteSlug.value = null;
  editingSlug.value = horn.slug;
  editForm.title = horn.title;
  editForm.useDuration = horn.useDuration;
  editForm.range = String(horn.range);
}

async function saveEdit(horn: GoatHornItem): Promise<void> {
  if (editSaving.value || isOffline.value) return;
  editSaving.value = true;
  try {
    const res = await fetch(`/api/goat-horns/${encodeURIComponent(horn.slug)}`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: editForm.title.trim(),
        useDuration: editForm.useDuration,
        range: parseFloat(editForm.range),
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      horn?: GoatHornItem;
    };
    if (!res.ok) throw new Error(body.error || 'Update failed.');
    if (body.horn) {
      horns.value = horns.value.map((item) => (item.slug === horn.slug ? body.horn! : item));
    }
    editingSlug.value = null;
    libraryBanner.value = { kind: 'success', message: `Updated "${editForm.title.trim()}".` };
  } catch (err) {
    libraryBanner.value = {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Could not update horn.',
    };
  } finally {
    editSaving.value = false;
  }
}

async function confirmDelete(horn: GoatHornItem): Promise<void> {
  if (deleteBusy.value || isOffline.value) return;
  deleteBusy.value = true;
  try {
    const res = await fetch(`/api/goat-horns/${encodeURIComponent(horn.slug)}`, {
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
    horns.value = horns.value.filter((item) => item.slug !== horn.slug);
    confirmDeleteSlug.value = null;
    libraryBanner.value = { kind: 'success', message: `Removed "${horn.title}".` };
  } catch (err) {
    libraryBanner.value = {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Delete failed.',
    };
  } finally {
    deleteBusy.value = false;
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
    void loadHorns(false);
  }
});

onMounted(async () => {
  const cachedPack = readPackCache();
  if (cachedPack) {
    applyLimitsAndPack(cachedPack, { skipCacheWrite: true });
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
    tasks.push(loadHorns(false));
  }
  const [resolvedId] = await Promise.all(tasks);
  if (resolvedId.authenticated && authHint === '0') {
    await loadHorns(false);
  }
});
</script>

<template>
  <div>
    <AudioSessionBanner
      :visible="identity.checked && !identity.authenticated"
      return-path="/account/goat-horns/"
    />

    <AudioPackBanner v-if="packStatus" :pack-status="packStatus" />

    <div class="pt-app" data-pagefind-ignore>
      <div class="sr-only" id="gh-sr-status" aria-live="polite" aria-atomic="true">
        {{ srAnnouncement }}
      </div>

      <CdTabs v-model="activeTab" :tabs="tabs" aria-label="Goat Horns Workspace">
        <template #studio>
          <div
            class="pt-dropzone"
            :class="{ 'is-dragover': isDragOver }"
            id="gh-dropzone"
            tabindex="0"
            role="button"
            aria-label="Upload an audio clip for a goat horn. Press Enter or Space to browse files, or drag and drop an audio file here."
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
              id="gh-file-input"
              class="pt-file-input"
              accept="audio/*,.ogg,.mp3,.wav,.m4a,.flac,.webm"
              tabindex="-1"
              aria-hidden="true"
              @change="onFileChange"
            >
            <div class="pt-dropzone-icon" aria-hidden="true">
              <i class="fa-solid fa-bullhorn" aria-hidden="true" />
            </div>
            <p class="pt-dropzone-title">Drop an audio clip here or <span>browse files</span></p>
            <p class="pt-dropzone-hint" id="gh-dropzone-hint">{{ dropzoneHint }}</p>
          </div>

          <div v-show="editor.hasAudio.value" class="au-studio-layout" id="gh-editor-layout">
            <AudioWaveformEditor
              :editor="editor"
              prefix="gh"
              mono-hint="Goat horns always export in mono so 3D direction and range fade work properly."
            />

            <form class="pt-card au-panel-card" id="gh-publish-form" novalidate @submit.prevent>
              <h2 class="au-section-title">Goat Horn Details</h2>
              <div class="au-controls-stack" style="margin-top: 0; padding-top: 0; border-top: 0">
                <div class="au-field">
                  <label for="gh-title-input">Horn Call Name</label>
                  <input
                    v-model="titleInput"
                    type="text"
                    id="gh-title-input"
                    class="pt-input"
                    maxlength="64"
                    required
                    placeholder="e.g. Battle Cry"
                    @input="syncMediaMeta"
                  >
                </div>

                <div class="au-field">
                  <span class="au-field-label" id="gh-cooldown-label">Cooldown / Blow Duration</span>
                  <CdStepper
                    v-model="useDuration"
                    :min="0.5"
                    :max="30.0"
                    :step="0.5"
                    :decimals="1"
                    unit-suffix="s"
                    wide
                    label-id="gh-cooldown-label"
                    label="Cooldown duration"
                  />
                  <span class="au-field-hint">Vanilla goat horns use a 7.0s cooldown.</span>
                </div>

                <div class="au-field">
                  <span class="au-field-label" id="gh-range-label">Audible Range</span>
                  <CdDropdown
                    v-model="rangeValue"
                    :options="RANGE_OPTIONS"
                    labelled-by="gh-range-label"
                  />
                </div>
              </div>
            </form>
          </div>

          <div v-if="editor.hasAudio.value" class="pt-publish-card" id="gh-publish-card">
            <div class="pt-publish-meta">
              <div class="pt-publish-summary" id="gh-publish-summary">{{ publishSummary }}</div>
              <p class="pt-publish-note">Your goat horn will be added to the server audio and resource packs, craftable in-game by putting a Goat Horn in a Stonecutter. Edit name, cooldown, or range later in the Server Library.</p>
            </div>
            <div class="pt-publish-buttons">
              <button
                type="button"
                class="pt-btn pt-btn-sharp"
                :class="{ 'cd-offline-disabled': isOffline }"
                id="gh-publish-btn"
                :disabled="publishDisabled"
                :aria-disabled="isOffline ? 'true' : undefined"
                :title="isOffline ? 'Reconnect to publish goat horns.' : undefined"
                @click="publishHorn"
              >
                <span>Publish Goat Horn</span>
              </button>
            </div>
          </div>

          <CdBanner
            v-if="activeStudioBanner && activeStudioBanner.message"
            id="gh-studio-banner"
            :kind="activeStudioBanner.kind"
            :message="activeStudioBanner.message"
          />
        </template>

        <template #library>
          <div class="pt-gallery-toolbar">
            <div class="pt-gallery-search-wrap">
              <label for="gh-library-search" class="sr-only">Search goat horns</label>
              <input
                v-model="librarySearch"
                type="search"
                id="gh-library-search"
                class="pt-input"
                placeholder="Search by horn name or uploader..."
              >
            </div>
            <div class="pt-gallery-filter-wrap">
              <span id="gh-library-filter-label" class="sr-only">Filter ownership</span>
              <CdDropdown
                v-model="filterMode"
                :options="FILTER_OPTIONS"
                labelled-by="gh-library-filter-label"
              />
            </div>
            <button
              type="button"
              class="pt-btn"
              :class="{ 'cd-offline-disabled': isOffline }"
              id="gh-library-refresh"
              :disabled="isOffline"
              :aria-disabled="isOffline ? 'true' : undefined"
              :title="isOffline ? 'Reconnect to refresh from GitHub.' : undefined"
              @click="loadHorns(true)"
            >
              Refresh
            </button>
          </div>

          <CdBanner
            v-if="activeLibraryBanner && activeLibraryBanner.message"
            id="gh-library-banner"
            :kind="activeLibraryBanner.kind"
            :message="activeLibraryBanner.message"
          />

          <div ref="libraryGridRef" class="au-library-list" id="gh-library-grid">
            <p v-if="filteredHorns.length === 0" class="au-field-hint">
              {{ horns.length === 0 ? 'No custom goat horns published yet.' : 'No goat horns match your filter.' }}
            </p>

            <article v-for="horn in filteredHorns" v-else :key="horn.slug" class="pt-card au-lib-card">
              <div class="au-lib-head">
                <span class="site-account-avatar is-signed-in" style="width: 40px; height: 40px">
                  <i class="fa-solid fa-bullhorn" aria-hidden="true" />
                </span>
                <div class="au-lib-title-wrap">
                  <h3 class="au-lib-title">{{ horn.title }}</h3>
                  <p class="au-lib-sub">{{ horn.submittedBy || 'College Debt SMP' }}</p>
                </div>
              </div>

              <div class="au-lib-meta">
                <span>Clip: {{ formatDuration(horn.durationSeconds) }}</span>
                <span>Cooldown: {{ horn.useDuration }}s</span>
                <span>Range: {{ horn.range }} blocks</span>
                <span>{{ formatBytes(horn.audioBytes) }}</span>
              </div>

              <audio
                class="au-lib-player"
                controls
                preload="none"
                :src="horn.audioUrl"
                @play="onInlinePlay(horn, $event)"
              />

              <template v-if="horn.canEdit">
                <form
                  v-if="editingSlug === horn.slug"
                  class="au-lib-edit-form"
                  @submit.prevent="saveEdit(horn)"
                >
                  <input
                    v-model="editForm.title"
                    type="text"
                    class="pt-input"
                    maxlength="64"
                    aria-label="Edit horn name"
                  >
                  <div class="au-trim-inputs" style="margin-top: 0">
                    <CdStepper
                      v-model="editForm.useDuration"
                      :min="0.5"
                      :max="30.0"
                      :step="0.5"
                      :decimals="1"
                      unit-suffix="s"
                      wide
                      label="Cooldown seconds"
                    />
                    <CdDropdown
                      v-model="editForm.range"
                      :options="EDIT_RANGE_OPTIONS"
                      label="Audible range"
                    />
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
                  <template v-if="confirmDeleteSlug === horn.slug">
                    <button type="button" class="pt-btn" @click="confirmDeleteSlug = null">
                      Cancel
                    </button>
                    <button
                      type="button"
                      class="pt-btn pt-btn-danger"
                      :disabled="deleteBusy || isOffline"
                      @click="confirmDelete(horn)"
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
                      :title="isOffline ? 'Reconnect to edit goat horns.' : undefined"
                      @click="startEdit(horn)"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      class="pt-btn"
                      :class="{ 'cd-offline-disabled': isOffline }"
                      :disabled="isOffline"
                      :aria-disabled="isOffline ? 'true' : undefined"
                      :title="isOffline ? 'Reconnect to delete goat horns.' : undefined"
                      @click="
                        confirmDeleteSlug = horn.slug;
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
