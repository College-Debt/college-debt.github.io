/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>;
  export default component;
}

export interface CdNetApi {
  isOffline: () => boolean;
  clearAuthCache: () => void;
  clearAllAuth: () => void;
  setOfflineDisabled: (el: HTMLElement | null, disabled: boolean, titleText?: string) => void;
}

export interface CdA11yApi {
  getFocusable: (container: HTMLElement | null) => HTMLElement[];
  trapTab: (e: KeyboardEvent, container: HTMLElement | null) => void;
  setBackgroundInert: (modalEl: HTMLElement | null, isInert: boolean) => void;
}

export interface CdLightboxItem {
  src: string;
  alt?: string;
  caption?: string;
  description?: string;
  pixelated?: boolean;
  widthBlocks?: number;
  heightBlocks?: number;
}

export interface CdLightboxApi {
  openGallery: (items: CdLightboxItem[], startIndex: number, triggerEl?: HTMLElement | null) => void;
  close: () => void;
}

export interface CdWasmOggEncoder {
  configure: (opts: { sampleRate: number; channels: number; vbrQuality: number }) => void;
  encode: (channels: Float32Array[]) => Uint8Array | null;
  finalize: () => Uint8Array | null;
}

export interface CdWasmMediaEncoderGlobal {
  createEncoder: (mimeType: 'audio/ogg', wasmUrl: string) => Promise<CdWasmOggEncoder>;
}

declare global {
  interface Window {
    __cdNet?: CdNetApi;
    __cdA11y?: CdA11yApi;
    __cdLightbox?: CdLightboxApi;
    __cdSliderSync?: (el: HTMLInputElement | null) => void;
    __cdSliderSyncAll?: (root?: Document | Element) => void;
    __cdSyncHeaderNav?: () => void;
    __cdInitialAvatar?: string;
    WasmMediaEncoder?: CdWasmMediaEncoderGlobal;
    webkitAudioContext?: typeof AudioContext;
  }
}
