/**
 * シリーズ一覧の並び順。Notion シリーズDBギャラリー「All」のソートに合わせる。
 *
 *   1. メディア (select)  2. 初出 (date)  3. order (number)  4. 名前 (title)
 *   いずれも既定は昇順。空は末尾。
 *
 * 複数選択のメディアは先頭の値だけで比べる (衣装と同じ Notion 挙動)。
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

export const SERIES_SORT_KEYS: SortKeyDef[] = [
  { id: 'media', label: 'メディア', type: 'select' },
  { id: 'date', label: '初出', type: 'date' },
  { id: 'order', label: 'order', type: 'number' },
  { id: 'name', label: '名前', type: 'text' },
];

/** Notion ビュー準拠の既定 (media → 初出 → order → name、すべて昇順) */
export const SERIES_NOTION_SORT: SortRule[] = [
  { key: 'media', dir: 'asc' },
  { key: 'date', dir: 'asc' },
  { key: 'order', dir: 'asc' },
  { key: 'name', dir: 'asc' },
];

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
      return compareNullable(a.name, b.name, dir, isBlank, (x, y) => x.localeCompare(y, 'ja') || codePoints(x, y));
    default:
      return 0;
  }
}

export function compareSeries(a: SeriesSortable, b: SeriesSortable, rules: readonly SortRule[] = SERIES_NOTION_SORT): number {
  for (const r of rules) {
    const c = compareKey(a, b, r.key, r.dir);
    if (c !== 0) return c;
  }
  return codePoints(a.id, b.id);
}

export const sortSeries = <T extends SeriesSortable>(list: readonly T[], rules: readonly SortRule[] = SERIES_NOTION_SORT): T[] =>
  [...list].sort((a, b) => compareSeries(a, b, rules));
