<script lang="ts">
export interface AdminWhitelistAccount {
  id: number;
  email: string | null;
  note: string | null;
  javaName: string | null;
  javaUuid: string | null;
  bedrockGamertag: string | null;
  bedrockXuid: string | null;
  bedrockFloodgateUuid: string | null;
  isBlocked: boolean;
}
</script>

<script setup lang="ts">
import { reactive, ref } from 'vue';
import CdBanner from '@/components/CdBanner.vue';
import { apiFetchJson } from '@/lib/api';

const PROFILE_API = '/api/profile';

const props = defineProps<{
  accounts: AdminWhitelistAccount[];
  isOffline: boolean;
  banner: { kind: 'info' | 'success' | 'warning' | 'error'; message: string } | null;
}>();

const emit = defineEmits<{
  refresh: [];
  reloadAll: [];
  banner: [payload: { kind: 'info' | 'success' | 'warning' | 'error'; message: string } | null];
}>();

const adminBusy = ref(false);
const editingId = ref<number | null>(null);

const addJavaInputRef = ref<HTMLInputElement | null>(null);
const addForm = reactive({
  email: '',
  javaUsername: '',
  bedrockGamertag: '',
  note: '',
});

const editForm = reactive({
  email: '',
  javaUsername: '',
  bedrockGamertag: '',
  note: '',
});

function offlineTitle(): string | undefined {
  return props.isOffline ? 'Reconnect to manage whitelist accounts.' : undefined;
}

function rowBtnTitle(defaultTitle?: string): string | undefined {
  return props.isOffline ? 'Reconnect to edit or remove accounts.' : defaultTitle;
}

function accountLabel(acc: AdminWhitelistAccount): string {
  return acc.email || acc.javaName || acc.bedrockGamertag || 'account';
}

function startEdit(acc: AdminWhitelistAccount): void {
  editingId.value = acc.id;
  editForm.email = acc.email || '';
  editForm.javaUsername = acc.javaName || '';
  editForm.bedrockGamertag = acc.bedrockGamertag || '';
  editForm.note = acc.note || '';
}

function cancelEdit(): void {
  editingId.value = null;
}

async function submitAdd(): Promise<void> {
  if (adminBusy.value || props.isOffline) return;
  emit('banner', null);

  const email = addForm.email.trim();
  const javaUsername = addForm.javaUsername.trim();
  const bedrockGamertag = addForm.bedrockGamertag.trim();
  const note = addForm.note.trim();

  if (!javaUsername && !bedrockGamertag) {
    emit('banner', { kind: 'error', message: 'Enter a Minecraft Java username or Xbox Gamertag.' });
    addJavaInputRef.value?.focus();
    return;
  }

  adminBusy.value = true;
  try {
    const res = await apiFetchJson<{ account?: AdminWhitelistAccount }>(
      `${PROFILE_API}/admin/accounts`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email || undefined,
          javaUsername: javaUsername || undefined,
          bedrockGamertag: bedrockGamertag || undefined,
          note,
        }),
      },
    );
    addForm.email = '';
    addForm.javaUsername = '';
    addForm.bedrockGamertag = '';
    addForm.note = '';
    emit('reloadAll');
    const saved = res?.account;
    const label = saved
      ? saved.email || saved.javaName || saved.bedrockGamertag
      : javaUsername || bedrockGamertag;
    emit('banner', { kind: 'success', message: `Saved whitelist account for ${label}.` });
  } catch (err) {
    emit('banner', {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Failed to save account.',
    });
  } finally {
    adminBusy.value = false;
  }
}

