import { drawVanillaFrame, FRAME_MAP } from '@/lib/paintings/frames';

export const MAX_BATCH = 10;
export const BASE_PX_PER_BLOCK = 16;
export const MAX_BLOCKS = 4;
export const ALLOWED_SCALES = [1, 2, 4, 8] as const;
export const MAX_CROP_ZOOM = 5.0;
export const DEFAULT_AUTHOR = 'College Debt SMP';

export interface StagedPainting {
  id: number;
  filename: string;
  title: string;
  author: string;
  img: HTMLImageElement;
  blocksW: number;
  blocksH: number;
  scale: number;
  frame: string;
  panX: number;
  panY: number;
  zoom: number;
  pixelArt: boolean;
}

export interface GalleryPainting {
  slug: string;
  title: string;
  author: string;
  width: number;
  height: number;
  textureUrl: string;
  submittedBy: string | null;
  canEdit: boolean;
}

export interface SlugPrediction {
  predicted: string;
  collided: boolean;
}

export interface CropWindow {
  stw: number;
  sth: number;
  border: number;
  iw: number;
  ih: number;
  srcW: number;
  srcH: number;
  sw: number;
  sh: number;
  sx: number;
  sy: number;
  canPanX: boolean;
  canPanY: boolean;
}

export function sanitizeSlug(raw: string): string {
  let s = String(raw || '').trim().toLowerCase().replace(/\s+/g, '_');
  s = s.replace(/[^a-z0-9_.-]/g, '');
  s = s.replace(/^[_\-.]+|[_\-.]+$/g, '');
  return s || 'unnamed';
}

export function cleanTitleFromFilename(filename: string): string {
  const stem = String(filename || '').replace(/\.[^.]+$/, '');
  const cleaned = stem.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || 'Untitled Painting';
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function pickInitialBlockSize(imgW: number, imgH: number): { w: number; h: number } {
  const ar = imgW / imgH;
  let best = { w: 2, h: 2, score: Infinity };
  const targetWidthPx = Math.min(256, Math.max(64, imgW));

  for (let w = 1; w <= MAX_BLOCKS; w++) {
    for (let h = 1; h <= MAX_BLOCKS; h++) {
      const diff = Math.abs(ar - w / h);
      const tie = Math.abs(w * 64 - targetWidthPx) * 0.0001 + (w + h) * 0.00001;
      const score = diff + tie;
      if (score < best.score) {
        best = { w, h, score };
      }
    }
  }
  return { w: best.w, h: best.h };
}

export function predictSlugsForStaged(
  staged: StagedPainting[],
  galleryItems: GalleryPainting[],
): SlugPrediction[] {
  const used = new Set<string>();
  galleryItems.forEach((it) => {
    if (it?.slug) used.add(it.slug);
  });
  return staged.map((item) => {
    const base = sanitizeSlug(item.title || 'unnamed');
    let candidate = base;
    let counter = 1;
    while (used.has(candidate)) {
      candidate = `${base}-${counter}`;
      counter += 1;
    }
    used.add(candidate);
    return {
      predicted: candidate,
      collided: candidate !== base,
    };
  });
}

export function computeCropWindow(item: StagedPainting): CropWindow {
  const preset = FRAME_MAP[item.frame];
  const hasFrame = Boolean(preset?.colors);
  const border = hasFrame ? item.scale : 0;
  const stw = item.blocksW * BASE_PX_PER_BLOCK * item.scale;
  const sth = item.blocksH * BASE_PX_PER_BLOCK * item.scale;
  const iw = stw - border * 2;
  const ih = sth - border * 2;

  const srcW = item.img.naturalWidth || item.img.width;
  const srcH = item.img.naturalHeight || item.img.height;
  const ar = srcW / srcH;
  const tar = iw / ih;

  const baseSw = ar > tar ? srcH * tar : srcW;
  const baseSh = ar > tar ? srcH : srcW / tar;
  const zoom = clamp(item.zoom || 1, 1, MAX_CROP_ZOOM);
  const sw = baseSw / zoom;
  const sh = baseSh / zoom;
  const slackX = Math.max(0, srcW - sw);
  const slackY = Math.max(0, srcH - sh);

  return {
    stw,
    sth,
    border,
    iw,
    ih,
    srcW,
    srcH,
    sw,
    sh,
    sx: slackX * clamp(item.panX, 0, 1),
    sy: slackY * clamp(item.panY, 0, 1),
    canPanX: slackX > 0.5,
    canPanY: slackY > 0.5,
  };
}

export function renderPaintingToCanvas(
  item: StagedPainting,
  targetCanvas?: HTMLCanvasElement | null,
): HTMLCanvasElement {
  const tw = item.blocksW * BASE_PX_PER_BLOCK;
  const th = item.blocksH * BASE_PX_PER_BLOCK;
  const scale = item.scale;
  const win = computeCropWindow(item);
  const preset = FRAME_MAP[item.frame] || FRAME_MAP['dark-oak'];

  const cvs = targetCanvas || document.createElement('canvas');
  if (cvs.width !== win.stw) cvs.width = win.stw;
  if (cvs.height !== win.sth) cvs.height = win.sth;

  const ctx = cvs.getContext('2d');
  if (!ctx) return cvs;

  ctx.clearRect(0, 0, win.stw, win.sth);

  if (win.border > 0) {
    drawVanillaFrame(ctx, tw, th, scale, preset);
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(win.border, win.border, win.iw, win.ih);
  ctx.clip();
  ctx.imageSmoothingEnabled = !item.pixelArt;
  if (!item.pixelArt && ctx.imageSmoothingQuality) {
    ctx.imageSmoothingQuality = 'high';
  }
  ctx.drawImage(item.img, win.sx, win.sy, win.sw, win.sh, win.border, win.border, win.iw, win.ih);
  ctx.restore();

  return cvs;
}

export function canvasToPngBlob(cvs: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    cvs.toBlob((blob) => {
      if (!blob) reject(new Error('Failed to encode PNG'));
      else resolve(blob);
    }, 'image/png');
  });
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read rendered PNG blob'));
    reader.readAsDataURL(blob);
  });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

export function loadImageFile(file: File): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
