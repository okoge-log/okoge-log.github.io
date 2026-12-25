import {
  GALLERY_ZOOM_MAX,
  GALLERY_ZOOM_MIN,
  galleryCaption,
  moveIndex,
  panBy,
  resetView,
  stepZoom,
  toggleZoom,
  wheelZoom,
  zoomAt,
  type GalleryPan,
  type GalleryView,
} from '../lib/gallery-lightbox';

interface Slide {
  src: string;
  n: number;
  opener: HTMLButtonElement;
}

interface GallerySide {
  el: HTMLElement;
  side: string;
  label: string;
  title: string;
  slides: Slide[];
}

const esc = (value: string) =>
  value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);

function slidesIn(section: HTMLElement): Slide[] {
  return [...section.querySelectorAll<HTMLButtonElement>('[data-gallery-open]')].flatMap((opener) => {
    const src = opener.dataset.gallerySrc ?? '';
    if (!src) return [];
    return [{ src, n: Number(opener.dataset.galleryN) || 0, opener }];
  });
}

/** 同じ data-gallery-group のギャラリー。チェンジ前を先にする */
function changeSides(section: HTMLElement): GallerySide[] {
  const group = section.dataset.galleryGroup ?? '';
  if (!group) return [];
  const root = section.parentElement ?? document;
  const sides = [...root.querySelectorAll<HTMLElement>('[data-gallery]')]
    .filter((el) => el.dataset.galleryGroup === group)
    .map((el) => ({
      el,
      side: el.dataset.gallerySide ?? '',
      label: el.dataset.gallerySideLabel ?? '',
      title: el.dataset.galleryTitle ?? '',
      slides: slidesIn(el),
    }))
    .filter((side) => side.slides.length > 0);
  sides.sort((a, b) => Number(a.side === 'after') - Number(b.side === 'after'));
  return sides.length > 1 ? sides : [];
}

const $ = <T extends Element>(root: ParentNode, selector: string): T => {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`gallery lightbox: ${selector} が見つかりません`);
  return el;
};

function applyView(img: HTMLImageElement, view: GalleryView): void {
  img.style.transform = `translate(${view.pan.x}px, ${view.pan.y}px) scale(${view.scale})`;
}

