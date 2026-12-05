import { categoryColor } from './category-color';
import {
  DETAIL_TITLE_ICON_CLASS,
  ENTRY_ICON_PATH,
  MANGA_ICON_COLOR,
  PAGE_ICON_COLOR,
  PAGE_ICON_PATH,
  STORY_SUMMARY_ICON_PATH,
  entryIconHtml,
  storyIconKey,
  type PageIconKey,
} from './entry-icon';
import { detailsOf } from './story-categories';
import { withBase } from './url';

export { DETAIL_TITLE_H1_CLASS, DETAIL_TITLE_ICON_CLASS } from './entry-icon';

/** ストーリーの種別アイコン (HTML)。色は先頭の詳細カテゴリの色 (カテゴリのバッジと同じ色分け) */
export function storyIcon(categories: readonly string[], sizeClass?: string): string {
  const first = detailsOf(categories)[0];
  return entryIconHtml(withBase(ENTRY_ICON_PATH[storyIconKey(categories)]), first ? categoryColor(first) : PAGE_ICON_COLOR, sizeClass);
}

export const mangaIcon = (sizeClass?: string): string => entryIconHtml(withBase(ENTRY_ICON_PATH.manga), MANGA_ICON_COLOR, sizeClass);

/** 「ストーリーまとめ」自体のアイコン (HTML) */
export const summaryIcon = (sizeClass?: string): string => entryIconHtml(withBase(STORY_SUMMARY_ICON_PATH), 'currentColor', sizeClass);

/** アーカイブ詳細のメインタイトル横に置くページ種別アイコン (装飾・aria-hidden) */
export function pageIcon(key: PageIconKey, sizeClass: string = DETAIL_TITLE_ICON_CLASS): string {
  return entryIconHtml(withBase(PAGE_ICON_PATH[key]), PAGE_ICON_COLOR, sizeClass);
}
