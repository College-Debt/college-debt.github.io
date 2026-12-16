import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { CdWasmOggEncoder } from '@/env';
import {
  formatBytes,
  formatDuration,
  resetInlineAudioPlayers,
  setSystemMediaMetadata,
} from '@/lib/audio/format';

const OGG_WASM_URL = '/vendor/wasm-media-encoders/ogg.wasm';

let cachedOggEncoderPromise: Promise<CdWasmOggEncoder> | null = null;

async function getOggEncoder(): Promise<CdWasmOggEncoder> {
  if (!window.WasmMediaEncoder || typeof window.WasmMediaEncoder.createEncoder !== 'function') {
    throw new Error('Ogg Vorbis encoder library failed to load.');
  }
  if (!cachedOggEncoderPromise) {
    cachedOggEncoderPromise = window.WasmMediaEncoder.createEncoder('audio/ogg', OGG_WASM_URL).catch(
      (err) => {
        cachedOggEncoderPromise = null;
        throw err;
      },
    );
  }
  return cachedOggEncoderPromise;
}

function computePeaks(audioBuffer: AudioBuffer, numBuckets: number): Float32Array {
  const ch0 = audioBuffer.getChannelData(0);
  const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : null;
  const step = Math.max(1, Math.floor(ch0.length / numBuckets));
  const peaks = new Float32Array(numBuckets);
  for (let i = 0; i < numBuckets; i++) {
    const start = i * step;
    const end = Math.min(ch0.length, start + step);
    let peak = 0;
    for (let j = start; j < end; j++) {
      let s = Math.abs(ch0[j]);
      if (ch1) s = Math.max(s, Math.abs(ch1[j]));
      if (s > peak) peak = s;
    }
    peaks[i] = peak;
  }
  return peaks;
}

function computeBufferPeak(audioBuffer: AudioBuffer, startSec: number, endSec: number): number {
  const sr = audioBuffer.sampleRate;
  const sIdx = Math.max(0, Math.floor(startSec * sr));
  const eIdx = Math.min(audioBuffer.length, Math.ceil(endSec * sr));
  let peak = 0;
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    const data = audioBuffer.getChannelData(ch);
    for (let i = sIdx; i < eIdx; i++) {
      const v = Math.abs(data[i]);
      if (v > peak) peak = v;
    }
  }
  return peak;
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function shouldUseAudioBufferPlayback(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isGecko = /Firefox\/|FxiOS\/|Gecko\/\d/i.test(ua);
  const isChromium = /Chrome\/|Chromium\/|CriOS\/|Edg\/|EdgA\/|EdgiOS\/|OPR\/|Android/i.test(ua);
  if (isGecko || isChromium) return false;
  return /AppleWebKit\/|Safari\//i.test(ua);
}

export interface AudioEditorOptions {
  maxSeconds: number;
  maxBytes: number;
  trimStep: number;
  seekStep: number;
  mediaAlbum: string;
  forceMono?: boolean;
  vbrQuality?: number;
}

export interface EncodedAudioResult {
  blob: Blob;
  durationSeconds: number;
  byteLength: number;
  channels: number;
  sampleRate: number;
}

