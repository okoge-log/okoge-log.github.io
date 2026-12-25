/**
 * 衣装＆立ち絵の標準の並び順 (Notion の公開ビュー「ALL」のソート定義に合わせる)。
 *
 *   1. メディア  2. キャラクターNo  3. 初出  4. 衣装タグ  5. 通常 / アナザー
 *   6. 表示種別  7. order(衣装)      8. order  9. 名前   (すべて昇順)
 *
 * 一覧の初期表示・他の並び順の同順位の決め方・テストがすべてこの1か所を使う。
 */

import {
  type SortKeyDef,
  type SortRule,
  compareNullable,
  isBlank,
  serializeSortRules,
} from './notion-sort.ts';

export interface CostumeSortOptions {
  /** 衣装＆立ち絵DBの「メディア」の選択肢 (Notion の定義順) */
  media: string[];
  /** 衣装種類DBの「タグ」の選択肢 (同) */
  tags: string[];
  /** 「通常 / アナザー」の選択肢 (同) */
  variant: string[];
  /** 「表示種別」の選択肢 (同) */
  kinds: string[];
}

export interface CostumeSortable {
  id: string;
  name: string;
  media: string[];
  character: string;
  /** 初出 (YYYY-MM-DD)。空文字なら不明 */
  date: string;
  /** 衣装種類のタグ (衣装タグ) */
  tags: string[];
  variant: string;
  kinds: string[];
  /** order(衣装) = 衣装種類の order。空なら null */
  typeOrder: number | null;
  /** order (Notion の列の値そのもの)。空なら null */
  sortOrder: number | null;
}

export interface CostumeSortConfig {
  /** キャラクター名 → キャラクターNo */
  characterNo: ReadonlyMap<string, number>;
  options: CostumeSortOptions;
}

const codePoints = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 空の値は昇順でも降順でも末尾 (Notion のビューと同じ)。空どうしは同順位 */
function withEmptyLast<T>(a: T | null, b: T | null, isEmpty: (v: T | null) => boolean, cmp: (x: T, y: T) => number): number {
  const ea = isEmpty(a);
  const eb = isEmpty(b);
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  return cmp(a as T, b as T);
}

/** 選択肢の定義順。定義に無い値は定義済みの後ろに置き、その中は文字コード順 */
const optionRank = (options: readonly string[], v: string): number => {
  const i = options.indexOf(v);
  return i < 0 ? options.length : i;
};
const compareOption = (options: readonly string[], a: string, b: string): number => optionRank(options, a) - optionRank(options, b) || codePoints(a, b);

/**
 * 複数選択は先頭の値だけを比べる (Notion のビューの挙動。全体の最小値や配列全体の辞書順では実データと一致しない)。
 * 先頭の値が同じなら同順位とし、次のキーに進む。
 */
const compareMulti = (options: readonly string[], a: readonly string[], b: readonly string[]): number =>
  withEmptyLast(a, b, (v) => !v || v.length === 0, (x, y) => compareOption(options, x[0], y[0]));

const compareNumber = (a: number | null, b: number | null): number =>
  withEmptyLast(a, b, (v) => v === null || !Number.isFinite(v), (x, y) => x - y);

export function createCostumeComparator(config: CostumeSortConfig): (a: CostumeSortable, b: CostumeSortable) => number {
  const { options, characterNo } = config;
  const noOf = (name: string): number | null => (name ? (characterNo.get(name) ?? null) : null);
  return (a, b) =>
    compareMulti(options.media, a.media, b.media) ||
    compareNumber(noOf(a.character), noOf(b.character)) ||
    withEmptyLast(a.date, b.date, (v) => !v, codePoints) ||
    compareMulti(options.tags, a.tags, b.tags) ||
    withEmptyLast(a.variant, b.variant, (v) => !v, (x, y) => compareOption(options.variant, x, y)) ||
    compareMulti(options.kinds, a.kinds, b.kinds) ||
    compareNumber(a.typeOrder, b.typeOrder) ||
    compareNumber(a.sortOrder, b.sortOrder) ||
    codePoints(a.name, b.name) ||
    codePoints(a.id, b.id);
}

export function sortCostumes<T extends CostumeSortable>(items: readonly T[], config: CostumeSortConfig): T[] {
  return [...items].sort(createCostumeComparator(config));
}

/** 一覧ポップアップ。既定は Notion 公開ビューの複合順 */
export const COSTUME_SORT_KEYS: SortKeyDef[] = [
  { id: 'default', label: 'デフォルト', type: 'select' },
  { id: 'date', label: '初出', type: 'date' },
  { id: 'name', label: 'タイトル', type: 'text' },
];

export const COSTUME_DEFAULT_RULES: SortRule[] = [{ key: 'default', dir: 'asc' }];

export const COSTUME_DEFAULT_SORT = serializeSortRules(COSTUME_DEFAULT_RULES);

const codePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function compareCostumeRules(a: CostumeSortable, b: CostumeSortable, rules: readonly SortRule[], config: CostumeSortConfig): number {
  const byDefault = createCostumeComparator(config);
  for (const r of rules) {
    const c =
      r.key === 'default'
        ? byDefault(a, b) * (r.dir === 'asc' ? 1 : -1)
        : r.key === 'date'
          ? compareNullable(a.date, b.date, r.dir, isBlank, codePoint)
          : r.key === 'name'
            ? compareNullable(a.name, b.name, r.dir, isBlank, (x, y) => x.localeCompare(y, 'ja'))
            : 0;
    if (c !== 0) return c;
  }
  return 0;
}
