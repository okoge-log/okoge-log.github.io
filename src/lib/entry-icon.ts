/**
 * ストーリー・漫画の種別アイコンの割り当て (純粋関数。Node のテストからも読み込める)。
 * アイコンは public/icons/ の SVG (fill="currentColor") で、色は呼び出し側が指定する。
 *
 * 割り当て (判定は「大カテゴリ」。詳細カテゴリを経由して親の大カテゴリを求める。実データでは大・詳細が同名の「雑誌」「リアルイベント」):
 *   - 漫画 (漫画DB)                      → manga
 *   - 大カテゴリが「雑誌」のストーリー     → manga
 *   - 大カテゴリが「リアルイベント」        → performance
 *   - それ以外のストーリー (カテゴリ無しを含む) → story
 */
import { majorsOf } from './story-categories.ts';

export type EntryIconKey = 'story' | 'manga' | 'performance';

/** public/icons/ 配下のアイコン (base は含まない) */
export const ENTRY_ICON_PATH: Record<EntryIconKey, string> = {
  story: '/icons/story.svg',
  manga: '/icons/manga.svg',
  'performance': '/icons/performance.svg',
};

/** ストーリーまとめ自体 (ナビ・見出し) のアイコン */
export const STORY_SUMMARY_ICON_PATH = '/icons/dictionary.svg';

/**
 * アーカイブ詳細ページのメインタイトル横に置くページ種別アイコン。
 * archiveNav の icon と同じ public/icons/ を再利用する (語録は専用アイコン無し)。
 */
export type PageIconKey =
  | 'character'
  | 'unit'
  | 'series'
  | 'costume'
  | 'document'
  | 'card'
  | 'light'
  | 'music'
  | 'album'
  | 'manga';

export const PAGE_ICON_PATH: Record<PageIconKey, string> = {
  character: '/icons/character.svg',
  unit: '/icons/unit.svg',
  series: '/icons/series.svg',
  costume: '/icons/costume.svg',
  document: '/icons/document.svg',
  card: '/icons/card.svg',
  light: '/icons/light.svg',
  music: '/icons/song.svg',
  album: '/icons/album.svg',
  manga: '/icons/manga.svg',
};

/** 利用者から受け取った SVG。中身は書き換えず、ファイルをそのまま使う */
export const PAGE_ICON_AS_PROVIDED = ['/icons/song.svg', '/icons/album.svg'] as const;

/** 詳細 h1 の種別アイコン色 (ストーリーのカテゴリ無し時と同じ stone-500) */
export const PAGE_ICON_COLOR = '#78716c';

/** 詳細ページのメインタイトル横アイコン用サイズ (stories/[id] と揃える) */
export const DETAIL_TITLE_ICON_CLASS = 'mt-[0.3rem] h-5 w-5 sm:mt-[0.4rem] sm:h-6 sm:w-6';

/**
 * 詳細ページ h1 の共通クラス。
 * 一覧の SectionHeading (SideM ストーリーリンク集など) と同じ左の accent バー + 種別アイコン + タイトル並び。
 */
export const DETAIL_TITLE_H1_CLASS =
  'flex items-start gap-2 border-l-4 border-accent-500 pl-3 text-2xl font-bold leading-snug text-stone-900 sm:text-3xl';

export const MAGAZINE_MAJOR = '雑誌';
export const REAL_EVENT_MAJOR = 'リアルイベント';

/** 漫画アイコンの色 (漫画カードの帯・バッジと同じセピア。global.css の --color-manga-600) */
export const MANGA_ICON_COLOR = '#7a5a38';

/** ストーリーのカテゴリ (元データの名前でも表示名でも可) から、種別アイコンを決める */
export function storyIconKey(categories: readonly string[]): EntryIconKey {
  const majors = majorsOf(categories);
  if (majors.includes(REAL_EVENT_MAJOR)) return 'performance';
  if (majors.includes(MAGAZINE_MAJOR)) return 'manga';
  return 'story';
}

/** 種別アイコンの見た目 (SVG をマスクにして currentColor で塗る)。装飾用なので aria-hidden */
export function entryIconHtml(href: string, color: string, sizeClass = 'h-4 w-4'): string {
  const url = `url(&quot;${href.replace(/[&<>"']/g, '')}&quot;)`;
  const style = `color:${/^#[0-9a-f]{3,8}$/i.test(color) ? color : 'currentColor'};-webkit-mask:${url} center/contain no-repeat;mask:${url} center/contain no-repeat`;
  return `<span aria-hidden="true" data-entry-icon class="inline-block shrink-0 bg-current align-[-0.15em] ${sizeClass}" style="${style}"></span>`;
}
