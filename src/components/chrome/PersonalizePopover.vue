<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { useHeaderPopover } from '@/composables/useHeaderPopover';

type ThemeMode = 'auto' | 'light' | 'dark';
type AccentId =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'lime'
  | 'green'
  | 'cyan'
  | 'light-blue'
  | 'blue'
  | 'purple'
  | 'pink'
  | 'gray'
  | 'jeb';
type FontMode = 'default' | 'sans' | 'serif' | 'mojangles';

const STORAGE_KEYS = {
  theme: 'collegedebt_theme',
  accent: 'collegedebt_accent',
  font: 'collegedebt_font',
} as const;

const VALID_THEMES: ThemeMode[] = ['auto', 'light', 'dark'];
const VALID_ACCENTS: AccentId[] = [
  'red',
  'orange',
  'yellow',
  'lime',
  'green',
  'cyan',
  'light-blue',
  'blue',
  'purple',
  'pink',
  'gray',
  'jeb',
];
const VALID_FONTS: FontMode[] = ['default', 'sans', 'serif', 'mojangles'];

const SOLID_ACCENTS: Array<{ v: Exclude<AccentId, 'jeb'>; label: string }> = [
  { v: 'red', label: 'Red' },
  { v: 'orange', label: 'Orange' },
  { v: 'yellow', label: 'Yellow' },
  { v: 'lime', label: 'Lime' },
  { v: 'green', label: 'Green' },
  { v: 'cyan', label: 'Cyan (Default)' },
  { v: 'light-blue', label: 'Light Blue' },
  { v: 'blue', label: 'Blue' },
  { v: 'purple', label: 'Purple' },
  { v: 'pink', label: 'Pink' },
  { v: 'gray', label: 'Gray' },
];

const modalRef = ref<HTMLElement | null>(null);
const dialogRef = ref<HTMLElement | null>(null);

const theme = ref<ThemeMode>('auto');
const accent = ref<AccentId>('cyan');
const font = ref<FontMode>('default');

function readPref<T extends string>(key: string, valid: readonly T[], fallback: T): T {
  try {
    const val = localStorage.getItem(key) as T | null;
    if (val && valid.includes(val)) return val;
  } catch {
    // ignore
  }
  return fallback;
}

function writePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

function readInitialState(): void {
  const root = document.documentElement;
  const t = root.getAttribute('data-theme') as ThemeMode | null;
  const a = root.getAttribute('data-accent') as AccentId | null;
  const f = root.getAttribute('data-font') as FontMode | null;
  theme.value = t && VALID_THEMES.includes(t) ? t : readPref(STORAGE_KEYS.theme, VALID_THEMES, 'auto');
  accent.value = a && VALID_ACCENTS.includes(a) ? a : readPref(STORAGE_KEYS.accent, VALID_ACCENTS, 'cyan');
  font.value = f && VALID_FONTS.includes(f) ? f : readPref(STORAGE_KEYS.font, VALID_FONTS, 'default');
}

function syncThemeColorMeta(): void {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const prefersDark = Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  const isDark = theme.value === 'dark' || (theme.value !== 'light' && prefersDark);
  meta.setAttribute('content', isDark ? '#111317' : '#f0efed');
}

function applyState(): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', theme.value);
  root.setAttribute('data-accent', accent.value);
  root.setAttribute('data-font', font.value);
  syncThemeColorMeta();
}

function selectTheme(next: ThemeMode): void {
  theme.value = next;
  writePref(STORAGE_KEYS.theme, next);
  applyState();
}

function selectAccent(next: AccentId): void {
  accent.value = next;
  writePref(STORAGE_KEYS.accent, next);
  applyState();
}

function selectFont(next: FontMode): void {
  font.value = next;
  writePref(STORAGE_KEYS.font, next);
  applyState();
}

function onRadiogroupKeydown(e: KeyboardEvent): void {
  if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) return;
  const group = e.currentTarget as HTMLElement | null;
  if (!group) return;
  const items = Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]'));
  const idx = items.indexOf(document.activeElement as HTMLElement);
  if (idx === -1) return;

  e.preventDefault();
  const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
  const nextIdx = (idx + delta + items.length) % items.length;
  items[nextIdx].focus();
  items[nextIdx].click();
}

const { isOpen, dialogStyle, close } = useHeaderPopover({
  modalKey: 'personalize',
  triggerSelector: '.site-personalize-btn',
  modalRef,
  dialogRef,
  onBeforeOpen: readInitialState,
  getInitialFocusEl: () =>
    dialogRef.value?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]') ||
    dialogRef.value?.querySelector<HTMLElement>('[role="radio"]') ||
    null,
});

