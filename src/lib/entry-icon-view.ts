import { categoryColor } from './category-color';
import { ENTRY_ICON_PATH, MANGA_ICON_COLOR, STORY_SUMMARY_ICON_PATH, entryIconHtml, storyIconKey } from './entry-icon';
import { detailsOf } from './story-categories';
import { withBase } from './url';

/** ストーリーの種別アイコン (HTML)。色は先頭の詳細カテゴリの色 (カテゴリのバッジと同じ色分け) */
export function storyIcon(categories: readonly string[], sizeClass?: string): string {
  const first = detailsOf(categories)[0];
  return entryIconHtml(withBase(ENTRY_ICON_PATH[storyIconKey(categories)]), first ? categoryColor(first) : '#78716c', sizeClass);
}

export const mangaIcon = (sizeClass?: string): string => entryIconHtml(withBase(ENTRY_ICON_PATH.manga), MANGA_ICON_COLOR, sizeClass);

/** 「ストーリーまとめ」自体のアイコン (HTML) */
export const summaryIcon = (sizeClass?: string): string => entryIconHtml(withBase(STORY_SUMMARY_ICON_PATH), 'currentColor', sizeClass);
