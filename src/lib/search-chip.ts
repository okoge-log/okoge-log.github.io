import { personalColor, unitPaletteColor } from './palette';
import { thumbnailByName } from './thumbnail';

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** ストーリー一覧の検索ボタンと同じ余白。キャラクターは顔、ユニットは色ドット。件数は出さない。 */
export const CHARACTER_CHIP_CLASS = '!pl-1.5 gap-1.5';
export const UNIT_CHIP_CLASS = '!pl-2 gap-1.5';

/** キャラクターの顔。個人カラーで縁取る */
export function characterFaceHtml(name: string, fallbackPath = ''): string {
  const src = thumbnailByName(name, fallbackPath);
  const hex = personalColor(name);
  const ring = hex ? ` style="box-shadow:0 0 0 1px ${hex}"` : '';
  return src
    ? `<img src="${esc(src)}" alt="" width="20" height="20" loading="lazy" decoding="async" class="h-5 w-5 shrink-0 rounded-full bg-white object-cover"${ring} />`
    : `<span aria-hidden="true" class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-stone-200 text-[10px] text-stone-600"${ring}>${esc(name.slice(0, 1))}</span>`;
}

/** キャラクター検索ボタンの中身。顔アイコンを個人カラーで縁取る */
export function characterSearchLabel(name: string, fallbackPath = ''): string {
  return `${characterFaceHtml(name, fallbackPath)}${esc(name)}`;
}

/** ユニットの色丸。色はカラー対応表の種別「ユニット」だけ */
export function unitMarkHtml(name: string): string {
  const hex = unitPaletteColor(name);
  if (hex) {
    return `<span aria-hidden="true" class="inline-block h-5 w-5 shrink-0 rounded-full border border-black/15" style="background-color:${hex}"></span>`;
  }
  return `<span aria-hidden="true" class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-stone-200 text-[10px] text-stone-600">${esc(name.slice(0, 1))}</span>`;
}

/** ユニット検索ボタンの中身。色はカラー対応表の種別「ユニット」だけ */
export function unitSearchLabel(name: string): string {
  const hex = unitPaletteColor(name);
  const dot = hex
    ? `<span aria-hidden="true" class="inline-block h-3 w-3 shrink-0 rounded-full border border-black/15" style="background-color:${hex}"></span>`
    : '';
  return `${dot}${esc(name)}`;
}
