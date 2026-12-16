import type { CdLightboxItem } from '@/env';

const CONTENT_IMG_SELECTOR =
  '.home-hero-image img, .wp-block-post-featured-image img, .entry-content img, .wiki-cover-banner, .wiki-article-body img, .galleria-body img';

function isPreviewableImg(el: Element | null): el is HTMLImageElement {
  if (!el || el.tagName !== 'IMG') return false;
  if (!el.matches?.(CONTENT_IMG_SELECTOR)) return false;
  const anchor = el.closest('a[href]');
  if (anchor) {
    const href = anchor.getAttribute('href') || '';
    if (!/\.(png|jpe?g|webp|gif|avif)(\?.*)?$/i.test(href)) {
      return false;
    }
  }
  return true;
}

function gatherContentImages(): HTMLImageElement[] {
  const root = document.getElementById('main-content') || document.body;
  return Array.from(root.querySelectorAll(CONTENT_IMG_SELECTOR)).filter(isPreviewableImg);
}

export function enhancePreviewableImages(): void {
  for (const node of gatherContentImages()) {
    if (node.closest?.('button')) continue;
    if (node.dataset?.lightboxReady) continue;
    if (node.dataset) node.dataset.lightboxReady = '1';
    if (!node.hasAttribute('tabindex')) node.setAttribute('tabindex', '0');
    if (!node.hasAttribute('role')) node.setAttribute('role', 'button');
    if (!node.hasAttribute('aria-label')) {
      node.setAttribute('aria-label', node.alt ? `Preview image: ${node.alt}` : 'Preview image');
    }
  }
}

export function bindContentImagePreview(
  isOpen: () => boolean,
  openGallery: (items: CdLightboxItem[], startIndex: number, triggerEl?: HTMLElement | null) => void,
): () => void {
  function openForImg(img: HTMLImageElement): void {
    const all = gatherContentImages();
    const idx = Math.max(0, all.indexOf(img));
    const items: CdLightboxItem[] = all.map((node) => ({
      src: node.dataset?.fullSrc || node.currentSrc || node.src,
      alt: node.alt || '',
      description: node.dataset?.caption || '',
      pixelated: false,
    }));
    openGallery(items, idx, img.closest('button') || img);
  }

  function onClick(e: MouseEvent): void {
    const target = e.target as Element | null;
    let img = target?.closest?.('img') || null;
    if (!img && target?.closest) {
      const cardBtn = target.closest('.galleria-card-btn');
      if (cardBtn) img = cardBtn.querySelector('img');
    }
    if (!isPreviewableImg(img)) return;
    e.preventDefault();
    openForImg(img);
  }

  function onKeydown(e: KeyboardEvent): void {
    if (isOpen()) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const target = e.target as Element | null;
    if (!isPreviewableImg(target)) return;
    e.preventDefault();
    openForImg(target);
  }

  enhancePreviewableImages();
  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKeydown);
  document.addEventListener('wiki:navigated', enhancePreviewableImages);

  return () => {
    document.removeEventListener('click', onClick);
    document.removeEventListener('keydown', onKeydown);
    document.removeEventListener('wiki:navigated', enhancePreviewableImages);
  };
}