export function useAudioEditor(options: AudioEditorOptions) {
  const maxSeconds = ref(options.maxSeconds || 360);
  const maxBytes = ref(options.maxBytes || 10 * 1024 * 1024);
  const trimStep = options.trimStep;
  const seekStep = options.seekStep;
  const forceMono = Boolean(options.forceMono);
  const vbrQuality = typeof options.vbrQuality === 'number' ? options.vbrQuality : 3.0;

  const hasAudio = ref(false);
  const fileName = ref('');
  const totalDuration = ref(0);
  const startSec = ref(0);
  const endSec = ref(0);
  const playheadSec = ref(0);
  const gainDb = ref(0);
  const normalize = ref(true);
  const fadeEdges = ref(true);
  const mono = ref(true);
  const playing = ref(false);
  const paused = ref(false);
  const repeat = ref(false);
  const canvasCursor = ref<'pointer' | 'ew-resize'>('pointer');

  const trimDuration = computed(() => Math.max(0, endSec.value - startSec.value));
  const overLimit = computed(() => trimDuration.value > maxSeconds.value + 0.05);
  const relPlayheadSec = computed(() =>
    Math.max(0, Math.min(trimDuration.value, playheadSec.value - startSec.value)),
  );
  const playheadPct = computed(() => {
    if (!hasAudio.value || totalDuration.value <= 0) return 0;
    return Math.max(0, Math.min(100, (playheadSec.value / totalDuration.value) * 100));
  });

  const useBufferPlayback = shouldUseAudioBufferPlayback();

  // Imperative Web Audio / Media / Canvas internals
  let canvasEl: HTMLCanvasElement | null = null;
  let seekRailEl: HTMLElement | null = null;
  let audioEl: HTMLAudioElement | null = null;
  let sourceNode: AudioBufferSourceNode | null = null;
  let audioBuffer: AudioBuffer | null = null;
  let objectUrl = '';
  let fullPeak = 1;
  let peaks: Float32Array | null = null;
  let peakCount = 0;
  let pauseSec = 0;
  let playStartCtxTime = 0;
  let playStartOffset = 0;
  let playGeneration = 0;
  let audioCtx: AudioContext | null = null;
  let mediaSource: MediaElementAudioSourceNode | null = null;
  let gainNode: GainNode | null = null;
  let limiterNode: DynamicsCompressorNode | null = null;
  let rafId: number | null = null;
  let accentRafId: number | null = null;
  let lastRenderedAccent = '';
  let dragging: 'playhead' | 'start' | 'end' | null = null;
  let pendingSeekFlush = false;
  let mediaTitle = '';
  let mediaArtist = '';
  let mediaAlbum = options.mediaAlbum || 'College Debt SMP';
  let lastMediaPosSyncMs = 0;
  let lastMediaPlaybackState: MediaSessionPlaybackState | null = null;

  let resizeObserver: ResizeObserver | null = null;
  let themeObserver: MutationObserver | null = null;
  let darkMq: MediaQueryList | null = null;
  let reducedMotionMq: MediaQueryList | null = null;

  function ensureAudioCtx(): AudioContext {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Your browser does not support Web Audio.');
    }
    if (!audioCtx || audioCtx.state === 'closed') {
      audioCtx = new AudioCtx();
    }
    return audioCtx;
  }

  function stopActiveSourceNode(): void {
    if (!sourceNode) return;
    const src = sourceNode;
    sourceNode = null;
    src.onended = null;
    try {
      src.stop();
    } catch {
      // ignore
    }
    try {
      src.disconnect();
    } catch {
      // ignore
    }
  }

  function teardownAudioNodes(): void {
    stopActiveSourceNode();
    if (mediaSource) {
      try {
        mediaSource.disconnect();
      } catch {
        // ignore
      }
      mediaSource = null;
    }
    if (gainNode) {
      try {
        gainNode.disconnect();
      } catch {
        // ignore
      }
      gainNode = null;
    }
    if (limiterNode) {
      try {
        limiterNode.disconnect();
      } catch {
        // ignore
      }
      limiterNode = null;
    }
  }

  function teardownMediaElement(): void {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (audioEl) {
      try {
        audioEl.onended = null;
        audioEl.pause();
        audioEl.removeAttribute('src');
        audioEl.load();
      } catch {
        // ignore
      }
      audioEl = null;
    }
    teardownAudioNodes();
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
      objectUrl = '';
    }
  }

  function getPreviewGainLinear(): number {
    const userGain = Math.pow(10, gainDb.value / 20);
    if (!normalize.value || !audioBuffer) return userGain;
    const peak = computeBufferPeak(audioBuffer, startSec.value, endSec.value);
    if (peak <= 0.0001) return userGain;
    return (0.891 / peak) * userGain;
  }

  function getVisualWaveformScale(): number {
    const userGain = Math.pow(10, gainDb.value / 20);
    if (!normalize.value || !audioBuffer) return userGain;
    const basePeak = fullPeak > 0.0001 ? fullPeak : 1;
    return (0.891 / basePeak) * userGain;
  }

  function syncLiveGain(): void {
    if (gainNode && audioCtx && playing.value && dragging !== 'playhead') {
      gainNode.gain.setValueAtTime(getPreviewGainLinear(), audioCtx.currentTime);
    }
  }

  function muteLiveGain(): void {
    if (gainNode && audioCtx) {
      const now = audioCtx.currentTime;
      gainNode.gain.cancelScheduledValues(now);
      gainNode.gain.setValueAtTime(0, now);
    }
  }

  function fadeInLiveGain(afterSeek = false): void {
    if (!gainNode || !audioCtx) return;
    const now = audioCtx.currentTime;
    const target = getPreviewGainLinear();
    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setValueAtTime(0, now);
    if (!useBufferPlayback && afterSeek) {
      gainNode.gain.setValueAtTime(0, now + 0.025);
      gainNode.gain.linearRampToValueAtTime(target, now + 0.037);
    } else {
      gainNode.gain.linearRampToValueAtTime(target, now + 0.008);
    }
  }

  function waitForAudioSeekReady(el: HTMLAudioElement, targetSec: number, gen: number): Promise<boolean> {
    return new Promise((resolve) => {
      const diff = Math.abs(Number(el.currentTime) - targetSec);
      const needSeek = diff > 0.005;
      if (!needSeek && !el.seeking) {
        resolve(false);
        return;
      }
      let done = false;
      let timer = 0;
      const finish = () => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        el.removeEventListener('seeked', finish);
        el.removeEventListener('error', finish);
        resolve(true);
      };
      el.addEventListener('seeked', finish);
      el.addEventListener('error', finish);
      if (needSeek) {
        try {
          el.currentTime = targetSec;
        } catch {
          finish();
          return;
        }
      }
      if (gen !== playGeneration) {
        finish();
        return;
      }
      timer = window.setTimeout(finish, el.seeking ? 350 : 40);
    });
  }

  function getAbsolutePlayheadSec(): number {
    if (dragging === 'playhead') {
      return Math.max(startSec.value, Math.min(endSec.value, pauseSec));
    }
    if (useBufferPlayback) {
      if (playing.value && audioCtx) {
        const elapsed = Math.max(0, audioCtx.currentTime - playStartCtxTime);
        return Math.max(startSec.value, Math.min(endSec.value, playStartOffset + elapsed));
      }
    } else if (playing.value && audioEl && Number.isFinite(audioEl.currentTime)) {
      return Math.max(startSec.value, Math.min(endSec.value, Number(audioEl.currentTime)));
    }
    return Math.max(startSec.value, Math.min(endSec.value, pauseSec));
  }

  function syncPlayheadRef(): void {
    playheadSec.value = getAbsolutePlayheadSec();
  }

  function syncMediaSessionMetadata(): void {
    if (!audioBuffer) {
      setSystemMediaMetadata(null);
      return;
    }
    setSystemMediaMetadata({
      title: (mediaTitle || fileName.value || 'Untitled Track').trim(),
      artist: mediaArtist.trim() || 'College Debt SMP',
      album: mediaAlbum || 'College Debt SMP',
    });
  }

  function syncMediaSession(forcePosition = false): void {
    if (typeof navigator === 'undefined' || !navigator.mediaSession) return;
    const ms = navigator.mediaSession;
    if (!audioBuffer) {
      if (lastMediaPlaybackState !== 'none') {
        lastMediaPlaybackState = 'none';
        try {
          ms.playbackState = 'none';
        } catch {
          // ignore
        }
      }
      if (typeof ms.setPositionState === 'function') {
        try {
          ms.setPositionState();
        } catch {
          // ignore
        }
      }
      return;
    }
    const nextPlaybackState: MediaSessionPlaybackState = playing.value ? 'playing' : 'paused';
    if (forcePosition || lastMediaPlaybackState !== nextPlaybackState) {
      lastMediaPlaybackState = nextPlaybackState;
      try {
        ms.playbackState = nextPlaybackState;
      } catch {
        // ignore
      }
    }

    if (typeof ms.setPositionState !== 'function') return;
    const nowMs = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    if (!forcePosition && nowMs - lastMediaPosSyncMs < 950) return;
    lastMediaPosSyncMs = nowMs;

    const dur = Math.max(0.01, trimDuration.value);
    const rel = Math.max(0, Math.min(dur, getAbsolutePlayheadSec() - startSec.value));
    try {
      ms.setPositionState({ duration: dur, playbackRate: 1, position: rel });
    } catch {
      // ignore
    }
  }

  function bindMediaSessionHandlers(): void {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaSession ||
      typeof navigator.mediaSession.setActionHandler !== 'function'
    ) {
      return;
    }
    const ms = navigator.mediaSession;
    const setHandler = (action: MediaSessionAction, fn: MediaSessionActionHandler) => {
      try {
        ms.setActionHandler(action, fn);
      } catch {
        // ignore
      }
    };
    setHandler('play', () => {
      if (!audioBuffer || playing.value) return;
      void togglePlayPause();
    });
    setHandler('pause', () => {
      if (audioBuffer) pausePlayback();
    });
    setHandler('stop', () => {
      if (audioBuffer) stopPlayback();
    });
    setHandler('previoustrack', () => {
      if (audioBuffer) stepBack();
    });
    setHandler('seekbackward', (details) => {
      if (!audioBuffer) return;
      const offset =
        details && typeof details.seekOffset === 'number' && details.seekOffset > 0
          ? details.seekOffset
          : seekStep;
      seekBy(-offset);
    });
    setHandler('seekforward', (details) => {
      if (!audioBuffer) return;
      const offset =
        details && typeof details.seekOffset === 'number' && details.seekOffset > 0
          ? details.seekOffset
          : seekStep;
      seekBy(offset);
    });
    setHandler('seekto', (details) => {
      if (!audioBuffer || !details || typeof details.seekTime !== 'number') return;
      const dur = trimDuration.value;
      const rel = Math.max(0, Math.min(dur, details.seekTime));
      seekTo(startSec.value + rel);
    });
  }

  function drawWaveform(): void {
    syncPlayheadRef();
    if (!canvasEl) return;
    const rect = canvasEl.getBoundingClientRect();
    const cssW = Math.max(280, Math.round(rect.width || canvasEl.clientWidth || 600));
    const cssH = 132;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);

    if (canvasEl.width !== targetW || canvasEl.height !== targetH) {
      canvasEl.width = targetW;
      canvasEl.height = targetH;
    }

    if (audioBuffer) {
      const desiredBuckets = Math.max(120, Math.min(480, Math.floor(cssW / 3)));
      if (!peaks || peakCount !== desiredBuckets) {
        peaks = computePeaks(audioBuffer, desiredBuckets);
        peakCount = desiredBuckets;
      }
    }

    const ctx = canvasEl.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const mid = cssH / 2;

    if (!audioBuffer || !peaks) {
      ctx.fillStyle = 'rgba(128,128,128,0.16)';
      ctx.fillRect(0, Math.floor(mid), cssW, 1);
      return;
    }

    const totalDur = audioBuffer.duration || 1;
    const startX = Math.round((startSec.value / totalDur) * cssW);
    const endX = Math.round((endSec.value / totalDur) * cssW);
    const gainScale = Math.min(2.2, Math.max(0.25, getVisualWaveformScale()));

    ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
    if (startX > 0) ctx.fillRect(0, 0, startX, cssH);
    if (endX < cssW) ctx.fillRect(endX, 0, cssW - endX, cssH);

    ctx.fillStyle = 'rgba(128, 128, 128, 0.18)';
    ctx.fillRect(0, Math.floor(mid), cssW, 1);

    const accent =
      getComputedStyle(document.documentElement).getPropertyValue('--brand-accent').trim() || '#0a4651';
    lastRenderedAccent = accent;
    const barCount = peaks.length;
    const slotW = cssW / barCount;
    const barW = Math.max(1, Math.floor(slotW - 1));

    for (let i = 0; i < barCount; i++) {
      const x = Math.round(i * slotW);
      const inSelection = x >= startX && x <= endX;
      const amp = Math.min(1, peaks[i] * gainScale);
      let barH = Math.max(2, Math.round(amp * (cssH - 18)));
      if (barH % 2 !== 0) barH += 1;
      ctx.fillStyle = inSelection ? accent : 'rgba(128, 128, 128, 0.45)';
      ctx.fillRect(x, Math.round(mid - barH / 2), barW, barH);
    }

    ctx.fillStyle = '#d97706';
    ctx.fillRect(Math.max(0, startX - 1), 0, 2, cssH);
    ctx.fillRect(Math.min(cssW - 2, endX - 1), 0, 2, cssH);
  }

  function ensurePlaybackGraph(): void {
    if (!useBufferPlayback && !audioEl) return;
    const actx = ensureAudioCtx();
    const needNodes = useBufferPlayback ? !gainNode || !limiterNode : !mediaSource;
    if (needNodes) {
      gainNode = actx.createGain();
      limiterNode = actx.createDynamicsCompressor();
      limiterNode.threshold.value = -1.5;
      limiterNode.ratio.value = 12;
      limiterNode.attack.value = 0.002;
      limiterNode.release.value = 0.08;

      if (!useBufferPlayback && audioEl) {
        mediaSource = actx.createMediaElementSource(audioEl);
        mediaSource.connect(gainNode);
      }
      gainNode.connect(limiterNode);
      limiterNode.connect(actx.destination);
    }
    syncLiveGain();
  }

  function stopPlayback(): void {
    playGeneration++;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    playing.value = false;
    paused.value = false;
    pauseSec = startSec.value;
    muteLiveGain();
    if (useBufferPlayback) {
      teardownAudioNodes();
    } else {
      pendingSeekFlush = true;
      if (audioEl) {
        try {
          audioEl.pause();
          if (Math.abs(Number(audioEl.currentTime) - startSec.value) > 0.005) {
            audioEl.currentTime = startSec.value;
          }
        } catch {
          // ignore
        }
      }
    }
    syncPlayheadRef();
    drawWaveform();
    syncMediaSession(true);
  }

  function pausePlayback(): void {
    if (!playing.value) return;
    const cur = getAbsolutePlayheadSec();
    playGeneration++;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    playing.value = false;
    paused.value = true;
    pauseSec = Math.min(endSec.value, Math.max(startSec.value, cur || startSec.value));
    muteLiveGain();
    if (useBufferPlayback) {
      teardownAudioNodes();
    } else if (audioEl) {
      try {
        audioEl.pause();
      } catch {
        // ignore
      }
    }
    syncPlayheadRef();
    drawWaveform();
    syncMediaSession(true);
  }

  function startTickLoop(gen: number): void {
    if (rafId !== null) cancelAnimationFrame(rafId);
    const tick = () => {
      if (!playing.value || gen !== playGeneration) return;
      if (useBufferPlayback) {
        if (!audioCtx) return;
        const cur = getAbsolutePlayheadSec();
        if (dragging !== 'playhead' && cur >= endSec.value - 0.01) {
          if (repeat.value) {
            void startFromPosition(startSec.value);
            return;
          }
          stopPlayback();
          return;
        }
      } else {
        if (!audioEl) return;
        if (
          dragging !== 'playhead' &&
          !audioEl.seeking &&
          (audioEl.currentTime >= endSec.value - 0.02 || audioEl.ended)
        ) {
          if (repeat.value) {
            pendingSeekFlush = true;
            muteLiveGain();
            audioEl.currentTime = startSec.value;
            pauseSec = startSec.value;
            if (audioEl.paused) {
              void audioEl.play().catch(() => {});
            }
            syncPlayheadRef();
            syncMediaSession(true);
            rafId = requestAnimationFrame(tick);
            return;
          }
          stopPlayback();
          return;
        }
      }
      // The playhead pin and seek line are DOM overlays; only sync playhead state on
      // animation frames instead of redrawing all waveform canvas bars at 60-120Hz.
      syncPlayheadRef();
      syncMediaSession(false);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  async function startFromPosition(offsetSec: number): Promise<void> {
    if (!audioBuffer || (!useBufferPlayback && !audioEl)) return;
    const gen = ++playGeneration;
    const actx = ensureAudioCtx();
    if (actx.state === 'suspended') {
      await actx.resume();
    }
    if (gen !== playGeneration) return;

    if (useBufferPlayback) {
      teardownAudioNodes();
    }
    ensurePlaybackGraph();
    resetInlineAudioPlayers(document, null);
    bindMediaSessionHandlers();
    syncMediaSessionMetadata();
    muteLiveGain();

    const bufDur = audioBuffer.duration;

    if (useBufferPlayback) {
      const maxPlayable = Math.max(0, Math.min(bufDur - 0.01, endSec.value - 0.01));
      const safeStart = Math.max(0, Math.min(maxPlayable, offsetSec));

      const src = actx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(gainNode!);
      src.onended = () => {
        if (!playing.value || gen !== playGeneration || src !== sourceNode) return;
        if (repeat.value) {
          void startFromPosition(startSec.value);
        } else {
          stopPlayback();
        }
      };

      const now = actx.currentTime;
      playStartCtxTime = now;
      playStartOffset = safeStart;
      pauseSec = safeStart;
      sourceNode = src;
      playing.value = true;
      paused.value = false;

      src.start(0, safeStart);
      fadeInLiveGain(false);

      syncPlayheadRef();
      syncMediaSession(true);
      startTickLoop(gen);
      return;
    }

    const el = audioEl!;
    const safeStart = Math.max(0, Math.min(bufDur - 0.05, offsetSec));
    playing.value = true;
    paused.value = false;

    const didSeek = await waitForAudioSeekReady(el, safeStart, gen);
    if (gen !== playGeneration) return;

    const flushNeeded = didSeek || pendingSeekFlush;
    pendingSeekFlush = false;
    pauseSec = Number.isFinite(el.currentTime) ? Number(el.currentTime) : safeStart;
    syncPlayheadRef();
    syncMediaSession(true);

    try {
      await el.play();
    } catch {
      if (gen === playGeneration) stopPlayback();
      return;
    }
    if (gen !== playGeneration) return;

    fadeInLiveGain(flushNeeded);
    syncMediaSession(true);
    startTickLoop(gen);
  }

  function seekTo(targetSec: number, seekOpts?: { deferMediaSeek?: boolean }): void {
    if (!audioBuffer) return;
    const deferMediaSeek = Boolean(seekOpts?.deferMediaSeek);
    const maxPos = Math.max(startSec.value, endSec.value - 0.05);
    const clamped = Math.max(startSec.value, Math.min(maxPos, Number(targetSec) || startSec.value));
    pauseSec = clamped;
    if (!playing.value) {
      paused.value = clamped > startSec.value + 0.02;
    } else if (useBufferPlayback && !deferMediaSeek) {
      void startFromPosition(clamped);
      return;
    }
    if (!useBufferPlayback && !deferMediaSeek && audioEl) {
      pendingSeekFlush = true;
      if (playing.value) muteLiveGain();
      try {
        audioEl.currentTime = clamped;
      } catch {
        // ignore
      }
    }
    syncPlayheadRef();
    drawWaveform();
    syncMediaSession(true);
  }

  function seekBy(deltaSec: number): void {
    if (!audioBuffer) return;
    seekTo(getAbsolutePlayheadSec() + deltaSec);
  }

  function stepBack(): void {
    if (!audioBuffer) return;
    pauseSec = startSec.value;
    if (playing.value) {
      seekTo(startSec.value);
      return;
    }
    if (!useBufferPlayback) {
      pendingSeekFlush = true;
      muteLiveGain();
      if (audioEl) {
        try {
          audioEl.currentTime = startSec.value;
        } catch {
          // ignore
        }
      }
    }
    paused.value = false;
    syncPlayheadRef();
    drawWaveform();
    syncMediaSession(true);
  }

  function toggleRepeat(): void {
    repeat.value = !repeat.value;
  }

  async function togglePlayPause(): Promise<void> {
    if (!audioBuffer) return;
    if (playing.value) {
      pausePlayback();
      return;
    }
    let resumeFrom = paused.value ? pauseSec : startSec.value;
    if (resumeFrom < startSec.value || resumeFrom >= endSec.value - 0.05) {
      resumeFrom = startSec.value;
    }
    await startFromPosition(resumeFrom);
  }

  function setTrimRange(nextStart: number, nextEnd: number): void {
    if (!audioBuffer) return;
    const prevStart = startSec.value;
    const total = audioBuffer.duration;
    const s = Math.max(0, Math.min(total - 0.01, Number(nextStart) || 0));
    const e = Math.max(s + 0.01, Math.min(total, Number(nextEnd) || total));
    startSec.value = Math.round(s * 100) / 100;
    endSec.value = Math.round(e * 100) / 100;

    syncLiveGain();

    if (paused.value) {
      if (
        Math.abs(startSec.value - prevStart) > 0.001 ||
        pauseSec < startSec.value ||
        pauseSec >= endSec.value
      ) {
        pauseSec = startSec.value;
        if (!useBufferPlayback) {
          pendingSeekFlush = true;
          if (audioEl) {
            try {
              audioEl.currentTime = startSec.value;
            } catch {
              // ignore
            }
          }
        }
      }
    } else if (playing.value) {
      const cur = getAbsolutePlayheadSec();
      if (useBufferPlayback) {
        if (Math.abs(startSec.value - prevStart) > 0.05 || cur < startSec.value) {
          void startFromPosition(startSec.value);
          return;
        }
        if (cur >= endSec.value) {
          if (repeat.value) {
            void startFromPosition(startSec.value);
          } else {
            stopPlayback();
          }
          return;
        }
      } else if (audioEl) {
        if (Math.abs(startSec.value - prevStart) > 0.05 || cur < startSec.value) {
          muteLiveGain();
          pendingSeekFlush = true;
          audioEl.currentTime = startSec.value;
        } else if (cur >= endSec.value) {
          if (repeat.value) {
            muteLiveGain();
            pendingSeekFlush = true;
            audioEl.currentTime = startSec.value;
            pauseSec = startSec.value;
          } else {
            stopPlayback();
          }
          return;
        }
      }
    } else {
      pauseSec = startSec.value;
    }

    syncPlayheadRef();
    drawWaveform();
    syncMediaSession(true);
  }

  function setGainDb(val: number): void {
    gainDb.value = val;
    syncLiveGain();
    drawWaveform();
  }

  function setNormalize(val: boolean): void {
    normalize.value = val;
    syncLiveGain();
    drawWaveform();
  }

  function setFadeEdges(val: boolean): void {
    fadeEdges.value = val;
  }

  function setMono(val: boolean): void {
    mono.value = forceMono ? true : val;
  }

  function setMetadata(meta: { title?: string; artist?: string; album?: string }): void {
    if (typeof meta.title === 'string') mediaTitle = meta.title;
    if (typeof meta.artist === 'string') mediaArtist = meta.artist;
    if (typeof meta.album === 'string' && meta.album) mediaAlbum = meta.album;
    syncMediaSessionMetadata();
  }

  function setLimits(next: { maxSeconds?: number; maxBytes?: number }): void {
    if (typeof next.maxSeconds === 'number' && next.maxSeconds > 0) {
      maxSeconds.value = next.maxSeconds;
    }
    if (typeof next.maxBytes === 'number' && next.maxBytes > 0) {
      maxBytes.value = next.maxBytes;
    }
    drawWaveform();
  }

  async function loadFile(file: File): Promise<void> {
    stopPlayback();
    teardownMediaElement();

    const actx = ensureAudioCtx();
    const buf = await file.arrayBuffer();
    const decoded = await actx.decodeAudioData(buf);

    if (!useBufferPlayback) {
      const url = URL.createObjectURL(file);
      const el = new Audio();
      el.preload = 'auto';
      el.src = url;
      el.onended = () => {
        if (playing.value) {
          if (repeat.value) {
            void startFromPosition(startSec.value);
          } else {
            stopPlayback();
          }
        }
      };
      el.addEventListener('play', () => {
        if (!audioBuffer || playing.value) return;
        const gen = ++playGeneration;
        if (audioCtx && audioCtx.state === 'suspended') {
          void audioCtx.resume().catch(() => {});
        }
        ensurePlaybackGraph();
        resetInlineAudioPlayers(document, null);
        bindMediaSessionHandlers();
        syncMediaSessionMetadata();
        muteLiveGain();
        const cur = Number(el.currentTime);
        const outOfBounds =
          !Number.isFinite(cur) || cur < startSec.value || cur >= endSec.value - 0.05;
        if (outOfBounds) {
          pendingSeekFlush = true;
          try {
            el.currentTime = startSec.value;
          } catch {
            // ignore
          }
        }
        playing.value = true;
        paused.value = false;
        syncPlayheadRef();
        drawWaveform();
        syncMediaSession(true);
        const flushNeeded = outOfBounds || pendingSeekFlush || Boolean(el.seeking);
        if (!el.seeking) {
          pendingSeekFlush = false;
          fadeInLiveGain(flushNeeded);
        }
        startTickLoop(gen);
      });
      el.addEventListener('pause', () => {
        if (!playing.value || el.ended) return;
        pausePlayback();
      });
      el.addEventListener('seeked', () => {
        if (!audioBuffer || dragging === 'playhead') return;
        let cur = Number(el.currentTime);
        const maxPos = Math.max(startSec.value, endSec.value - 0.05);
        if (!Number.isFinite(cur) || cur < startSec.value - 0.02 || cur > maxPos + 0.02) {
          const clamped = Math.max(startSec.value, Math.min(maxPos, cur || startSec.value));
          el.currentTime = clamped;
          cur = clamped;
        }
        if (playing.value && !el.paused) {
          pendingSeekFlush = false;
          pauseSec = cur;
          fadeInLiveGain(true);
        }
        if (Math.abs(cur - getAbsolutePlayheadSec()) < 0.08) return;
        pauseSec = cur;
        if (!playing.value) {
          paused.value = cur > startSec.value + 0.02;
          syncPlayheadRef();
          drawWaveform();
        }
        syncMediaSession(true);
      });

      objectUrl = url;
      audioEl = el;
    }

    audioBuffer = decoded;
    hasAudio.value = true;
    fileName.value = file.name || 'audio';
    totalDuration.value = decoded.duration;
    fullPeak = computeBufferPeak(decoded, 0, decoded.duration);
    peaks = null;
    peakCount = 0;
    startSec.value = 0;
    endSec.value = Math.round(Math.min(decoded.duration, maxSeconds.value) * 100) / 100;
    pauseSec = 0;
    playStartCtxTime = 0;
    playStartOffset = 0;
    playheadSec.value = 0;
    gainDb.value = 0;

    drawWaveform();
    syncAccentLoop();
    bindMediaSessionHandlers();
    syncMediaSessionMetadata();
    syncMediaSession(true);
  }

  async function exportOggBlob(onProgress?: (msg: string) => void): Promise<EncodedAudioResult> {
    if (!audioBuffer) {
      throw new Error('Select an audio file first.');
    }
    const dur = trimDuration.value;
    if (dur <= 0.05) {
      throw new Error('Trimmed audio selection is too short.');
    }
    if (dur > maxSeconds.value + 0.05) {
      throw new Error(
        `Trimmed selection (${formatDuration(dur)}) exceeds the ${formatDuration(maxSeconds.value)} limit.`,
      );
    }

    const targetChannels =
      forceMono || mono.value ? 1 : Math.min(2, audioBuffer.numberOfChannels);
    const sampleRate = Math.min(48000, Math.max(22050, audioBuffer.sampleRate || 44100));
    const frameCount = Math.max(1, Math.round(dur * sampleRate));

    const offline = new OfflineAudioContext(targetChannels, frameCount, sampleRate);
    const src = offline.createBufferSource();
    src.buffer = audioBuffer;

    const gain = offline.createGain();
    const targetGain = getPreviewGainLinear();
    if (fadeEdges.value && dur > 0.05) {
      const fadeSec = Math.min(0.015, dur * 0.1);
      gain.gain.setValueAtTime(0, 0);
      gain.gain.linearRampToValueAtTime(targetGain, fadeSec);
      gain.gain.setValueAtTime(targetGain, Math.max(fadeSec, dur - fadeSec));
      gain.gain.linearRampToValueAtTime(0, dur);
    } else {
      gain.gain.value = targetGain;
    }

    const limiter = offline.createDynamicsCompressor();
    limiter.threshold.value = -1.0;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.08;

    src.connect(gain);
    gain.connect(limiter);
    limiter.connect(offline.destination);
    src.start(0, startSec.value, dur);

    onProgress?.('Rendering trimmed audio...');
    const rendered = await offline.startRendering();

    onProgress?.('Encoding Ogg Vorbis...');
    const encoder = await getOggEncoder();
    encoder.configure({
      sampleRate: rendered.sampleRate,
      channels: targetChannels,
      vbrQuality,
    });

    const channelsData: Float32Array[] = [];
    for (let c = 0; c < targetChannels; c++) {
      channelsData.push(rendered.getChannelData(c));
    }

    const chunks: BlobPart[] = [];
    const CHUNK_SAMPLES = 8192;
    const totalLen = rendered.length;
    for (let pos = 0, step = 0; pos < totalLen; pos += CHUNK_SAMPLES, step++) {
      const end = Math.min(totalLen, pos + CHUNK_SAMPLES);
      const sliceArgs: Float32Array[] = [];
      for (let ch = 0; ch < targetChannels; ch++) {
        sliceArgs.push(channelsData[ch].subarray(pos, end));
      }
      const outChunk = encoder.encode(sliceArgs);
      if (outChunk && outChunk.length > 0) {
        chunks.push(new Uint8Array(outChunk));
      }
      if (step % 24 === 23) {
        await yieldFrame();
      }
    }
    const tail = encoder.finalize();
    if (tail && tail.length > 0) {
      chunks.push(new Uint8Array(tail));
    }

    const blob = new Blob(chunks, { type: 'audio/ogg' });
    if (blob.size > maxBytes.value) {
      throw new Error(
        `Encoded .ogg (${formatBytes(blob.size)}) exceeds the ${formatBytes(maxBytes.value)} limit. Trim shorter or keep Mono enabled.`,
      );
    }

    return {
      blob,
      durationSeconds: Math.round(dur * 1000) / 1000,
      byteLength: blob.size,
      channels: targetChannels,
      sampleRate: rendered.sampleRate,
    };
  }

  function secFromElementPointer(el: Element, e: PointerEvent): number {
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / (rect.width || 1)));
    return ratio * (audioBuffer ? audioBuffer.duration : 1);
  }

  function beginPlayheadDrag(targetSec: number): void {
    dragging = 'playhead';
    if (playing.value) {
      muteLiveGain();
      if (useBufferPlayback) {
        stopActiveSourceNode();
      }
    }
    seekTo(targetSec, { deferMediaSeek: true });
  }

  function finishPlayheadDrag(): void {
    if (dragging !== 'playhead') {
      dragging = null;
      return;
    }
    const target = pauseSec;
    dragging = null;
    seekTo(target);
  }

  function onRailPointerDown(e: PointerEvent): void {
    if (!audioBuffer || !seekRailEl) return;
    beginPlayheadDrag(secFromElementPointer(seekRailEl, e));
    seekRailEl.setPointerCapture(e.pointerId);
  }

  function onRailPointerMove(e: PointerEvent): void {
    if (!audioBuffer || dragging !== 'playhead' || !seekRailEl) return;
    seekTo(secFromElementPointer(seekRailEl, e), { deferMediaSeek: true });
  }

  function onSeekPinKeydown(e: KeyboardEvent): void {
    if (!audioBuffer) return;
    const fineStep = Math.min(1, seekStep);
    const step = e.shiftKey ? seekStep : fineStep;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      seekBy(-step);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      seekBy(step);
    } else if (e.key === 'Home') {
      e.preventDefault();
      seekTo(startSec.value);
    } else if (e.key === 'End') {
      e.preventDefault();
      seekTo(Math.max(startSec.value, endSec.value - 0.05));
    }
  }

  function onCanvasPointerDown(e: PointerEvent): void {
    if (!audioBuffer || !canvasEl) return;
    const rect = canvasEl.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const total = audioBuffer.duration || 1;
    const startPx = (startSec.value / total) * rect.width;
    const endPx = (endSec.value / total) * rect.width;
    const pinPx = (getAbsolutePlayheadSec() / total) * rect.width;

    if (Math.abs(px - pinPx) <= 8 && Math.abs(px - startPx) > 10 && Math.abs(px - endPx) > 10) {
      beginPlayheadDrag(secFromElementPointer(canvasEl, e));
    } else if (Math.abs(px - startPx) <= 14) {
      dragging = 'start';
    } else if (Math.abs(px - endPx) <= 14) {
      dragging = 'end';
    } else {
      dragging = Math.abs(px - startPx) < Math.abs(px - endPx) ? 'start' : 'end';
      const sec = secFromElementPointer(canvasEl, e);
      if (dragging === 'start') {
        setTrimRange(Math.min(sec, endSec.value - 0.05), endSec.value);
      } else {
        setTrimRange(startSec.value, Math.max(sec, startSec.value + 0.05));
      }
    }
    canvasEl.setPointerCapture(e.pointerId);
  }

  function onCanvasPointerMove(e: PointerEvent): void {
    if (!audioBuffer || !canvasEl) return;
    const rect = canvasEl.getBoundingClientRect();
    if (!dragging) {
      const px = e.clientX - rect.left;
      const total = audioBuffer.duration || 1;
      const pinPx = (getAbsolutePlayheadSec() / total) * rect.width;
      const startPx = (startSec.value / total) * rect.width;
      const endPx = (endSec.value / total) * rect.width;
      canvasCursor.value =
        Math.abs(px - pinPx) <= 8 || Math.abs(px - startPx) <= 10 || Math.abs(px - endPx) <= 10
          ? 'ew-resize'
          : 'pointer';
      return;
    }
    const sec = secFromElementPointer(canvasEl, e);
    if (dragging === 'playhead') {
      seekTo(sec, { deferMediaSeek: true });
    } else if (dragging === 'start') {
      setTrimRange(Math.min(sec, endSec.value - 0.05), endSec.value);
    } else {
      setTrimRange(startSec.value, Math.max(sec, startSec.value + 0.05));
    }
  }

  function stopAccentLoop(): void {
    if (accentRafId !== null) {
      cancelAnimationFrame(accentRafId);
      accentRafId = null;
    }
  }

  function shouldAnimateAccent(): boolean {
    if (typeof document === 'undefined' || document.hidden) return false;
    if (!audioBuffer || !hasAudio.value || !canvasEl) return false;
    if (canvasEl.getClientRects().length === 0) return false;
    if (document.documentElement.getAttribute('data-accent') !== 'jeb') return false;
    if (reducedMotionMq?.matches) return false;
    return true;
  }

  function syncAccentLoop(): void {
    if (!shouldAnimateAccent()) {
      stopAccentLoop();
      return;
    }
    if (accentRafId !== null) return;
    const tickAccent = () => {
      accentRafId = null;
      if (!shouldAnimateAccent()) return;
      const curAccent =
        getComputedStyle(document.documentElement).getPropertyValue('--brand-accent').trim() || '#0a4651';
      if (curAccent !== lastRenderedAccent) {
        drawWaveform();
      }
      accentRafId = requestAnimationFrame(tickAccent);
    };
    accentRafId = requestAnimationFrame(tickAccent);
  }

  function bindElements(canvas: HTMLCanvasElement | null, rail: HTMLElement | null): void {
    canvasEl = canvas;
    seekRailEl = rail;

    resizeObserver?.disconnect();
    resizeObserver = null;
    if (canvasEl && typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(() => {
        drawWaveform();
        syncAccentLoop();
      });
      resizeObserver.observe(canvasEl);
    }
    drawWaveform();
    syncAccentLoop();
  }

  function onKeydown(e: KeyboardEvent): void {
    if (!audioBuffer || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (canvasEl && canvasEl.getClientRects().length === 0) return;

    const target = e.target as HTMLElement | null;
    const tag = target?.tagName ? target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
      return;
    }
    if (target?.closest?.('.pt-dropdown.is-open, [role="dialog"][aria-hidden="false"]')) {
      return;
    }

    const key = (e.key || '').toLowerCase();
    if (key === 'k') {
      e.preventDefault();
      void togglePlayPause();
    } else if (e.key === ' ' || e.code === 'Space') {
      if (tag === 'BUTTON' || tag === 'A' || target?.getAttribute?.('role') === 'button') {
        return;
      }
      e.preventDefault();
      void togglePlayPause();
    } else if (key === 'j') {
      e.preventDefault();
      seekBy(-seekStep);
    } else if (key === 'l') {
      e.preventDefault();
      seekBy(seekStep);
    } else if (key === 'r') {
      e.preventDefault();
      toggleRepeat();
    } else if (/^[0-9]$/.test(key)) {
      e.preventDefault();
      const digit = parseInt(key, 10);
      seekTo(startSec.value + (digit / 10) * trimDuration.value);
    }
  }

  const refreshThemeWaveform = () =>
    window.requestAnimationFrame(() => {
      drawWaveform();
      syncAccentLoop();
    });

  const onVisibilityChange = () => {
    if (!document.hidden && shouldAnimateAccent()) {
      drawWaveform();
    }
    syncAccentLoop();
  };

  onMounted(() => {
    document.addEventListener('keydown', onKeydown);
    document.addEventListener('visibilitychange', onVisibilityChange);
    if (typeof MutationObserver === 'function') {
      themeObserver = new MutationObserver(refreshThemeWaveform);
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-accent', 'data-theme'],
      });
    }
    if (window.matchMedia) {
      darkMq = window.matchMedia('(prefers-color-scheme: dark)');
      darkMq.addEventListener?.('change', refreshThemeWaveform);
      reducedMotionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
      reducedMotionMq.addEventListener?.('change', refreshThemeWaveform);
    }
    syncAccentLoop();
  });

  onUnmounted(() => {
    document.removeEventListener('keydown', onKeydown);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    resizeObserver?.disconnect();
    themeObserver?.disconnect();
    darkMq?.removeEventListener?.('change', refreshThemeWaveform);
    reducedMotionMq?.removeEventListener?.('change', refreshThemeWaveform);
    stopAccentLoop();
    stopPlayback();
    teardownMediaElement();
    if (audioCtx && audioCtx.state !== 'closed') {
      void audioCtx.close().catch(() => {});
    }
  });

  return {
    hasAudio,
    fileName,
    totalDuration,
    startSec,
    endSec,
    trimDuration,
    overLimit,
    playheadSec,
    relPlayheadSec,
    playheadPct,
    maxSeconds,
    maxBytes,
    gainDb,
    normalize,
    fadeEdges,
    mono,
    playing,
    paused,
    repeat,
    canvasCursor,
    trimStep,
    seekStep,
    forceMono,
    bindElements,
    loadFile,
    setLimits,
    setMetadata,
    setTrimRange,
    setGainDb,
    setNormalize,
    setFadeEdges,
    setMono,
    stepBack,
    seekBy,
    seekTo,
    togglePlayPause,
    toggleRepeat,
    stopPlayback,
    exportOggBlob,
    drawWaveform,
    onRailPointerDown,
    onRailPointerMove,
    finishPlayheadDrag,
    onSeekPinKeydown,
    onCanvasPointerDown,
    onCanvasPointerMove,
  };
}
