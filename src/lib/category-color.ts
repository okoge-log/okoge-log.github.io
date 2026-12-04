import colorMap from '../data/category-colors.json';
import { detailColor } from './story-categories';

/**
 * カテゴリごとの色。src/data/category-colors.json (Pages CMS の「カテゴリの色」からも編集可) で `#rrggbb` を指定する。
 * 未設定・不正な値は、story-categories.ts の既定の色 (大カテゴリごとの色に近い色) になる。
 */
const HEX = /^#[0-9a-f]{6}$/i;
const COLORS = new Map<string, string>(
  (colorMap.colors as { category: string; color: string }[])
    .filter((c) => c.category && HEX.test((c.color ?? '').trim()))
    .map((c) => [c.category, c.color.trim().toLowerCase()]),
);

export const categoryColor = (name: string): string => COLORS.get(name) ?? detailColor(name);

/** バッジ用のインラインスタイル (色が空なら空文字) */
export function categoryStyle(name: string): string {
  return colorStyle(categoryColor(name));
}

/** 色 (#rrggbb) からバッジ用のインラインスタイルを作る */
export function colorStyle(c: string): string {
  if (!c) return '';
  return `background-color:color-mix(in srgb,${c} 16%,white);border-color:color-mix(in srgb,${c} 55%,white);color:color-mix(in srgb,${c} 55%,black)`;
}

/** 一覧のフィルタチップに付ける色見本 (HTML) */
export function categoryDot(name: string): string {
  const c = categoryColor(name);
  return c ? `<span aria-hidden="true" class="mr-1 inline-block h-2.5 w-2.5 rounded-full" style="background-color:${c}"></span>` : '';
}

/** 色見本 (HTML)。色は #rrggbb で直接渡す */
export function colorDot(c: string): string {
  return c ? `<span aria-hidden="true" class="mr-1 inline-block h-2.5 w-2.5 rounded-full" style="background-color:${c}"></span>` : '';
}
