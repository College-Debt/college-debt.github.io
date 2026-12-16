import { reactive, ref } from 'vue';

const AUTH_HINT_KEY = 'collegedebt_auth_hint';
const SESSION_HINT_KEY = 'collegedebt_session_hint';
const AUTH_SNAPSHOT_KEY = 'collegedebt_auth_snapshot';
const SESSION_HINT_TTL_MS = 900000;
const AUTH_SNAPSHOT_TTL_MS = 604800000;
const AVATAR_CACHE_KEY = 'collegedebt_avatar_cache';
const LEGACY_AVATAR_HINT_KEY = 'collegedebt_avatar_hint';
const IDENTITY_URL = '/cdn-cgi/access/get-identity';
const SESSION_URL = '/api/session';
const AVATAR_URL = '/api/session/avatar';
const AVATAR_OK_TTL_MS = 86400000;
const AVATAR_NEG_TTL_MS = 3600000;
const AVATAR_MAX_DIM = 112;
const LOGIN_BASE_URL = '/api/login';
const LOGOUT_URL = '/cdn-cgi/access/logout';

export interface SiteAuthState {
  checked: boolean;
  authenticated: boolean;
  offline: boolean;
  email: string;
  name: string;
  isAdmin: boolean | null;
  roleLoaded: boolean;
  roleLoading: boolean;
}

interface AvatarCacheEntry {
  email?: string;
  status?: 'ok' | 'none';
  dataUrl?: string;
  ts?: number;
}

export const siteAuthState = reactive<SiteAuthState>({
  checked: false,
  authenticated: false,
  offline: false,
  email: '',
  name: '',
  isAdmin: null,
  roleLoaded: false,
  roleLoading: false,
});

export const siteAvatarUrl = ref('');

let avatarAttemptedEmail = '';
let avatarLoadedEmail = '';
let initialized = false;

