<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import CdBanner from '@/components/CdBanner.vue';
import CdDropdown, { type DropdownOption } from '@/components/CdDropdown.vue';
import { MAX_BLOCKS, type GalleryPainting } from '@/lib/paintings/cropMath';

const props = defineProps<{
  items: GalleryPainting[];
  loading: boolean;
  loaded: boolean;
  readOnlyFallback: boolean;
  isOffline: boolean;
  banner: { kind: 'info' | 'success' | 'warning' | 'error'; message: string } | null;
}>();

const emit = defineEmits<{
  refresh: [];
  saveEdit: [slug: string, title: string, author: string];
  deleteItem: [slug: string];
  banner: [payload: { kind: 'info' | 'success' | 'warning' | 'error'; message: string } | null];
}>();

const searchQuery = ref('');
const sizeFilter = ref('all');

const editingSlug = ref<string | null>(null);
const editTitle = ref('');
const editAuthor = ref('');
const editSaving = ref(false);

const confirmDeleteSlug = ref<string | null>(null);
const deleteBusy = ref(false);

const sizeOptions = computed<DropdownOption<string>[]>(() => {
  const seen = new Set<string>();
  const sizes: string[] = [];
  for (const it of props.items) {
    const label = `${it.width}x${it.height}`;
    if (!seen.has(label)) {
      seen.add(label);
      sizes.push(label);
    }
  }
  sizes.sort();
  return [
    { value: 'all', label: 'All sizes' },
    ...sizes.map((sz) => ({ value: sz, label: `${sz.replace('x', '×')} blocks` })),
  ];
});

watch(sizeOptions, (opts) => {
  if (!opts.some((o) => o.value === sizeFilter.value)) {
    sizeFilter.value = 'all';
  }
});

const filteredItems = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return props.items.filter((it) => {
    if (sizeFilter.value !== 'all' && `${it.width}x${it.height}` !== sizeFilter.value) {
      return false;
    }
    if (!q) return true;
    return (
      (it.title || '').toLowerCase().includes(q) ||
      (it.author || '').toLowerCase().includes(q)
    );
  });
});

const activeBanner = computed(() => {
  if (props.banner?.message) return props.banner;
  if (props.isOffline) {
    return {
      kind: 'warning' as const,
      message: 'You are offline — showing cached paintings in read-only mode.',
    };
  }
  if (props.readOnlyFallback) {
    return {
      kind: 'info' as const,
      message: 'Showing current server paintings in read-only mode.',
    };
  }
  return null;
});

function openLightbox(idx: number, e: MouseEvent): void {
  if (!window.__cdLightbox) return;
  const lbItems = filteredItems.value.map((it) => ({
    src: it.textureUrl,
    alt: `${it.title} by ${it.author} (${it.width}×${it.height})`,
    widthBlocks: it.width,
    heightBlocks: it.height,
    pixelated: true,
  }));
  window.__cdLightbox.openGallery(lbItems, idx, e.currentTarget as HTMLElement | null);
}

function startEdit(item: GalleryPainting): void {
  confirmDeleteSlug.value = null;
  editingSlug.value = item.slug;
  editTitle.value = item.title;
  editAuthor.value = item.author;
  void nextTick(() => {
    document.getElementById(`pt-edit-title-${item.slug}`)?.focus();
  });
}

function cancelEdit(slug: string): void {
  editingSlug.value = null;
  void nextTick(() => {
    document.getElementById(`pt-edit-btn-${slug}`)?.focus();
  });
}

function submitEdit(slug: string): void {
  if (editSaving.value) return;
  editSaving.value = true;
  emit('saveEdit', slug, editTitle.value.trim(), editAuthor.value.trim());
}

function startDelete(slug: string): void {
  editingSlug.value = null;
  confirmDeleteSlug.value = slug;
  void nextTick(() => {
    document.getElementById(`pt-confirm-del-${slug}`)?.focus();
  });
}

function cancelDelete(slug: string): void {
  confirmDeleteSlug.value = null;
  void nextTick(() => {
    document.getElementById(`pt-del-btn-${slug}`)?.focus();
  });
}

function confirmDelete(slug: string): void {
  if (deleteBusy.value) return;
  deleteBusy.value = true;
  emit('deleteItem', slug);
}

function clearActionState(): void {
  editingSlug.value = null;
  confirmDeleteSlug.value = null;
  editSaving.value = false;
  deleteBusy.value = false;
}

function resetBusyOnly(): void {
  editSaving.value = false;
  deleteBusy.value = false;
}

defineExpose({ clearActionState, resetBusyOnly });
</script>

