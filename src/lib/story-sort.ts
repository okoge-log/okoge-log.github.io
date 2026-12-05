/**
 * ストーリーの並び順 (一覧・詳細・タイムラインで共通)。Notion ストーリーDBのビューのソート指定に合わせる。
 * 依存を持たない純粋関数だけにしてあるので、ブラウザ・Astro・Node のテストのどこからでも読み込める。
 *
 * ソートキー (上ほど優先。先頭が第1キー) と、元 Notion のプロパティ:
 *   1. 初出            date 型           → date            (YYYY-MM-DD の文字列。そのまま辞書順で比較)
 *   2. 初出メディア    ロールアップ      → media           (カテゴリDBの初出メディア。MEDIA_ORDER の並びで比較)
 *   3. order(シリーズ) ロールアップ      → seriesOrder     (リレーション先シリーズの order 数値)
 *   4. order           数値              → orderValue      (元データの値そのまま。欠けていれば null)
 *   5. エピソード番号  数値              → episodeNo
 *
 * 値が空 (空文字・null) の行は、昇順・降順どちらのキーでもそのキーでは常に末尾に置き、次のキーに進む。
 * すべてのキーが同じなら 0 を返す (Array.prototype.sort は安定なので、元の並びが保たれる)。
 */

import {
  type SortDir,
  type SortKeyDef,
  type SortRule,
  compareNullable,
  isBlank,
  serializeSortRules,
} from './notion-sort.ts';

export type { SortDir, SortRule } from './notion-sort.ts';

export interface StorySortable {
  date: string;
  media: string;
  /** order(シリーズ): 先頭のシリーズの order。シリーズなし・未設定は null */
  seriesOrder: number | null;
  /** order 列の素の値。`order` (欠けていると配列位置で補われる値) とは別。未設定は null */
  orderValue: number | null;
  episodeNo: number | null;
  /** タイトル (一覧の並べ替え UI 用。未指定時は比較しない) */
  name?: string;
}

/** 初出メディアの並び (Notion のセレクト選択肢順 = カテゴリDBの order 順)。ここに無い媒体は末尾側に回す */
export const MEDIA_ORDER = ['モバエム', 'エムステ', 'サイスタ', 'ポータル', 'ツアマス', 'その他'];

export const STORY_SORT_KEYS: SortKeyDef[] = [
  { id: 'date', label: '初出', type: 'date' },
  { id: 'media', label: '初出メディア', type: 'select' },
  { id: 'seriesOrder', label: 'order(シリーズ)', type: 'number' },
  { id: 'order', label: 'order', type: 'number' },
  { id: 'episodeNo', label: 'エピソード番号', type: 'number' },
  { id: 'name', label: 'タイトル', type: 'text' },
];

export interface StorySortSpec {
  date: SortDir;
  media: SortDir;
  seriesOrder: SortDir;
  order: SortDir;
  episodeNo: SortDir;
}

/** ストーリーページの並び順 (Notion の指定: 初出=新しい順 / 初出メディア=昇順 / order(シリーズ)=降順 / order=降順 / エピソード番号=降順) */
export const NOTION_SORT: StorySortSpec = { date: 'desc', media: 'asc', seriesOrder: 'desc', order: 'desc', episodeNo: 'desc' };

/** Notion ビュー準拠の既定ルール (並べ替えポップアップ用) */
export const STORY_NOTION_SORT: SortRule[] = [
  { key: 'date', dir: 'desc' },
  { key: 'media', dir: 'asc' },
  { key: 'seriesOrder', dir: 'desc' },
  { key: 'order', dir: 'desc' },
  { key: 'episodeNo', dir: 'desc' },
];

export const STORY_DEFAULT_SORT = serializeSortRules(STORY_NOTION_SORT);

/** 古い順 (タイムライン・履修順)。初出以降のキーはすべて昇順にして、シリーズ・エピソードが自然な順に並ぶようにする */
export const CHRONOLOGICAL_SORT: StorySortSpec = { date: 'asc', media: 'asc', seriesOrder: 'asc', order: 'asc', episodeNo: 'asc' };

