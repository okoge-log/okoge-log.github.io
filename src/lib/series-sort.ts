/**
 * シリーズ一覧の並び順。
 *
 * ポップアップの選択肢と既定はストーリーと同じ (初出 / タイトル、既定は初出の新しい順)。
 * media / order の比較は明示ルール用に残す。
 *
 * 複数選択のメディアは先頭の値だけで比べる (衣装と同じ Notion 挙動)。
 * すべてのキーが同じなら 0 (元の並びを保つ)。
 */
import { MEDIA_ORDER } from './story-sort.ts';
import {
  type SortDir,
  type SortKeyDef,
  type SortRule,
  compareNullable,
  isBlank,
  serializeSortRules,
} from './notion-sort.ts';

export interface SeriesSortable {
  id: string;
  name: string;
  date: string;
  media: string[];
  /** order 列の素の値。未設定は null */
  orderValue: number | null;
}

/** ポップアップに出す並べ替えキー (ストーリーと同じ 初出・タイトル) */
export const SERIES_SORT_KEYS: SortKeyDef[] = [
  { id: 'date', label: '初出', type: 'date' },
  { id: 'name', label: 'タイトル', type: 'text' },
];

/** 既定: 初出の新しい順 (ストーリー一覧と同じ) */
export const SERIES_NOTION_SORT: SortRule[] = [{ key: 'date', dir: 'desc' }];

export const SERIES_DEFAULT_SORT = serializeSortRules(SERIES_NOTION_SORT);

const codePoints = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const mediaRank = (media: string): number => {
  const i = MEDIA_ORDER.indexOf(media === 'Other' ? 'その他' : media);
  return i >= 0 ? i : MEDIA_ORDER.length;
};

const firstMedia = (media: readonly string[]): string => media[0] ?? '';

function compareMedia(a: readonly string[], b: readonly string[], dir: SortDir): number {
  return compareNullable(firstMedia(a), firstMedia(b), dir, isBlank, (x, y) => mediaRank(x) - mediaRank(y) || codePoints(x, y));
}

function compareKey(a: SeriesSortable, b: SeriesSortable, key: string, dir: SortDir): number {
  switch (key) {
    case 'media':
      return compareMedia(a.media, b.media, dir);
    case 'date':
      return compareNullable(a.date, b.date, dir, isBlank, codePoints);
    case 'order':
      return compareNullable(a.orderValue, b.orderValue, dir, isBlank, (x, y) => x - y);
    case 'name':
      return compareNullable(a.name, b.name, dir, isBlank, (x, y) => x.localeCompare(y, 'ja'));
    default:
      return 0;
  }
}

export function compareSeries(a: SeriesSortable, b: SeriesSortable, rules: readonly SortRule[] = SERIES_NOTION_SORT): number {
  for (const r of rules) {
    const c = compareKey(a, b, r.key, r.dir);
    if (c !== 0) return c;
  }
  return 0;
}

export const sortSeries = <T extends SeriesSortable>(list: readonly T[], rules: readonly SortRule[] = SERIES_NOTION_SORT): T[] =>
  [...list].sort((a, b) => compareSeries(a, b, rules));
