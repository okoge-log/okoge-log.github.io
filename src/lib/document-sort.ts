/**
 * 資料一覧の既定順。Notion 公開ビュー「All」:
 *   タグ（選択肢にある値のうち最も前のもの）→ Order → シリーズ → アイドルNo → 名前
 * 空の Order・シリーズ・アイドルNo は末尾。タグに選択肢が無い行も末尾。
 */
import {
  type SortKeyDef,
  type SortRule,
  compareNullable,
  isBlank,
  serializeSortRules,
} from './notion-sort.ts';

/** Notion の「タグ」選択肢順 */
export const DOCUMENT_TAG_ORDER = ['背景・設定資料', 'アイテム'] as const;

export interface DocumentSortable {
  id: string;
  name: string;
  tags: string[];
  /** Order 列。未設定は null */
  sortOrder: number | null;
  /** シリーズ列（区分） */
  category: string;
  characters: string[];
  date: string;
}

export interface DocumentSortContext {
  characterNo: ReadonlyMap<string, number>;
}

export const DOCUMENT_SORT_KEYS: SortKeyDef[] = [
  { id: 'default', label: 'デフォルト', type: 'select' },
  { id: 'date', label: '初出', type: 'date' },
  { id: 'name', label: 'タイトル', type: 'text' },
];

export const DOCUMENT_DEFAULT_RULES: SortRule[] = [{ key: 'default', dir: 'asc' }];

export const DOCUMENT_DEFAULT_SORT = serializeSortRules(DOCUMENT_DEFAULT_RULES);

const codePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 選択肢にあるタグのうち、定義順で最も前のもの。選択肢外のタグは無視する */
function tagRank(tags: readonly string[]): number | null {
  let best: number | null = null;
  for (const tag of tags) {
    const i = DOCUMENT_TAG_ORDER.indexOf(tag as (typeof DOCUMENT_TAG_ORDER)[number]);
    if (i < 0) continue;
    if (best === null || i < best) best = i;
  }
  return best;
}

/** 登場キャラクターの No の最小。未設定は空 */
function idolNo(doc: DocumentSortable, ctx: DocumentSortContext): number | null {
  let best: number | null = null;
  for (const name of doc.characters) {
    const n = ctx.characterNo.get(name);
    if (typeof n !== 'number' || !Number.isFinite(n)) continue;
    if (best === null || n < best) best = n;
  }
  return best;
}

function compareDefault(a: DocumentSortable, b: DocumentSortable, ctx: DocumentSortContext): number {
  return (
    compareNullable(tagRank(a.tags), tagRank(b.tags), 'asc', (v) => v === null, (x, y) => x - y) ||
    compareNullable(a.sortOrder, b.sortOrder, 'asc', (v) => v === null || !Number.isFinite(v), (x, y) => x - y) ||
    compareNullable(a.category, b.category, 'asc', isBlank, codePoint) ||
    compareNullable(idolNo(a, ctx), idolNo(b, ctx), 'asc', (v) => v === null, (x, y) => x - y) ||
    compareNullable(a.name, b.name, 'asc', isBlank, codePoint) ||
    codePoint(a.id, b.id)
  );
}

export function compareDocuments(a: DocumentSortable, b: DocumentSortable, rules: readonly SortRule[], ctx: DocumentSortContext): number {
  for (const r of rules) {
    const c =
      r.key === 'default'
        ? compareDefault(a, b, ctx) * (r.dir === 'asc' ? 1 : -1)
        : r.key === 'date'
          ? compareNullable(a.date, b.date, r.dir, isBlank, codePoint)
          : r.key === 'name'
            ? compareNullable(a.name, b.name, r.dir, isBlank, (x, y) => x.localeCompare(y, 'ja'))
            : 0;
    if (c !== 0) return c;
  }
  return 0;
}
