export interface PackStatus {
  limitBytes: number;
  releaseZipBytes: number;
  sourceAudioBytes: number;
  exceedsServerLimit: boolean;
  downloadUrl?: string;
}

export interface CachedPackPayload {
  packStatus: PackStatus;
  limits?: Record<string, number> | null;
  ts: number;
}

const PACK_CACHE_KEY = 'collegedebt_audio_pack_cache';
const PACK_CACHE_TTL_MS = 15 * 60 * 1000;

export function readPackCache(): CachedPackPayload | null {
  try {
    const raw = localStorage.getItem(PACK_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedPackPayload | null;
    if (!parsed || typeof parsed.ts !== 'number' || !parsed.packStatus) return null;
    const age = Date.now() - parsed.ts;
    if (age < 0 || age >= PACK_CACHE_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writePackCache(data: { packStatus?: PackStatus; limits?: Record<string, number> | null }): void {
  if (!data?.packStatus) return;
  try {
    const existing = readPackCache();
    localStorage.setItem(
      PACK_CACHE_KEY,
      JSON.stringify({
        packStatus: data.packStatus,
        limits: data.limits || existing?.limits || null,
        ts: Date.now(),
      }),
    );
  } catch {
    // ignore
  }
}

export function formatBytes(bytes: number): string {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

export function formatDuration(sec: number): string {
  const totalMs = Math.max(0, Math.round((Number(sec) || 0) * 1000));
  const mins = Math.floor(totalMs / 60000);
  const remMs = totalMs - mins * 60000;
  const whole = Math.floor(remMs / 1000);
  const ms = remMs - whole * 1000;
  const msStr = ms < 10 ? `00${ms}` : ms < 100 ? `0${ms}` : String(ms);
  return `${mins}:${whole < 10 ? '0' : ''}${whole}.${msStr}`;
}

export function setSystemMediaMetadata(
  meta: { title?: string; artist?: string; album?: string } | null,
): void {
  if (typeof navigator === 'undefined' || !navigator.mediaSession) return;
  if (typeof window.MediaMetadata !== 'function') return;
  if (!meta) {
    try {
      navigator.mediaSession.metadata = null;
    } catch {
      // ignore
    }
    return;
  }
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: String(meta.title || '').trim() || 'Untitled Track',
      artist: String(meta.artist || '').trim() || 'College Debt SMP',
      album: String(meta.album || '').trim() || 'College Debt SMP',
    });
  } catch {
    // ignore
  }
}

export function resetInlineAudioPlayers(
  container: ParentNode | null | undefined,
  activeAudio: HTMLAudioElement | null,
): void {
  if (!container) return;
  container.querySelectorAll('audio').forEach((el) => {
    if (el !== activeAudio && !el.paused) {
      el.pause();
    }
  });
}
