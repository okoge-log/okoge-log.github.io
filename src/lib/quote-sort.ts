/**
 * 語録一覧の並び順 (Notion 風ポップアップ用)。
 * ストーリー／シリーズの「初出・タイトル」限定に合わせ、キーは初出とタイトルのみ。
 */
import {
  type SortDir,
  type SortKeyDef,
  type SortRule,
  compareNullable,
  isBlank,
  serializeSortRules,
} from './notion-sort.ts';

export interface QuoteSortable {
  id: string;
  title: string;
  /** 読み (タイトル比較の補助) */
  reading: string;
  /** 初出日 (YYYY-MM-DD など)。空は不明 */
  firstAppearance: string;
  /** 同点時の安定化用 (取り込み順) */
  order: number;
}

export const QUOTE_SORT_KEYS: SortKeyDef[] = [
  { id: 'date', label: '初出', type: 'date' },
  { id: 'name', label: 'タイトル', type: 'text' },
];

/** 既定: 初出が新しい順 (ストーリー一覧と同方向) */
export const QUOTE_NOTION_SORT: SortRule[] = [{ key: 'date', dir: 'desc' }];

export const QUOTE_DEFAULT_SORT = serializeSortRules(QUOTE_NOTION_SORT);

const codePoints = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const collator = new Intl.Collator('ja');

const titleKey = (q: QuoteSortable): string => q.reading || q.title;

function compareKey(a: QuoteSortable, b: QuoteSortable, key: string, dir: SortDir): number {
  switch (key) {
    case 'date':
      return compareNullable(a.firstAppearance, b.firstAppearance, dir, isBlank, codePoints);
    case 'name':
      return compareNullable(titleKey(a), titleKey(b), dir, isBlank, (x, y) => collator.compare(x, y) || codePoints(x, y));
    default:
      return 0;
  }
}

export function compareQuotes(a: QuoteSortable, b: QuoteSortable, rules: readonly SortRule[] = QUOTE_NOTION_SORT): number {
  for (const r of rules) {
    const c = compareKey(a, b, r.key, r.dir);
    if (c !== 0) return c;
  }
  return a.order - b.order || codePoints(a.id, b.id);
}

export const sortQuotes = <T extends QuoteSortable>(list: readonly T[], rules: readonly SortRule[] = QUOTE_NOTION_SORT): T[] =>
  [...list].sort((a, b) => compareQuotes(a, b, rules));

/**
 * 旧 URL (`new` / `kana` / `first-asc` / `first-desc`) を新形式へ寄せる。
 * 解釈できなければ null (呼び出し側で既定を使う)。
 */
export function migrateLegacyQuoteSort(raw: string | null | undefined): string | null {
  if (!raw) return null;
  switch (raw) {
    case 'new':
    case 'first-desc':
      return 'date.desc';
    case 'first-asc':
      return 'date.asc';
    case 'kana':
      return 'name.asc';
    default:
      return null;
  }
}