async function submitEdit(acc: AdminWhitelistAccount): Promise<void> {
  if (adminBusy.value || props.isOffline) return;
  emit('banner', null);
  adminBusy.value = true;

  try {
    const nextEmail = editForm.email.trim() || null;
    const nextJava = editForm.javaUsername.trim();
    const nextBed = editForm.bedrockGamertag.trim();
    const payload: Record<string, string | null> = {
      email: nextEmail,
      note: editForm.note.trim(),
    };

    if (nextJava.toLowerCase() !== (acc.javaName || '').toLowerCase()) {
      payload.javaUsername = nextJava || null;
    }
    if (nextBed.toLowerCase() !== (acc.bedrockGamertag || '').toLowerCase()) {
      payload.bedrockGamertag = nextBed || null;
    }

    await apiFetchJson(`${PROFILE_API}/admin/accounts/${encodeURIComponent(acc.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    editingId.value = null;
    emit('reloadAll');
    emit('banner', { kind: 'success', message: 'Saved account changes.' });
  } catch (err) {
    emit('banner', {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Failed to update account.',
    });
  } finally {
    adminBusy.value = false;
  }
}

async function toggleBlock(acc: AdminWhitelistAccount): Promise<void> {
  if (adminBusy.value || props.isOffline) return;
  emit('banner', null);
  adminBusy.value = true;
  const nextBlocked = !acc.isBlocked;
  const label = accountLabel(acc);

  try {
    await apiFetchJson(`${PROFILE_API}/admin/accounts/${encodeURIComponent(acc.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isBlocked: nextBlocked }),
    });
    emit('reloadAll');
    emit('banner', {
      kind: 'success',
      message: `${nextBlocked ? 'Blocked' : 'Unblocked'} ${label}.`,
    });
  } catch (err) {
    emit('banner', {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Failed to update block status.',
    });
  } finally {
    adminBusy.value = false;
  }
}

async function deleteAccount(acc: AdminWhitelistAccount): Promise<void> {
  if (adminBusy.value || props.isOffline) return;
  emit('banner', null);
  adminBusy.value = true;
  const label = accountLabel(acc);

  try {
    await apiFetchJson(`${PROFILE_API}/admin/accounts/${encodeURIComponent(acc.id)}`, {
      method: 'DELETE',
    });
    if (editingId.value === acc.id) editingId.value = null;
    emit('reloadAll');
    emit('banner', { kind: 'success', message: `Removed ${label}.` });
  } catch (err) {
    emit('banner', {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Failed to delete account.',
    });
  } finally {
    adminBusy.value = false;
  }
}
</script>