let darkMq: MediaQueryList | null = null;
const onDarkChange = () => syncThemeColorMeta();

onMounted(() => {
  readInitialState();
  applyState();
  if (window.matchMedia) {
    darkMq = window.matchMedia('(prefers-color-scheme: dark)');
    darkMq.addEventListener?.('change', onDarkChange);
  }
});

onUnmounted(() => {
  darkMq?.removeEventListener?.('change', onDarkChange);
});
</script>

<template>
  <div
    ref="modalRef"
    class="site-personalize-modal"
    :class="{ 'is-open': isOpen }"
    id="site-personalize-modal"
    :aria-hidden="isOpen ? 'false' : 'true'"
    role="dialog"
    aria-modal="true"
    aria-label="Appearance settings"
  >
    <div class="site-personalize-backdrop" @click.prevent="close(false, true)" />

    <div
      ref="dialogRef"
      class="site-personalize-dialog"
      id="site-personalize-dialog"
      :style="dialogStyle"
    >
      <div class="flex flex-col gap-[10px]">
        <div class="font-inherit text-[0.78rem] font-semibold tracking-[0.01em] text-muted">Theme</div>
        <div class="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Theme" @keydown="onRadiogroupKeydown">
          <button
            type="button"
            class="site-theme-option flex cursor-pointer flex-col items-center justify-center gap-[7px] rounded-[var(--radius-default)] border-none px-1 py-[6px] font-inherit transition-colors duration-100"
            data-theme-value="auto"
            role="radio"
            :aria-checked="theme === 'auto' ? 'true' : 'false'"
            title="System sync"
            @click="selectTheme('auto')"
          >
            <span class="site-theme-circle inline-flex size-[34px] items-center justify-center rounded-full border-none bg-transparent transition-shadow duration-100" aria-hidden="true">
              <svg width="34" height="34" viewBox="0 0 34 34" class="block size-[34px] rounded-full" aria-hidden="true">
                <defs>
                  <clipPath id="site-theme-auto-clip">
                    <circle cx="17" cy="17" r="16" />
                  </clipPath>
                </defs>
                <g clip-path="url(#site-theme-auto-clip)">
                  <rect x="0" y="0" width="34" height="34" fill="#f8f7f5" />
                  <polygon points="34,0 34,34 0,34" fill="#1c1e22" />
                </g>
                <circle class="site-theme-auto-stroke" cx="17" cy="17" r="16" fill="none" stroke-width="1" />
              </svg>
            </span>
            <span class="site-theme-option-text font-inherit text-[0.76rem] font-medium leading-[1.2]">Auto</span>
          </button>

          <button
            type="button"
            class="site-theme-option flex cursor-pointer flex-col items-center justify-center gap-[7px] rounded-[var(--radius-default)] border-none px-1 py-[6px] font-inherit transition-colors duration-100"
            data-theme-value="light"
            role="radio"
            :aria-checked="theme === 'light' ? 'true' : 'false'"
            title="Light theme"
            @click="selectTheme('light')"
          >
            <span class="site-theme-circle inline-flex size-[34px] items-center justify-center rounded-full border border-[#cfcabe] bg-[#f8f7f5] transition-shadow duration-100" aria-hidden="true" />
            <span class="site-theme-option-text font-inherit text-[0.76rem] font-medium leading-[1.2]">Light</span>
          </button>

          <button
            type="button"
            class="site-theme-option flex cursor-pointer flex-col items-center justify-center gap-[7px] rounded-[var(--radius-default)] border-none px-1 py-[6px] font-inherit transition-colors duration-100"
            data-theme-value="dark"
            role="radio"
            :aria-checked="theme === 'dark' ? 'true' : 'false'"
            title="Dark theme"
            @click="selectTheme('dark')"
          >
            <span class="site-theme-circle inline-flex size-[34px] items-center justify-center rounded-full border border-[#374151] bg-[#1c1e22] transition-shadow duration-100" aria-hidden="true" />
            <span class="site-theme-option-text font-inherit text-[0.76rem] font-medium leading-[1.2]">Dark</span>
          </button>
        </div>
      </div>

      <div class="my-[var(--popover-inset)] h-px bg-border opacity-65" />

      <div class="flex flex-col gap-[10px]">
        <div class="font-inherit text-[0.78rem] font-semibold tracking-[0.01em] text-muted">Accent</div>
        <div
          class="grid grid-cols-6 place-items-center gap-x-[6px] gap-y-3 py-[2px]"
          role="radiogroup"
          aria-label="Accent color"
          @keydown="onRadiogroupKeydown"
        >
          <button
            v-for="item in SOLID_ACCENTS"
            :key="item.v"
            type="button"
            class="site-accent-swatch"
            :data-accent-value="item.v"
            role="radio"
            :aria-checked="accent === item.v ? 'true' : 'false'"
            :aria-label="item.label"
            :title="item.label"
            @click="selectAccent(item.v)"
          >
            <span class="site-accent-check" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </span>
          </button>

          <button
            type="button"
            class="site-accent-swatch"
            data-accent-value="jeb"
            role="radio"
            :aria-checked="accent === 'jeb' ? 'true' : 'false'"
            aria-label="jeb_ (Color cycle)"
            title="jeb_"
            @click="selectAccent('jeb')"
          >
            <span class="site-accent-jeb-disc" aria-hidden="true" />
            <svg class="site-accent-jeb-ring" width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
              <circle cx="16" cy="16" r="15.5" fill="none" stroke-width="1" />
            </svg>
            <span class="site-accent-check" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </span>
          </button>
        </div>
      </div>

      <div class="my-[var(--popover-inset)] h-px bg-border opacity-65" />

      <div class="flex flex-col gap-[10px]">
        <div class="font-inherit text-[0.78rem] font-semibold tracking-[0.01em] text-muted">Font style</div>
        <div class="grid grid-cols-4 gap-[6px]" role="radiogroup" aria-label="Font style" @keydown="onRadiogroupKeydown">
          <button
            type="button"
            class="site-font-option flex cursor-pointer flex-col items-center justify-center gap-1 rounded-[var(--radius-default)] border-none px-1 pt-[10px] pb-2 transition-colors duration-100"
            data-font-value="default"
            role="radio"
            :aria-checked="font === 'default' ? 'true' : 'false'"
            title="Default (Minecraft headings & Inter body)"
            @click="selectFont('default')"
          >
            <span class="site-font-specimen site-font-specimen-default inline-flex h-[30px] items-baseline justify-center text-[1.5rem] font-medium leading-[1.25]" aria-hidden="true">
              <span class="specimen-mc mr-[1px] text-[1.32rem]">A</span><span class="specimen-sans">g</span>
            </span>
            <span class="site-font-option-text font-inherit whitespace-nowrap text-[0.72rem] font-medium leading-[1.2]">Default</span>
          </button>

          <button
            type="button"
            class="site-font-option flex cursor-pointer flex-col items-center justify-center gap-1 rounded-[var(--radius-default)] border-none px-1 pt-[10px] pb-2 transition-colors duration-100"
            data-font-value="sans"
            role="radio"
            :aria-checked="font === 'sans' ? 'true' : 'false'"
            title="Sans (Inter only)"
            @click="selectFont('sans')"
          >
            <span class="site-font-specimen site-font-specimen-sans inline-flex h-[30px] items-baseline justify-center text-[1.5rem] font-medium leading-[1.25]" aria-hidden="true">Ag</span>
            <span class="site-font-option-text font-inherit whitespace-nowrap text-[0.72rem] font-medium leading-[1.2]">Sans</span>
          </button>

          <button
            type="button"
            class="site-font-option flex cursor-pointer flex-col items-center justify-center gap-1 rounded-[var(--radius-default)] border-none px-1 pt-[10px] pb-2 transition-colors duration-100"
            data-font-value="serif"
            role="radio"
            :aria-checked="font === 'serif' ? 'true' : 'false'"
            title="Serif (Noto Serif)"
            @click="selectFont('serif')"
          >
            <span class="site-font-specimen site-font-specimen-serif inline-flex h-[30px] items-baseline justify-center text-[1.5rem] font-medium leading-[1.25]" aria-hidden="true">Ag</span>
            <span class="site-font-option-text font-inherit whitespace-nowrap text-[0.72rem] font-medium leading-[1.2]">Serif</span>
          </button>

          <button
            type="button"
            class="site-font-option flex cursor-pointer flex-col items-center justify-center gap-1 rounded-[var(--radius-default)] border-none px-1 pt-[10px] pb-2 transition-colors duration-100"
            data-font-value="mojangles"
            role="radio"
            :aria-checked="font === 'mojangles' ? 'true' : 'false'"
            title="Mojangles (Minecraft only)"
            @click="selectFont('mojangles')"
          >
            <span class="site-font-specimen site-font-specimen-mojangles inline-flex h-[30px] items-baseline justify-center text-[1.38rem] font-medium leading-[1.25]" aria-hidden="true">Ag</span>
            <span class="site-font-option-text font-inherit whitespace-nowrap text-[0.72rem] font-medium leading-[1.2]">Mojangles</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
