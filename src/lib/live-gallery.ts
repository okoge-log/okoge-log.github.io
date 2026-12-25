import type { GalleryImage } from './image-visibility';

const esc = (value: string) =>
  value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);

export function gallerySignature(images: GalleryImage[]): string {
  return images.map((img) => `${img.n}:${img.visibility}:${img.url}:${img.reason}`).join('|');
}

function frameHtml(img: GalleryImage, alt: string, total: number, slideIndex: number, placeholder: string, frameClass: string, imageClass: string): string {
  const badge =
    total > 1
      ? `<span class="pointer-events-none absolute top-2 left-2 z-10 rounded bg-stone-950/70 px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-white tabular-nums">${img.n} / ${total}</span>`
      : '';
  const body = img.url
    ? `<button type="button" class="relative block min-w-0 max-w-full cursor-zoom-in overflow-hidden rounded-xl border border-stone-200 bg-stone-100 text-left shadow-sm" data-gallery-open data-gallery-index="${slideIndex}" data-gallery-src="${esc(img.url)}" data-gallery-n="${img.n}" aria-label="${esc(alt)}の画像 ${img.n} を拡大表示">${badge}<img src="${esc(img.url)}" alt="${esc(alt)} (${img.n}/${total})" loading="lazy" decoding="async" data-placeholder-src="${esc(placeholder)}" data-img-fallback class="${esc(imageClass)}" /></button>`
    : `<div class="relative flex min-h-48 items-center justify-center rounded-xl border border-stone-200 bg-stone-100">${badge}<img src="${esc(placeholder)}" alt="" data-placeholder-src="${esc(placeholder)}" class="h-24 w-full object-contain p-8 opacity-50" /></div>`;
  const note = img.visibility === 'private' ? `<p class="mt-1.5 text-center text-xs text-stone-500">${img.url ? '個人用画像' : '個人用画像(この環境では非表示)'}</p>` : '';
  return `<li class="${esc(frameClass)}">${body}${note}</li>`;
}

function dialogHtml(captionId: string, firstUrl: string): string {
  return `<dialog data-gallery-dialog aria-labelledby="${esc(captionId)}" class="gallery-lightbox m-auto h-[min(92dvh,56rem)] w-[min(96vw,72rem)] max-h-none max-w-none overflow-hidden rounded-xl border border-stone-300 bg-white p-0 shadow-2xl backdrop:bg-stone-900/60">
          <div class="flex h-full min-h-0 flex-col">
            <div class="flex shrink-0 flex-col gap-2 border-b border-stone-200 px-3 py-2">
              <div data-gallery-sides hidden class="flex flex-wrap gap-1" role="group" aria-label="チェンジ前後"></div>
              <div class="flex flex-wrap items-center gap-2">
              <p id="${esc(captionId)}" class="flex min-w-0 flex-1 items-baseline gap-2 text-sm font-bold text-stone-800">
                <span data-gallery-name class="min-w-0 truncate"></span>
                <span data-gallery-index class="shrink-0 tabular-nums font-medium text-stone-600"></span>
              </p>
              <div class="flex items-center gap-1">
                <button type="button" data-gallery-zoom-out class="btn-outline !px-2.5 !py-1.5 text-sm" aria-label="縮小">−</button>
                <button type="button" data-gallery-zoom-reset class="btn-outline min-w-14 !px-2 !py-1.5 text-xs tabular-nums" aria-label="表示倍率を戻す">100%</button>
                <button type="button" data-gallery-zoom-in class="btn-outline !px-2.5 !py-1.5 text-sm" aria-label="拡大">＋</button>
              </div>
              <a data-gallery-external class="btn-outline !px-3 !py-1.5 text-xs" target="_blank" rel="noopener noreferrer" href="${esc(firstUrl)}">別ウィンドウで開く</a>
              <button type="button" data-gallery-close class="btn-outline !px-3 !py-1.5 text-xs">閉じる</button>
              </div>
            </div>
            <div class="grid min-h-0 flex-1 grid-cols-2 grid-rows-[minmax(0,1fr)_auto] bg-stone-100 sm:grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] sm:grid-rows-1">
              <button type="button" data-gallery-prev class="col-start-1 row-start-2 grid min-h-12 place-items-center border-t border-stone-200 text-3xl leading-none text-stone-800 hover:bg-stone-200 sm:row-start-1 sm:min-h-0 sm:border-t-0 sm:border-r" aria-label="前の画像" title="前の画像 (←)"><span aria-hidden="true">‹</span></button>
              <div data-gallery-stage class="relative col-span-2 col-start-1 row-start-1 min-h-0 cursor-zoom-in overflow-hidden sm:col-span-1 sm:col-start-2">
                <img data-gallery-view alt="" draggable="false" class="absolute inset-0 h-full w-full select-none object-contain" />
              </div>
              <button type="button" data-gallery-next class="col-start-2 row-start-2 grid min-h-12 place-items-center border-t border-l border-stone-200 text-3xl leading-none text-stone-800 hover:bg-stone-200 sm:col-start-3 sm:row-start-1 sm:min-h-0 sm:border-t-0 sm:border-l" aria-label="次の画像" title="次の画像 (→)"><span aria-hidden="true">›</span></button>
            </div>
          </div>
        </dialog>`;
}

export function renderLiveGallerySection(
  section: { dataset: { galleryDb?: string; galleryId?: string; galleryReady?: string }; hidden: boolean; innerHTML: string },
  images: GalleryImage[],
  opts: { alt: string; heading: string; placeholder: string; frameClass: string; imageClass: string; columns: number },
): void {
  const db = section.dataset.galleryDb || '';
  const id = section.dataset.galleryId || '';
  const captionId = `gallery-caption-${db}-${id}`;
  const slides = images.filter((img) => img.url);
  const privateCount = images.filter((img) => img.visibility === 'private').length;
  const frames = images
    .map((img) => frameHtml(img, opts.alt, images.length, slides.indexOf(img), opts.placeholder, opts.frameClass, opts.imageClass))
    .join('');
  const list =
    opts.columns === 2
      ? `<div id="gallery" class="flex flex-col gap-6"><ul class="grid w-full grid-cols-3 justify-items-start gap-x-4 gap-y-4">${frames}</ul></div>`
      : `<ul id="gallery-${esc(db)}-${esc(id)}" class="grid grid-cols-1 justify-items-center gap-4">${frames}</ul>`;
  const note =
    privateCount > 0 && images.some((img) => img.reason !== 'ok')
      ? `<p class="mb-3 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs leading-relaxed text-stone-600">このページの画像は<strong>個人用</strong>です。公開サイトには表示されません。</p>`
      : '';
  section.hidden = images.length === 0;
  section.innerHTML = `<h2 id="gallery-heading-${esc(db)}-${esc(id)}" class="mb-2 text-lg font-bold text-stone-900">${esc(opts.heading)} <span class="text-sm font-normal text-stone-500">(${images.length}枚)</span></h2>${note}${images.length ? list : ''}${slides.length ? dialogHtml(captionId, slides[0].url) : ''}`;
  delete section.dataset.galleryReady;
}
