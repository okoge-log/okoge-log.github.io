import colorMap from '../data/category-colors.json';

/**
 * カテゴリごとの色。src/data/category-colors.json (Pages CMS の「カテゴリの色」からも編集可) で `#rrggbb` を指定する。
 * 未設定・不正な値は無色 (従来のグレー)。
 */
const HEX = /^#[0-9a-f]{6}$/i;
const COLORS = new Map<string, string>(
  (colorMap.colors as { category: string; color: string }[])
    .filter((c) => c.category && HEX.test((c.color ?? '').trim()))
    .map((c) => [c.category, c.color.trim().toLowerCase()]),
);

export const categoryColor = (name: string): string => COLORS.get(name) ?? '';

/** バッジ用のインラインスタイル (色未設定なら空文字。その場合は既定のグレーのクラスが効く) */
export function categoryStyle(name: string): string {
  const c = categoryColor(name);
  if (!c) return '';
  return `background-color:color-mix(in srgb,${c} 16%,white);border-color:color-mix(in srgb,${c} 55%,white);color:color-mix(in srgb,${c} 55%,black)`;
}

/** 一覧のフィルタチップに付ける色見本 (HTML) */
export function categoryDot(name: string): string {
  const c = categoryColor(name);
  return c ? `<span aria-hidden="true" class="mr-1 inline-block h-2.5 w-2.5 rounded-full" style="background-color:${c}"></span>` : '';
}
