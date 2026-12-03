import { createLocalImages } from './local-images';

/** 詳細ページ: ギャラリー内の <img data-local-key> を、紐づけたローカル画像で差し替える (解除で元に戻す) */
export function initGalleryLocal(prefix = 'local'): void {
  const imgs = [...document.querySelectorAll<HTMLImageElement>('img[data-local-key]')];
  if (imgs.length === 0 || !document.getElementById(`${prefix}-folder-btn`)) return;
  const original = new Map(imgs.map((i) => [i, { src: i.getAttribute('src') ?? '', cls: i.className }]));
  const local = createLocalImages({
    prefix,
    keys: () => imgs.map((i) => i.dataset.localKey as string),
    onChange: () => {
      for (const img of imgs) {
        const url = local.get(img.dataset.localKey as string);
        const o = original.get(img) as { src: string; cls: string };
        const note = img.closest('li')?.querySelector<HTMLElement>('[data-caption-note]');
        if (note) {
          note.dataset.orig ??= note.textContent ?? '';
          note.textContent = url ? '・ローカル画像(このブラウザのみ)' : note.dataset.orig;
        }
        if (url) {
          img.src = url;
          img.className = 'h-full w-full object-contain';
        } else {
          delete img.dataset.failed;
          img.src = o.src;
          img.className = o.cls;
        }
      }
    },
  });
}