<template>
  <section class="pr-admin-section" id="pr-admin-section" aria-labelledby="pr-admin-heading">
    <div class="pr-admin-header">
      <div>
        <h2 class="pr-admin-title" id="pr-admin-heading">Minecraft Whitelist Administration</h2>
        <p class="pr-card-desc">Manage member registrations, block suspended accounts, and maintain pre-seeded or manual whitelist overrides.</p>
      </div>
      <button
        type="button"
        class="pt-btn"
        :class="{ 'cd-offline-disabled': isOffline }"
        id="pr-admin-refresh"
        :disabled="isOffline || adminBusy"
        :aria-disabled="isOffline ? 'true' : undefined"
        :title="offlineTitle()"
        @click="emit('refresh')"
      >
        Refresh
      </button>
    </div>

    <div class="pt-card pr-admin-card">
      <CdBanner
        v-if="banner && banner.message"
        id="pr-admin-banner"
        :kind="banner.kind"
        :message="banner.message"
      />

      <h3 class="pr-sub-heading">
        Registered Member Accounts (<span id="pr-admin-accounts-count">{{ accounts.length }}</span>)
      </h3>
      <p class="pr-card-desc">Add or manage all whitelisted accounts (with or without an attached email). Use the pencil action on any row to attach an email, rename Java/Bedrock handles, or update notes.</p>

      <form class="pr-override-form" id="pr-admin-add-form" novalidate @submit.prevent="submitAdd">
        <div class="pr-override-field">
          <label for="pr-admin-add-email" class="pt-field-label">Member Email (optional)</label>
          <input
            v-model="addForm.email"
            type="email"
            id="pr-admin-add-email"
            class="pt-input"
            :class="{ 'cd-offline-disabled': isOffline }"
            maxlength="254"
            autocomplete="off"
            placeholder="e.g. player@collegedebt.app"
            :disabled="isOffline || adminBusy"
            :title="offlineTitle()"
          >
        </div>
        <div class="pr-override-field">
          <label for="pr-admin-add-java" class="pt-field-label">Java Username</label>
          <input
            ref="addJavaInputRef"
            v-model="addForm.javaUsername"
            type="text"
            id="pr-admin-add-java"
            class="pt-input"
            :class="{ 'cd-offline-disabled': isOffline }"
            maxlength="16"
            autocomplete="off"
            spellcheck="false"
            placeholder="e.g. Technoblade"
            :disabled="isOffline || adminBusy"
            :title="offlineTitle()"
          >
        </div>
        <div class="pr-override-field">
          <label for="pr-admin-add-bedrock" class="pt-field-label">Xbox Gamertag</label>
          <input
            v-model="addForm.bedrockGamertag"
            type="text"
            id="pr-admin-add-bedrock"
            class="pt-input"
            :class="{ 'cd-offline-disabled': isOffline }"
            maxlength="16"
            autocomplete="off"
            spellcheck="false"
            placeholder="e.g. stampylongnose"
            :disabled="isOffline || adminBusy"
            :title="offlineTitle()"
          >
        </div>
        <div class="pr-override-field pr-override-note-field">
          <label for="pr-admin-add-note" class="pt-field-label">Note (optional)</label>
          <input
            v-model="addForm.note"
            type="text"
            id="pr-admin-add-note"
            class="pt-input"
            :class="{ 'cd-offline-disabled': isOffline }"
            maxlength="120"
            placeholder="Optional admin note"
            :disabled="isOffline || adminBusy"
            :title="offlineTitle()"
          >
        </div>
        <div class="pr-override-submit">
          <button
            type="submit"
            class="pt-btn pt-btn-primary"
            :class="{ 'cd-offline-disabled': isOffline }"
            id="pr-admin-add-btn"
            :disabled="isOffline || adminBusy"
            :aria-disabled="isOffline ? 'true' : undefined"
            :title="offlineTitle()"
          >
            Add Account
          </button>
        </div>
      </form>

      <div class="pr-table-wrap">
        <table class="pr-table">
          <thead>
            <tr>
              <th scope="col">Member Email</th>
              <th scope="col">Java Edition</th>
              <th scope="col">Bedrock Edition</th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody id="pr-admin-accounts-body">
            <template v-for="acc in accounts" :key="acc.id">
              <tr v-if="editingId === acc.id" class="pr-edit-row">
                <td colspan="5">
                  <form
                    class="pr-inline-edit-form"
                    novalidate
                    @submit.prevent="submitEdit(acc)"
                    @keydown.escape.prevent="cancelEdit"
                  >
                    <div class="pr-override-field">
                      <label :for="`pr-edit-${acc.id}-email`" class="pt-field-label">Member Email (optional)</label>
                      <input
                        v-model="editForm.email"
                        :id="`pr-edit-${acc.id}-email`"
                        type="email"
                        class="pt-input pt-input-compact"
                        maxlength="254"
                        autocomplete="off"
                        spellcheck="false"
                        placeholder="Unlinked if blank"
                      >
                    </div>
                    <div class="pr-override-field">
                      <label :for="`pr-edit-${acc.id}-java`" class="pt-field-label">Java Username</label>
                      <input
                        v-model="editForm.javaUsername"
                        :id="`pr-edit-${acc.id}-java`"
                        type="text"
                        class="pt-input pt-input-compact"
                        maxlength="16"
                        autocomplete="off"
                        spellcheck="false"
                        placeholder="Java username"
                      >
                    </div>
                    <div class="pr-override-field">
                      <label :for="`pr-edit-${acc.id}-bedrock`" class="pt-field-label">Xbox Gamertag</label>
                      <input
                        v-model="editForm.bedrockGamertag"
                        :id="`pr-edit-${acc.id}-bedrock`"
                        type="text"
                        class="pt-input pt-input-compact"
                        maxlength="16"
                        autocomplete="off"
                        spellcheck="false"
                        placeholder="Xbox Gamertag"
                      >
                    </div>
                    <div class="pr-override-field">
                      <label :for="`pr-edit-${acc.id}-note`" class="pt-field-label">Note</label>
                      <input
                        v-model="editForm.note"
                        :id="`pr-edit-${acc.id}-note`"
                        type="text"
                        class="pt-input pt-input-compact"
                        maxlength="120"
                        autocomplete="off"
                        spellcheck="false"
                        placeholder="Optional note"
                      >
                    </div>
                    <div class="pr-inline-edit-actions">
                      <button
                        type="submit"
                        class="pt-btn pt-btn-xs pt-btn-primary"
                        :disabled="adminBusy || isOffline"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        class="pt-btn pt-btn-xs"
                        @click="cancelEdit"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                </td>
              </tr>

              <tr v-else>
                <td>
                  <div class="pr-cell-stack">
                    <span v-if="acc.email">{{ acc.email }}</span>
                    <span v-else class="pr-unlinked-email">No email attached</span>
                    <span v-if="acc.note" class="pr-cell-sub">{{ acc.note }}</span>
                  </div>
                </td>
                <td>
                  <div v-if="acc.javaName" class="pr-cell-stack">
                    <span>{{ acc.javaName }}</span>
                    <code class="pr-cell-sub">{{ acc.javaUuid || '' }}</code>
                  </div>
                  <template v-else>&mdash;</template>
                </td>
                <td>
                  <div v-if="acc.bedrockGamertag" class="pr-cell-stack">
                    <span>{{ acc.bedrockGamertag }}</span>
                    <code class="pr-cell-sub">{{ acc.bedrockFloodgateUuid || '' }}</code>
                  </div>
                  <template v-else>&mdash;</template>
                </td>
                <td>
                  <span class="pr-badge" :class="acc.isBlocked ? 'is-blocked' : 'is-linked'">
                    {{ acc.isBlocked ? 'Blocked' : 'Active' }}
                  </span>
                </td>
                <td>
                  <div class="pr-actions">
                    <button
                      type="button"
                      class="pt-btn pt-btn-xs pr-btn-icon"
                      :class="{ 'cd-offline-disabled': isOffline }"
                      :aria-label="`Edit ${acc.javaName || acc.bedrockGamertag || acc.email || 'account'}`"
                      :title="rowBtnTitle('Edit')"
                      :disabled="isOffline || adminBusy"
                      :aria-disabled="isOffline ? 'true' : undefined"
                      @click="startEdit(acc)"
                    >
                      <i class="fa-solid fa-pen" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      class="pt-btn pt-btn-xs"
                      :class="{ 'cd-offline-disabled': isOffline }"
                      :title="rowBtnTitle()"
                      :disabled="isOffline || adminBusy"
                      :aria-disabled="isOffline ? 'true' : undefined"
                      @click="toggleBlock(acc)"
                    >
                      {{ acc.isBlocked ? 'Unblock' : 'Block' }}
                    </button>
                    <button
                      type="button"
                      class="pt-btn pt-btn-xs pt-btn-danger-outline"
                      :class="{ 'cd-offline-disabled': isOffline }"
                      :title="rowBtnTitle()"
                      :disabled="isOffline || adminBusy"
                      :aria-disabled="isOffline ? 'true' : undefined"
                      @click="deleteAccount(acc)"
                    >
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>

      <p v-if="accounts.length === 0" class="pr-empty-note" id="pr-admin-accounts-empty">
        No registered or pre-seeded accounts yet.
      </p>
    </div>
  </section>
</template>
