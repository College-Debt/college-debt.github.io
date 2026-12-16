/* Exact 16x16 pixel map matched to vanilla Minecraft music disc */
const VANILLA_DISC_ROWS = [
  '................',
  '................',
  '................',
  '.....AAAAA......',
  '..AAABBBBBAAA...',
  '.ABBBBCBCCBBBA..',
  'ABBCCBLLLBBCBBA.',
  'ABCBBLLDLLBBCBA.',
  'ABBCBBLLLBCCBBA.',
  'ADBBBCCBCBBBBDA.',
  '.EDDDBBBBBDDDE..',
  '..EEEDDDDDEEE...',
  '.....EEEEE......',
  '................',
  '................',
  '................',
];

const VANILLA_PALETTE: Record<string, string> = {
  A: '#212121',
  B: '#3f3f3f',
  C: '#505050',
  D: '#262626',
  E: '#111111',
};

export function hslToHex(h: number, s: number, l: number): string {
  const sNorm = s / 100;
  const lNorm = l / 100;
  const c = (1 - Math.abs(2 * lNorm - 1)) * sNorm;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lNorm - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function generateRandomPresets(count = 9): string[] {
  const baseHue = Math.floor(Math.random() * 360);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const hue = (baseHue + i * (360 / count) + (Math.random() * 20 - 10) + 360) % 360;
    const sat = 65 + Math.floor(Math.random() * 26);
    const light = 48 + Math.floor(Math.random() * 18);
    out.push(hslToHex(hue, sat, light));
  }
  return out;
}

export function isLightHex(hex: string): boolean {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.54;
}

export function getSiteAccentHex(): string {
  try {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--brand-accent').trim();
    if (/^#[0-9a-f]{6}$/i.test(raw)) return raw.toLowerCase();
    if (raw) {
      const probe = document.createElement('canvas');
      probe.width = 1;
      probe.height = 1;
      const ctx = probe.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#0a4651';
        ctx.fillStyle = raw;
        ctx.fillRect(0, 0, 1, 1);
        const px = ctx.getImageData(0, 0, 1, 1).data;
        const toHex = (n: number) => n.toString(16).padStart(2, '0');
        return `#${toHex(px[0])}${toHex(px[1])}${toHex(px[2])}`;
      }
    }
  } catch {
    // ignore
  }
  return '#0a4651';
}

export function intToHex(colorInt: number): string {
  const clamped = Math.max(0, Math.min(0xffffff, Number(colorInt) || 0xffffff));
  return `#${clamped.toString(16).padStart(6, '0')}`;
}

export function normalizeHex(raw: string, fallback = '#55ff55'): string {
  const s = String(raw || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
  if (/^[0-9a-f]{6}$/i.test(s)) return `#${s.toLowerCase()}`;
  return fallback;
}

export function drawDiscPreview(canvas: HTMLCanvasElement | null, hexColor: string): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = canvas.width || 64;
  const px = size / 16;
  ctx.clearRect(0, 0, size, size);

  const hex = normalizeHex(hexColor, '#55ff55');
  const lr = Math.round((parseInt(hex.slice(1, 3), 16) * 0xfc) / 255);
  const lg = Math.round((parseInt(hex.slice(3, 5), 16) * 0xfc) / 255);
  const lb = Math.round((parseInt(hex.slice(5, 7), 16) * 0xfc) / 255);
  const labelFill = `rgb(${lr},${lg},${lb})`;

  for (let y = 0; y < 16; y++) {
    const row = VANILLA_DISC_ROWS[y];
    for (let x = 0; x < 16; x++) {
      const ch = row.charAt(x);
      if (ch === '.') continue;
      ctx.fillStyle = ch === 'L' ? labelFill : VANILLA_PALETTE[ch];
      ctx.fillRect(x * px, y * px, px, px);
    }
  }
}
