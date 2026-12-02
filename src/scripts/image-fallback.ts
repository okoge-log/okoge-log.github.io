import { withBase } from '../lib/url';

/**
 * 画像の読み込みに失敗した <img data-img-fallback> (R2 に未配置・Access 未ログインなど) をプレースホルダーへ差し替える。
 * error イベントはバブリングしないため capture で受ける。
 */
export function installImageFallback(): void {
  const fallback = (el: HTMLImageElement): void => {
    if (el.dataset.imgFallback === undefined || el.dataset.failed) return;
    el.dataset.failed = '1';
    el.src = withBase('/images/placeholder.svg');
    el.classList.add('opacity-60');
  };
  document.addEventListener(
    'error',
    (e) => {
      if (e.target instanceof HTMLImageElement) fallback(e.target);
    },
    true,
  );
  // スクリプトの実行前にすでに失敗していた画像も差し替える
  for (const img of document.querySelectorAll<HTMLImageElement>('img[data-img-fallback]')) {
    if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) fallback(img);
  }
}
