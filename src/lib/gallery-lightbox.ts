/** 詳細ギャラリーの拡大表示。倍率と前後移動は表示と切り離してここで決める。 */

export const GALLERY_ZOOM_MIN = 1;
export const GALLERY_ZOOM_MAX = 5;
export const GALLERY_ZOOM_STEP = 0.25;

export interface GalleryPan {
  x: number;
  y: number;
}

export interface GalleryView {
  scale: number;
  pan: GalleryPan;
}

export function clampZoom(scale: number): number {
  if (!Number.isFinite(scale)) return GALLERY_ZOOM_MIN;
  const rounded = Math.round(scale * 100) / 100;
  return Math.min(GALLERY_ZOOM_MAX, Math.max(GALLERY_ZOOM_MIN, rounded));
}

export function galleryCaption(pageName: string, n: number, total: number): string {
  const index = `${n} / ${total}`;
  const name = pageName.trim();
  return name ? `${name}　${index}` : index;
}

/** 端では止める。連番の外へループさせない。 */
export function moveIndex(index: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return Math.min(count - 1, Math.max(0, index + delta));
}

export function resetView(): GalleryView {
  return { scale: GALLERY_ZOOM_MIN, pan: { x: 0, y: 0 } };
}

/**
 * origin は画像枠の中心を原点としたカーソル位置。
 * その点が拡大後も同じ場所に残るようパンをずらす。等倍に戻したら中央へ戻す。
 */
export function zoomAt(scale: number, pan: GalleryPan, nextScale: number, origin: GalleryPan): GalleryView {
  const next = clampZoom(nextScale);
  if (next <= GALLERY_ZOOM_MIN) return resetView();
  if (next === scale) return { scale, pan };
  const ratio = next / scale;
  return {
    scale: next,
    pan: {
      x: origin.x * (1 - ratio) + pan.x * ratio,
      y: origin.y * (1 - ratio) + pan.y * ratio,
    },
  };
}

export function stepZoom(scale: number, pan: GalleryPan, direction: 1 | -1): GalleryView {
  return zoomAt(scale, pan, scale + direction * GALLERY_ZOOM_STEP, { x: 0, y: 0 });
}

/** 上方向のホイール (deltaY < 0) で拡大。 */
export function wheelZoom(scale: number, deltaY: number): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return clampZoom(scale);
  return clampZoom(scale * Math.exp(-deltaY * 0.0015));
}

export function panBy(pan: GalleryPan, dx: number, dy: number, scale: number): GalleryPan {
  if (scale <= GALLERY_ZOOM_MIN) return { x: 0, y: 0 };
  return { x: pan.x + dx, y: pan.y + dy };
}

/** 等倍付近なら 2 倍へ、すでに拡大していれば等倍へ戻す。 */
export function toggleZoom(scale: number, pan: GalleryPan, origin: GalleryPan): GalleryView {
  if (scale < 1.5) return zoomAt(scale, pan, 2, origin);
  return resetView();
}