const isEmpty = (v: string | number | null | undefined): boolean => isBlank(v);

/** 空は dir に関わらず末尾。両方空なら 0 */
function compareValue<T extends string | number>(a: T | null, b: T | null, dir: SortDir, cmp: (x: T, y: T) => number): number {
  return compareNullable(a, b, dir, isEmpty, cmp);
}

const cmpNumber = (a: number, b: number): number => a - b;
const cmpDate = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 媒体の序列: MEDIA_ORDER 内はその位置、それ以外の媒体はその後ろ (媒体名の辞書順)。ストーリーの Other は「その他」と同列 */
export function mediaRank(media: string): number {
  const key = media === 'Other' ? 'その他' : media;
  const i = MEDIA_ORDER.indexOf(key);
  return i >= 0 ? i : MEDIA_ORDER.length;
}

function compareMedia(a: string, b: string, dir: SortDir): number {
  return compareValue(a, b, dir, (x, y) => mediaRank(x) - mediaRank(y) || (x < y ? -1 : x > y ? 1 : 0));
}

function compareStoryKey(a: StorySortable, b: StorySortable, key: string, dir: SortDir): number {
  switch (key) {
    case 'date':
      return compareValue(a.date, b.date, dir, cmpDate);
    case 'media':
      return compareMedia(a.media, b.media, dir);
    case 'seriesOrder':
      return compareValue(a.seriesOrder, b.seriesOrder, dir, cmpNumber);
    case 'order':
      return compareValue(a.orderValue, b.orderValue, dir, cmpNumber);
    case 'episodeNo':
      return compareValue(a.episodeNo, b.episodeNo, dir, cmpNumber);
    case 'name':
      return compareNullable(a.name ?? '', b.name ?? '', dir, isBlank, (x, y) => x.localeCompare(y, 'ja'));
    default:
      return 0;
  }
}

export function compareStoriesByRules(a: StorySortable, b: StorySortable, rules: readonly SortRule[]): number {
  for (const r of rules) {
    const c = compareStoryKey(a, b, r.key, r.dir);
    if (c !== 0) return c;
  }
  return 0;
}

export function compareStories(a: StorySortable, b: StorySortable, spec: StorySortSpec = NOTION_SORT): number {
  return (
    compareValue(a.date, b.date, spec.date, cmpDate) ||
    compareMedia(a.media, b.media, spec.media) ||
    compareValue(a.seriesOrder, b.seriesOrder, spec.seriesOrder, cmpNumber) ||
    compareValue(a.orderValue, b.orderValue, spec.order, cmpNumber) ||
    compareValue(a.episodeNo, b.episodeNo, spec.episodeNo, cmpNumber)
  );
}

/** 新しい順 (Notion のソート指定どおり) */
export const compareStoriesNewest = (a: StorySortable, b: StorySortable): number => compareStories(a, b, NOTION_SORT);

/** 古い順 (タイムライン用) */
export const compareStoriesOldest = (a: StorySortable, b: StorySortable): number => compareStories(a, b, CHRONOLOGICAL_SORT);

export const sortStoriesNewest = <T extends StorySortable>(list: readonly T[]): T[] => [...list].sort(compareStoriesNewest);
export const sortStoriesOldest = <T extends StorySortable>(list: readonly T[]): T[] => [...list].sort(compareStoriesOldest);

/**
 * order(シリーズ) の求め方。ロールアップの元になるリレーションのうち先頭のシリーズの order を使う
 * (リンク生成が先頭シリーズを使うのと同じ扱い。複数シリーズを持つストーリーは全体の 1.2% 程度)。
 */
export function seriesOrderOf(seriesIds: readonly string[], orderBySeriesId: ReadonlyMap<string, number | null | undefined>): number | null {
  const first = seriesIds[0];
  if (!first) return null;
  const v = orderBySeriesId.get(first);
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
