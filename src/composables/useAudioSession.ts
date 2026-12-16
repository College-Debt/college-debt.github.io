import { ref } from 'vue';
import { fetchAccessIdentity } from '@/composables/useIdentity';

export interface AudioIdentityState {
  checked: boolean;
  authenticated: boolean;
  offline: boolean;
  email: string;
  name: string;
  isAdmin: boolean;
}

const SESSION_URL = '/api/session';
const AUTH_SNAPSHOT_KEY = 'collegedebt_auth_snapshot';

export function useAudioSession() {
  const identity = ref<AudioIdentityState>({
    checked: false,
    authenticated: false,
    offline: false,
    email: '',
    name: '',
    isAdmin: false,
  });

  async function checkIdentity(): Promise<AudioIdentityState> {
    const next: AudioIdentityState = {
      checked: false,
      authenticated: false,
      offline: false,
      email: '',
      name: '',
      isAdmin: false,
    };

    const accessId = await fetchAccessIdentity();
    next.email = accessId.email;
    next.name = accessId.name;

    let unauthorized = false;
    try {
      const sessRes = await fetch(SESSION_URL, {
        credentials: 'same-origin',
        redirect: 'manual',
      });
      if (sessRes.type === 'opaqueredirect' || sessRes.status === 401 || sessRes.status === 403) {
        next.authenticated = false;
        unauthorized = true;
        window.__cdNet?.clearAllAuth();
      } else if (sessRes.ok) {
        const sess = (await sessRes.json()) as {
          authenticated?: boolean;
          viewer?: { email?: string; name?: string; isAdmin?: boolean };
        };
        if (sess?.authenticated && sess.viewer) {
          next.authenticated = true;
          next.email = (sess.viewer.email || next.email || '').toLowerCase();
          next.name = next.name || sess.viewer.name || '';
          next.isAdmin = Boolean(sess.viewer.isAdmin);
        }
      }
    } catch {
      // Fall back to snapshot below when network fails.
    }

    if (!next.authenticated && !unauthorized) {
      try {
        const snapRaw = localStorage.getItem(AUTH_SNAPSHOT_KEY);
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
            next.authenticated = true;
            next.offline = true;
            next.email = snap.email || next.email;
            next.name = next.name || snap.name || snap.email || '';
            next.isAdmin = Boolean(snap.isAdmin);
          }
        }
      } catch {
        // ignore
      }
    }

    next.checked = true;
    identity.value = next;
    return next;
  }

  return { identity, checkIdentity };
}
