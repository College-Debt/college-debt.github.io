import { createApp, type App, type Component } from 'vue';

/**
 * Mounts a Vue 3 island component onto an existing Hugo DOM anchor.
 * Returns null safely if the anchor is not present on the current page.
 */
export function mountIsland(
  selectorOrEl: string | Element | null,
  rootComponent: Component,
  rootProps?: Record<string, unknown>,
): App<Element> | null {
  const el =
    typeof selectorOrEl === 'string' ? document.querySelector(selectorOrEl) : selectorOrEl;
  if (!el) return null;

  const app = createApp(rootComponent, rootProps);
  app.mount(el);
  return app;
}
