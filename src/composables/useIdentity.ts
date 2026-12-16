import { ref } from 'vue';

export interface AccessIdentity {
  name: string;
  email: string;
}

const IDENTITY_URL = '/cdn-cgi/access/get-identity';
const AVATAR_CACHE_KEY = 'collegedebt_avatar_cache';
const AVATAR_URL = '/api/session/avatar';

export async function fetchAccessIdentity(): Promise<AccessIdentity> {
  try {
    const res = await fetch(IDENTITY_URL, { credentials: 'same-origin' });
    if (!res.ok) return { name: '', email: '' };
    const json = (await res.json()) as { name?: string; email?: string } | null;
    if (!json || typeof json !== 'object') return { name: '', email: '' };
    return {
      name: (json.name || '').trim(),
      email: (json.email || '').trim().toLowerCase(),
    };
  } catch {
    return { name: '', email: '' };
  }
}

export function readCachedAvatar(email: string): string {
  try {
    const raw = localStorage.getItem(AVATAR_CACHE_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw) as {
      email?: string;
      status?: string;
      dataUrl?: string;
    } | null;
    if (
      parsed &&
      parsed.status === 'ok' &&
      typeof parsed.dataUrl === 'string' &&
      parsed.dataUrl.startsWith('data:image/') &&
      (!email || !parsed.email || parsed.email === email)
    ) {
      return parsed.dataUrl;
    }
  } catch {
    // Ignore storage read errors.
  }
  return '';
}

export function useAvatarLoader() {
  const avatarUrl = ref('');

  async function loadAvatar(email: string): Promise<void> {
    const cached = readCachedAvatar(email);
    if (cached) {
      avatarUrl.value = cached;
      return;
    }

    try {
      const res = await fetch(AVATAR_URL, { credentials: 'same-origin' });
      if (!res.ok) return;
      const blob = await res.blob();
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => resolve('');
        reader.readAsDataURL(blob);
      });
      if (dataUrl) {
        avatarUrl.value = dataUrl;
      }
    } catch {
      // Avatar is non-critical; fallback icon remains visible.
    }
  }

  return { avatarUrl, loadAvatar };
}