function readHint(): boolean {
  try {
    return sessionStorage.getItem(AUTH_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function writeHint(signedIn: boolean): void {
  try {
    sessionStorage.setItem(AUTH_HINT_KEY, signedIn ? '1' : '0');
  } catch {
    // ignore
  }
}

function readSessionHint(email: string): { email?: string; isAdmin?: boolean; ts?: number } | null {
  try {
    const raw = sessionStorage.getItem(SESSION_HINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { email?: string; isAdmin?: boolean; ts?: number } | null;
    if (!parsed || typeof parsed.ts !== 'number') return null;
    const age = Date.now() - parsed.ts;
    if (age < 0 || age >= SESSION_HINT_TTL_MS) return null;
    if (email && parsed.email !== email) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSessionHint(email: string, isAdmin: boolean | null): void {
  if (!email) return;
  try {
    sessionStorage.setItem(
      SESSION_HINT_KEY,
      JSON.stringify({ email, isAdmin: Boolean(isAdmin), ts: Date.now() }),
    );
  } catch {
    // ignore
  }
}

function clearSessionHint(): void {
  try {
    sessionStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    // ignore
  }
}

function readAuthSnapshot(): {
  authenticated?: boolean;
  email?: string;
  name?: string;
  isAdmin?: boolean;
  ts?: number;
} | null {
  try {
    const raw = localStorage.getItem(AUTH_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      authenticated?: boolean;
      email?: string;
      name?: string;
      isAdmin?: boolean;
      ts?: number;
    } | null;
    if (!parsed || !parsed.authenticated || typeof parsed.ts !== 'number') return null;
    const age = Date.now() - parsed.ts;
    if (age < 0 || age >= AUTH_SNAPSHOT_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeAuthSnapshot(email: string, name: string, isAdmin: boolean | null): void {
  if (!email && !name) return;
  try {
    localStorage.setItem(
      AUTH_SNAPSHOT_KEY,
      JSON.stringify({
        authenticated: true,
        email: email || '',
        name: name || '',
        isAdmin: isAdmin === true,
        ts: Date.now(),
      }),
    );
  } catch {
    // ignore
  }
}

function clearAllAuthState(): void {
  writeHint(false);
  clearSessionHint();
  try {
    localStorage.removeItem(AUTH_SNAPSHOT_KEY);
  } catch {
    // ignore
  }
  window.__cdNet?.clearAllAuth();
}

function readAvatarCache(email: string | null): AvatarCacheEntry | null {
  try {
    try {
      sessionStorage.removeItem(LEGACY_AVATAR_HINT_KEY);
    } catch {
      // ignore
    }
    const raw = localStorage.getItem(AVATAR_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AvatarCacheEntry | null;
    if (!parsed || typeof parsed.ts !== 'number') return null;
    if (email && parsed.email !== email) return null;
    const age = Date.now() - parsed.ts;
    if (age < 0) return null;
    if (
      parsed.status === 'ok' &&
      typeof parsed.dataUrl === 'string' &&
      parsed.dataUrl.startsWith('data:image/') &&
      age < AVATAR_OK_TTL_MS
    ) {
      return parsed;
    }
    if (parsed.status === 'none' && age < AVATAR_NEG_TTL_MS) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeAvatarCache(entry: AvatarCacheEntry): void {
  try {
    localStorage.setItem(AVATAR_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // ignore
  }
}

function clearAvatarCache(): void {
  try {
    localStorage.removeItem(AVATAR_CACHE_KEY);
  } catch {
    // ignore
  }
  try {
    sessionStorage.removeItem(LEGACY_AVATAR_HINT_KEY);
  } catch {
    // ignore
  }
}

function syncHeaderTriggerAvatars(loaded: boolean, src: string): void {
  const root = document.documentElement;
  if (root) {
    if (loaded) root.setAttribute('data-avatar', 'ready');
    else root.removeAttribute('data-avatar');
  }
  document.querySelectorAll<HTMLElement>('.site-account-btn').forEach((btn) => {
    btn.classList.toggle('has-avatar', loaded);
  });
  document.querySelectorAll<HTMLImageElement>('.site-account-btn-photo').forEach((img) => {
    if (loaded && src) {
      if (img.getAttribute('src') !== src) img.setAttribute('src', src);
      img.hidden = false;
    } else {
      img.hidden = true;
      if (!loaded) img.removeAttribute('src');
    }
  });
}

function applyAvatarSrc(src: string): void {
  siteAvatarUrl.value = src;
  syncHeaderTriggerAvatars(true, src);
}

function clearAvatar(): void {
  avatarAttemptedEmail = '';
  avatarLoadedEmail = '';
  siteAvatarUrl.value = '';
  syncHeaderTriggerAvatars(false, '');
  clearAvatarCache();
}

function blobToAvatarDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const readRaw = () => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
          resolve(reader.result);
        } else {
          reject(new Error('Invalid avatar data URL'));
        }
      };
      reader.onerror = () => reject(reader.error || new Error('FileReader error'));
      reader.readAsDataURL(blob);
    };

    if (typeof document === 'undefined' || typeof URL?.createObjectURL !== 'function') {
      readRaw();
      return;
    }

    const objUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          URL.revokeObjectURL(objUrl);
          readRaw();
          return;
        }
        const scale = Math.min(1, AVATAR_MAX_DIM / Math.max(w, h));
        const tw = Math.max(1, Math.round(w * scale));
        const th = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = tw;
        canvas.height = th;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objUrl);
          readRaw();
          return;
        }
        ctx.drawImage(img, 0, 0, tw, th);
        URL.revokeObjectURL(objUrl);
        let compact = canvas.toDataURL('image/webp', 0.88);
        if (!compact || !compact.startsWith('data:image/webp')) {
          compact = canvas.toDataURL('image/png');
        }
        if (compact && compact.startsWith('data:image/')) {
          resolve(compact);
          return;
        }
        readRaw();
      } catch {
        URL.revokeObjectURL(objUrl);
        readRaw();
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      readRaw();
    };
    img.src = objUrl;
  });
}

async function fetchAndCacheAvatar(targetEmail: string): Promise<void> {
  try {
    const res = await fetch(AVATAR_URL, {
      credentials: 'same-origin',
      redirect: 'manual',
    });
    if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
      avatarLoadedEmail = '';
      siteAvatarUrl.value = '';
      syncHeaderTriggerAvatars(false, '');
      clearAvatarCache();
      return;
    }
    if (!res.ok) {
      avatarLoadedEmail = '';
      writeAvatarCache({ email: targetEmail, status: 'none', ts: Date.now() });
      siteAvatarUrl.value = '';
      syncHeaderTriggerAvatars(false, '');
      return;
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.startsWith('image/')) {
      avatarLoadedEmail = '';
      siteAvatarUrl.value = '';
      syncHeaderTriggerAvatars(false, '');
      return;
    }
    const blob = await res.blob();
    const dataUrl = await blobToAvatarDataUrl(blob);
    if (!siteAuthState.authenticated || siteAuthState.email !== targetEmail) return;
    avatarLoadedEmail = targetEmail;
    writeAvatarCache({ email: targetEmail, status: 'ok', dataUrl, ts: Date.now() });
    applyAvatarSrc(dataUrl);
  } catch {
    avatarLoadedEmail = '';
    siteAvatarUrl.value = '';
    syncHeaderTriggerAvatars(false, '');
  }
}

function syncAvatar(): void {
  if (!siteAuthState.authenticated || !siteAuthState.email) {
    if (!siteAuthState.checked && readHint()) {
      const preCached = readAvatarCache(null);
      if (preCached?.status === 'ok' && preCached.dataUrl) {
        applyAvatarSrc(preCached.dataUrl);
      }
      return;
    }
    if (siteAuthState.checked || !readHint()) {
      clearAvatar();
    }
    return;
  }

  const targetEmail = siteAuthState.email;
  if (avatarLoadedEmail === targetEmail || avatarAttemptedEmail === targetEmail) return;

  const cached = readAvatarCache(targetEmail);
  if (cached?.status === 'ok' && cached.dataUrl) {
    avatarAttemptedEmail = targetEmail;
    avatarLoadedEmail = targetEmail;
    applyAvatarSrc(cached.dataUrl);
    return;
  }
  if (cached?.status === 'none') {
    avatarAttemptedEmail = targetEmail;
    siteAvatarUrl.value = '';
    syncHeaderTriggerAvatars(false, '');
    return;
  }

  avatarAttemptedEmail = targetEmail;
  void fetchAndCacheAvatar(targetEmail);
}

export function syncDomAuthChrome(): void {
  const root = document.documentElement;
  if (siteAuthState.authenticated) {
    root.setAttribute('data-account', 'signed-in');
  } else if (siteAuthState.checked) {
    root.setAttribute('data-account', 'signed-out');
  } else {
    root.setAttribute('data-account', readHint() ? 'signed-in' : 'signed-out');
  }

  const label = siteAuthState.authenticated
    ? `Account menu (${siteAuthState.email || siteAuthState.name || 'signed in'})`
    : 'Account sign in';
  const title = siteAuthState.authenticated
    ? siteAuthState.name || siteAuthState.email || 'Account'
    : 'Sign in';

  document.querySelectorAll<HTMLElement>('.site-account-btn').forEach((btn) => {
    btn.setAttribute('aria-label', label);
    btn.title = title;
  });

  syncAvatar();
}

export function buildLoginHref(): string {
  const ret =
    (window.location.pathname || '/') +
    (window.location.search || '') +
    (window.location.hash || '');
  return `${LOGIN_BASE_URL}?next=${encodeURIComponent(ret)}`;
}

export const ACCOUNT_LOGOUT_URL = LOGOUT_URL;

export async function refreshSessionRole(): Promise<void> {
  if (!siteAuthState.authenticated || siteAuthState.roleLoaded || siteAuthState.roleLoading) return;
  siteAuthState.roleLoading = true;
  try {
    const res = await fetch(SESSION_URL, {
      credentials: 'same-origin',
      redirect: 'manual',
      headers: { Accept: 'application/json' },
    });
    if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
      siteAuthState.authenticated = false;
      siteAuthState.offline = false;
      siteAuthState.email = '';
      siteAuthState.name = '';
      siteAuthState.isAdmin = false;
      siteAuthState.roleLoaded = false;
      clearAllAuthState();
      syncDomAuthChrome();
      return;
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && ct.includes('application/json')) {
      const data = (await res.json()) as {
        offline?: boolean;
        viewer?: { email?: string; name?: string; isAdmin?: boolean };
      };
      if (data?.viewer) {
        siteAuthState.offline = Boolean(data.offline) || Boolean(window.__cdNet?.isOffline());
        siteAuthState.email = data.viewer.email || siteAuthState.email;
        if (data.viewer.name) siteAuthState.name = data.viewer.name;
        siteAuthState.isAdmin = Boolean(data.viewer.isAdmin);
        siteAuthState.roleLoaded = !siteAuthState.offline;
        writeSessionHint(siteAuthState.email, siteAuthState.isAdmin);
        if (!siteAuthState.offline) {
          writeAuthSnapshot(siteAuthState.email, siteAuthState.name, siteAuthState.isAdmin);
        }
        syncDomAuthChrome();
      }
    }
  } catch {
    siteAuthState.offline = true;
    syncDomAuthChrome();
  } finally {
    siteAuthState.roleLoading = false;
  }
}

export async function checkEdgeIdentity(): Promise<void> {
  const offlineSnapshot = readAuthSnapshot();
  try {
    const res = await fetch(IDENTITY_URL, {
      credentials: 'same-origin',
      redirect: 'manual',
      headers: { Accept: 'application/json' },
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && ct.includes('application/json')) {
      const data = (await res.json()) as { email?: string; name?: string };
      if (data && (data.email || data.name)) {
        siteAuthState.authenticated = true;
        siteAuthState.offline = false;
        siteAuthState.email = String(data.email || '').trim().toLowerCase();
        siteAuthState.name = String(
          data.name || (siteAuthState.email ? siteAuthState.email.split('@')[0] : ''),
        ).trim();
        const hint = readSessionHint(siteAuthState.email);
        if (hint && typeof hint.isAdmin === 'boolean') {
          siteAuthState.isAdmin = hint.isAdmin;
        } else if (offlineSnapshot && offlineSnapshot.email === siteAuthState.email) {
          siteAuthState.isAdmin = Boolean(offlineSnapshot.isAdmin);
        }
        writeHint(true);
        writeAuthSnapshot(siteAuthState.email, siteAuthState.name, siteAuthState.isAdmin);
      } else {
        siteAuthState.authenticated = false;
        siteAuthState.offline = false;
        siteAuthState.email = '';
        siteAuthState.name = '';
        siteAuthState.isAdmin = null;
        siteAuthState.roleLoaded = false;
        clearAllAuthState();
      }
    } else if (
      res.type === 'opaqueredirect' ||
      res.status === 401 ||
      res.status === 403 ||
      res.status === 204
    ) {
      siteAuthState.authenticated = false;
      siteAuthState.offline = false;
      siteAuthState.email = '';
      siteAuthState.name = '';
      siteAuthState.isAdmin = null;
      siteAuthState.roleLoaded = false;
      clearAllAuthState();
    } else if (offlineSnapshot) {
      siteAuthState.authenticated = true;
      siteAuthState.offline = true;
      siteAuthState.email = offlineSnapshot.email || '';
      siteAuthState.name = offlineSnapshot.name || offlineSnapshot.email || '';
      siteAuthState.isAdmin = Boolean(offlineSnapshot.isAdmin);
      writeHint(true);
    } else {
      siteAuthState.authenticated = false;
      siteAuthState.offline = false;
    }
  } catch {
    if (offlineSnapshot) {
      siteAuthState.authenticated = true;
      siteAuthState.offline = true;
      siteAuthState.email = offlineSnapshot.email || '';
      siteAuthState.name = offlineSnapshot.name || offlineSnapshot.email || '';
      siteAuthState.isAdmin = Boolean(offlineSnapshot.isAdmin);
      writeHint(true);
      writeSessionHint(siteAuthState.email, siteAuthState.isAdmin);
    } else {
      siteAuthState.authenticated = false;
      siteAuthState.offline = false;
      writeHint(false);
    }
  } finally {
    siteAuthState.checked = true;
    syncDomAuthChrome();
    if (siteAuthState.authenticated && !window.__cdNet?.isOffline()) {
      void refreshSessionRole();
    }
  }
}

export function signOutCleanup(): void {
  clearAllAuthState();
  clearAvatar();
}

export function initSiteAuth(): void {
  if (initialized) return;
  initialized = true;

  const initialSnapshot = readAuthSnapshot();
  if (initialSnapshot) {
    siteAuthState.authenticated = true;
    siteAuthState.offline = Boolean(window.__cdNet?.isOffline());
    siteAuthState.email = initialSnapshot.email || '';
    siteAuthState.name = initialSnapshot.name || initialSnapshot.email || '';
    siteAuthState.isAdmin = Boolean(initialSnapshot.isAdmin);
    writeHint(true);
    writeSessionHint(siteAuthState.email, siteAuthState.isAdmin);
  }

  syncDomAuthChrome();

  window.addEventListener('collegedebt:authchange', (e: Event) => {
    const detail = ((e as CustomEvent<Record<string, unknown>>).detail || {}) as {
      authenticated?: boolean;
      email?: string;
      name?: string;
      isAdmin?: boolean;
    };
    siteAuthState.checked = true;
    siteAuthState.authenticated = Boolean(detail.authenticated);
    if (siteAuthState.authenticated) {
      siteAuthState.email = String(detail.email || siteAuthState.email || '').trim().toLowerCase();
      const nextName = String(detail.name || '').trim();
      if (nextName) siteAuthState.name = nextName;
      if (typeof detail.isAdmin === 'boolean') {
        siteAuthState.isAdmin = detail.isAdmin;
        siteAuthState.roleLoaded = true;
        writeSessionHint(siteAuthState.email, siteAuthState.isAdmin);
      }
      writeHint(true);
      writeAuthSnapshot(siteAuthState.email, siteAuthState.name, siteAuthState.isAdmin);
    } else {
      siteAuthState.offline = false;
      siteAuthState.email = '';
      siteAuthState.name = '';
      siteAuthState.isAdmin = false;
      siteAuthState.roleLoaded = false;
      clearAllAuthState();
    }
    syncDomAuthChrome();
  });

  window.addEventListener('collegedebt:netchange', (e: Event) => {
    const isNowOffline = Boolean((e as CustomEvent<{ offline?: boolean }>).detail?.offline);
    siteAuthState.offline = isNowOffline;
    syncDomAuthChrome();
    if (!isNowOffline) {
      siteAuthState.roleLoaded = false;
      void checkEdgeIdentity();
    }
  });

  void checkEdgeIdentity();
}