function bindGallery(section: HTMLElement): void {
  if (section.dataset.galleryReady === '1') return;
  const dialog = section.querySelector<HTMLDialogElement>('[data-gallery-dialog]');
  if (!dialog) return;
  section.dataset.galleryReady = '1';

  const sides = changeSides(section);
  const openers = [...section.querySelectorAll<HTMLButtonElement>('[data-gallery-open]')];
  let sideIndex = Math.max(0, sides.findIndex((side) => side.el === section));
  let slides: Slide[] = sides[sideIndex]?.slides ?? slidesIn(section);
  if (slides.length === 0) return;

  const nameEl = $<HTMLElement>(dialog, '[data-gallery-name]');
  const indexEl = $<HTMLElement>(dialog, '[data-gallery-index]');
  const img = $<HTMLImageElement>(dialog, '[data-gallery-view]');
  const stage = $<HTMLElement>(dialog, '[data-gallery-stage]');
  const external = $<HTMLAnchorElement>(dialog, '[data-gallery-external]');
  const prev = $<HTMLButtonElement>(dialog, '[data-gallery-prev]');
  const next = $<HTMLButtonElement>(dialog, '[data-gallery-next]');
  const zoomOut = $<HTMLButtonElement>(dialog, '[data-gallery-zoom-out]');
  const zoomIn = $<HTMLButtonElement>(dialog, '[data-gallery-zoom-in]');
  const zoomReset = $<HTMLButtonElement>(dialog, '[data-gallery-zoom-reset]');
  const sidesEl = dialog.querySelector<HTMLElement>('[data-gallery-sides]');
  if (sidesEl && sides.length > 1) {
    sidesEl.hidden = false;
    sidesEl.innerHTML = sides
      .map((side, i) => `<button type="button" class="chip !px-2.5 !py-1" data-gallery-side-index="${i}" aria-pressed="false">${esc(side.label || side.title)}</button>`)
      .join('');
    sidesEl.addEventListener('click', (e) => {
      const button = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-gallery-side-index]');
      if (!button) return;
      const i = Number(button.dataset.gallerySideIndex);
      if (!Number.isFinite(i) || i === sideIndex || !sides[i]) return;
      sideIndex = i;
      slides = sides[i].slides;
      index = 0;
      view = resetView();
      shown = '';
      paint();
    });
  }

  let index = 0;
  let view = resetView();
  let shown = '';
  let opener: HTMLElement | null = null;
  let dragging = false;
  let dragMoved = 0;
  const pointers = new Map<number, GalleryPan>();
  let pinch: { dist: number } | null = null;

  const originOf = (clientX: number, clientY: number): GalleryPan => {
    const rect = stage.getBoundingClientRect();
    return { x: clientX - (rect.left + rect.width / 2), y: clientY - (rect.top + rect.height / 2) };
  };

  const paintCursor = () => {
    stage.classList.toggle('cursor-grabbing', dragging && view.scale > GALLERY_ZOOM_MIN);
    stage.classList.toggle('cursor-grab', !dragging && view.scale > GALLERY_ZOOM_MIN);
    stage.classList.toggle('cursor-zoom-in', view.scale <= GALLERY_ZOOM_MIN);
  };

  const paint = () => {
    const slide = slides[index];
    if (!slide) return;
    const side = sides[sideIndex];
    const pageName = side ? `${side.label} ${side.title}`.trim() : (section.dataset.galleryTitle ?? '');
    const showIndex = slides.length > 1;
    const label = showIndex ? galleryCaption(pageName, slide.n, slides.length) : pageName.trim();
    nameEl.textContent = pageName.trim();
    if (sidesEl) {
      for (const button of sidesEl.querySelectorAll<HTMLButtonElement>('[data-gallery-side-index]')) {
        button.setAttribute('aria-pressed', String(Number(button.dataset.gallerySideIndex) === sideIndex));
      }
    }
    indexEl.hidden = !showIndex;
    indexEl.textContent = showIndex ? `${slide.n} / ${slides.length}` : '';
    nameEl.parentElement?.setAttribute('title', label);
    img.alt = label;
    if (shown !== slide.src) {
      img.src = slide.src;
      shown = slide.src;
    }
    external.href = slide.src;
    prev.hidden = index <= 0;
    next.hidden = index >= slides.length - 1;
    zoomOut.disabled = view.scale <= GALLERY_ZOOM_MIN;
    zoomIn.disabled = view.scale >= GALLERY_ZOOM_MAX;
    zoomReset.textContent = `${Math.round(view.scale * 100)}%`;
    applyView(img, view);
    paintCursor();
  };

  const setView = (next: GalleryView) => {
    view = next;
    paint();
  };

  const go = (delta: number) => {
    const i = moveIndex(index, delta, slides.length);
    if (i === index) return;
    index = i;
    view = resetView();
    paint();
  };

  const open = (i: number) => {
    const own = sides.findIndex((side) => side.el === section);
    if (own >= 0) {
      sideIndex = own;
      slides = sides[own].slides;
    }
    index = moveIndex(i, 0, slides.length);
    view = resetView();
    shown = '';
    opener = slides[index]?.opener ?? null;
    paint();
    if (!dialog.open) dialog.showModal();
  };

  for (const button of openers) {
    button.addEventListener('click', () => {
      const i = Number(button.dataset.galleryIndex);
      if (!Number.isFinite(i) || i < 0) return;
      open(i);
    });
  }

  $<HTMLButtonElement>(dialog, '[data-gallery-close]').addEventListener('click', () => dialog.close());
  prev.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));
  zoomOut.addEventListener('click', () => setView(stepZoom(view.scale, view.pan, -1)));
  zoomIn.addEventListener('click', () => setView(stepZoom(view.scale, view.pan, 1)));
  zoomReset.addEventListener('click', () => setView(resetView()));

  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    dragging = false;
    pointers.clear();
    pinch = null;
    opener?.focus();
    opener = null;
  });

  dialog.addEventListener('keydown', (e) => {
    if (!dialog.open) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      go(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      go(1);
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      setView(stepZoom(view.scale, view.pan, 1));
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      setView(stepZoom(view.scale, view.pan, -1));
    } else if (e.key === '0') {
      e.preventDefault();
      setView(resetView());
    }
  });

  dialog.addEventListener(
    'wheel',
    (e) => {
      if (!dialog.open) return;
      e.preventDefault();
      if (!stage.contains(e.target as Node)) return;
      setView(zoomAt(view.scale, view.pan, wheelZoom(view.scale, e.deltaY), originOf(e.clientX, e.clientY)));
    },
    { passive: false },
  );

  stage.addEventListener('dblclick', (e) => {
    if (dragMoved > 4) return;
    e.preventDefault();
    setView(toggleZoom(view.scale, view.pan, originOf(e.clientX, e.clientY)));
  });

  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stage.setPointerCapture(e.pointerId);
    dragMoved = 0;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
    } else {
      dragging = view.scale > GALLERY_ZOOM_MIN;
    }
    paintCursor();
  });

  stage.addEventListener('pointermove', (e) => {
    const prevPoint = pointers.get(e.pointerId);
    if (!prevPoint) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragMoved += Math.hypot(e.clientX - prevPoint.x, e.clientY - prevPoint.y);
    if (pointers.size >= 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      setView(zoomAt(view.scale, view.pan, view.scale * (dist / pinch.dist), originOf(mid.x, mid.y)));
      pinch = { dist };
      return;
    }
    if (pointers.size === 1 && view.scale > GALLERY_ZOOM_MIN) {
      dragging = true;
      setView({ scale: view.scale, pan: panBy(view.pan, e.clientX - prevPoint.x, e.clientY - prevPoint.y, view.scale) });
    }
  });

  const endPointer = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    pinch = null;
    dragging = false;
    paintCursor();
  };
  stage.addEventListener('pointerup', endPointer);
  stage.addEventListener('pointercancel', endPointer);
  img.addEventListener('dragstart', (e) => e.preventDefault());
}

/** 詳細ページの画像ギャラリーをクリックでページ内拡大する。 */
export function initGalleryLightboxes(root: ParentNode = document): void {
  for (const section of root.querySelectorAll<HTMLElement>('[data-gallery]')) bindGallery(section);
}
