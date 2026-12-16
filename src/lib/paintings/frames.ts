export interface FramePreset {
  id: string;
  label: string;
  colors: [string, string, string, string, string] | null;
}

/* Frame presets: vanilla Classic Dark Oak + Charcoal + all 13 Minecraft 26.3 wood sets + Frameless */
export const FRAME_PRESETS: FramePreset[] = [
  { id: 'dark-oak', label: 'Dark Oak (Classic)', colors: ['#3e190c', '#43200e', '#4b2212', '#4c2b0e', '#4e3010'] },
  { id: 'oak', label: 'Oak', colors: ['#67502c', '#967441', '#af8f55', '#b8945f', '#c29d62'] },
  { id: 'spruce', label: 'Spruce', colors: ['#553a1f', '#614b2e', '#7a5a34', '#82613a', '#886539'] },
  { id: 'birch', label: 'Birch', colors: ['#9e8b61', '#ae9f76', '#c8b77a', '#d7c185', '#d7cb8d'] },
  { id: 'jungle', label: 'Jungle', colors: ['#68462f', '#976a44', '#aa7954', '#b88764', '#bf8e6b'] },
  { id: 'acacia', label: 'Acacia', colors: ['#884728', '#99502b', '#ad5d32', '#ba6337', '#c26d3f'] },
  { id: 'mangrove', label: 'Mangrove', colors: ['#5d1c1e', '#6f2a2d', '#773934', '#7f4234', '#8b4d3a'] },
  { id: 'cherry', label: 'Cherry', colors: ['#cd8580', '#e1a8a1', '#e7bab4', '#e7c2bb', '#e7cac5'] },
  { id: 'bamboo', label: 'Bamboo', colors: ['#907e3a', '#bba84c', '#c8b14d', '#d9c25e', '#e3cc6a'] },
  { id: 'pale-oak', label: 'Pale Oak', colors: ['#c0b2b2', '#d2c6c7', '#e7e3e1', '#faefee', '#fffbf8'] },
  { id: 'poplar', label: 'Poplar', colors: ['#766665', '#877974', '#9c9086', '#a79b8c', '#aaa191'] },
  { id: 'crimson', label: 'Crimson', colors: ['#3f1e2d', '#4b2737', '#6a344b', '#7e3a56', '#863e5a'] },
  { id: 'warped', label: 'Warped', colors: ['#113835', '#1f5752', '#287067', '#398382', '#3a8e8c'] },
  { id: 'charcoal', label: 'Charcoal', colors: ['#0f0a09', '#100c0a', '#120e0b', '#130e0c', '#15110d'] },
  { id: 'frameless', label: 'Frameless', colors: null },
];

export const FRAME_MAP: Record<string, FramePreset> = Object.fromEntries(
  FRAME_PRESETS.map((preset) => [preset.id, preset]),
);

export function drawVanillaFrame(
  ctx: CanvasRenderingContext2D,
  tw: number,
  th: number,
  scale: number,
  preset: FramePreset | undefined,
): void {
  if (!preset || !preset.colors) return;
  const palette = preset.colors;
  for (let gy = 0; gy < th; gy++) {
    for (let gx = 0; gx < tw; gx++) {
      const onTop = gy === 0;
      const onBottom = gy === th - 1;
      const onLeft = gx === 0;
      const onRight = gx === tw - 1;
      if (!onTop && !onBottom && !onLeft && !onRight) continue;

      const h = ((gx * 73856093) ^ (gy * 19349663) ^ 0x9e3779b9) >>> 0;
      let idx = h % palette.length;
      if ((onTop || onLeft) && !onBottom && !onRight && idx < palette.length - 1 && (h & 3) !== 0) {
        idx += 1;
      } else if ((onBottom || onRight) && !onTop && !onLeft && idx > 0 && (h & 3) !== 0) {
        idx -= 1;
      }
      ctx.fillStyle = palette[idx];
      ctx.fillRect(gx * scale, gy * scale, scale, scale);
    }
  }
}