<template>
  <div>
    <div class="pt-gallery-toolbar">
      <div class="pt-gallery-search-wrap">
        <label for="pt-gallery-search" class="sr-only">Search server paintings</label>
        <input
          v-model="searchQuery"
          type="search"
          id="pt-gallery-search"
          class="pt-input"
          placeholder="Search by title or author..."
        >
      </div>
      <div class="pt-gallery-filter-wrap">
        <span id="pt-gallery-size-filter-label" class="sr-only">Filter by block size</span>
        <CdDropdown
          v-model="sizeFilter"
          :options="sizeOptions"
          labelled-by="pt-gallery-size-filter-label"
        />
      </div>
      <button
        type="button"
        class="pt-btn"
        :class="{ 'cd-offline-disabled': isOffline }"
        id="pt-gallery-refresh"
        :disabled="isOffline || loading"
        :aria-disabled="isOffline ? 'true' : undefined"
        :title="isOffline ? 'Reconnect to refresh from GitHub.' : undefined"
        @click="emit('refresh')"
      >
        Refresh
      </button>
    </div>

    <CdBanner
      v-if="activeBanner"
      id="pt-gallery-banner"
      :kind="activeBanner.kind"
      :message="activeBanner.message"
    />

    <div class="pt-gallery-grid" id="pt-gallery-grid">
      <div v-if="loading && !loaded" class="pt-empty-state">Loading server paintings&hellip;</div>
      <div v-else-if="filteredItems.length === 0" class="pt-empty-state">
        No paintings match the current filter.
      </div>
      <article
        v-for="(item, fIdx) in filteredItems"
        v-else
        :key="item.slug"
        class="pt-gallery-card"
      >
        <button
          type="button"
          class="pt-gallery-thumb-btn"
          :aria-label="`Preview ${item.title} (${item.width}×${item.height} blocks)`"
          title="Click to preview"
          @click="openLightbox(fIdx, $event)"
        >
          <img
            class="pt-gallery-thumb"
            loading="lazy"
            decoding="async"
            :src="item.textureUrl"
            :alt="`${item.title} (${item.width}×${item.height} painting)`"
            :style="{
              width: `${(item.width / MAX_BLOCKS) * 100}%`,
              height: 'auto',
              aspectRatio: `${item.width} / ${item.height}`,
            }"
          >
        </button>

        <div class="pt-gallery-info-row">
          <div>
            <h2 class="pt-gallery-title">{{ item.title }}</h2>
            <p class="pt-gallery-meta">by {{ item.author }}</p>
          </div>
          <span class="pt-gallery-size-badge">{{ item.width }}&times;{{ item.height }}</span>
        </div>

        <form
          v-if="item.canEdit && editingSlug === item.slug"
          class="pt-inline-edit"
          @submit.prevent="submitEdit(item.slug)"
        >
          <div>
            <label class="pt-field-label" :for="`pt-edit-title-${item.slug}`">Title</label>
            <input
              v-model="editTitle"
              type="text"
              class="pt-input pt-input-compact"
              :id="`pt-edit-title-${item.slug}`"
              maxlength="64"
              required
            >
          </div>
          <div>
            <label class="pt-field-label" :for="`pt-edit-author-${item.slug}`">Author</label>
            <input
              v-model="editAuthor"
              type="text"
              class="pt-input pt-input-compact"
              :id="`pt-edit-author-${item.slug}`"
              maxlength="64"
              required
            >
          </div>
          <div class="pt-inline-btn-row">
            <button
              type="submit"
              class="pt-btn pt-btn-primary pt-btn-xs"
              :disabled="editSaving || isOffline"
            >
              Save
            </button>
            <button
              type="button"
              class="pt-btn pt-btn-xs"
              @click="cancelEdit(item.slug)"
            >
              Cancel
            </button>
          </div>
        </form>

        <div
          v-if="item.canEdit && confirmDeleteSlug === item.slug"
          class="pt-inline-confirm"
        >
          <p>Remove <strong>{{ item.title }}</strong> from the server pack?</p>
          <div class="pt-inline-btn-row">
            <button
              type="button"
              :id="`pt-confirm-del-${item.slug}`"
              class="pt-btn pt-btn-danger pt-btn-xs"
              :disabled="deleteBusy || isOffline"
              @click="confirmDelete(item.slug)"
            >
              Confirm delete
            </button>
            <button
              type="button"
              class="pt-btn pt-btn-xs"
              @click="cancelDelete(item.slug)"
            >
              Cancel
            </button>
          </div>
        </div>

        <div v-if="item.canEdit" class="pt-gallery-actions">
          <button
            type="button"
            :id="`pt-edit-btn-${item.slug}`"
            class="pt-btn pt-btn-xs"
            :class="{ 'cd-offline-disabled': isOffline }"
            :disabled="isOffline"
            :aria-disabled="isOffline ? 'true' : undefined"
            :title="isOffline ? 'Reconnect to edit paintings.' : undefined"
            @click="startEdit(item)"
          >
            Edit
          </button>
          <button
            type="button"
            :id="`pt-del-btn-${item.slug}`"
            class="pt-btn pt-btn-xs pt-btn-danger-outline"
            :class="{ 'cd-offline-disabled': isOffline }"
            :disabled="isOffline"
            :aria-disabled="isOffline ? 'true' : undefined"
            :title="isOffline ? 'Reconnect to delete paintings.' : undefined"
            @click="startDelete(item.slug)"
          >
            Delete
          </button>
        </div>
      </article>
    </div>
  </div>
</template>
