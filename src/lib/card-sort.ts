/**
 * フォト＆カード一覧の並び。
 * 既定（表示名「デフォルト」）は Notion ビューのソート:
 *   メディア昇順 → 初出の古い順 → ツアマスカード識別番号（並び替え用）の低い順
 *   → メインキャラクターのNo昇順 → order（レアリティ）の低い順 → シリーズ詳細 A→Z → 名前 A→Z
 * 空の値はそのキーでは常に末尾。
 */
import {
  type SortKeyDef,
  type SortRule,
  compareNullable,
  isBlank,
  serializeSortRules,
} from './notion-sort.ts';

/** Notion のメディア選択肢の並び（昇順はこれ） */
export const CARD_MEDIA_ORDER = ['サイスタ', 'モバエム', 'エムステ', 'ツアマス'] as const;

/** `cards.ts` の RARITY_ORDER と同じ（低いほど先） */
const RARITY_ORDER = ['N', 'N+', 'R', 'R+', 'SR', 'SR+', 'SSR', 'SSR+', 'EX', 'CP'];

export interface CardSortable {
  name: string;
  media: string;
  date: string;
  /** ツアマスカード識別番号2。並び替え用の数値はここから取る */
  tourNo2: string;
  rarity: string;
  mainCharacters: string[];
  characters: string[];
  seriesNames: string[];
}

export interface CardSortContext {
  characterNo: ReadonlyMap<string, number>;
}

/** ポップアップの選択肢。既定の複合順は「デフォルト」 */
export const CARD_SORT_KEYS: SortKeyDef[] = [
  { id: 'default', label: 'デフォルト', type: 'select' },
  { id: 'date', label: '初出', type: 'date' },
  { id: 'name', label: 'タイトル', type: 'text' },
];

export const CARD_DEFAULT_RULES: SortRule[] = [{ key: 'default', dir: 'asc' }];

export const CARD_DEFAULT_SORT = serializeSortRules(CARD_DEFAULT_RULES);

const codePoints = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const mediaRank = (media: string): number => {
  const i = CARD_MEDIA_ORDER.indexOf(media as (typeof CARD_MEDIA_ORDER)[number]);
  return i < 0 ? CARD_MEDIA_ORDER.length : i;
};

/** 識別番号2の数値。無い・数値でないものは空 */
export function tourSortNumber(tourNo2: string): number | null {
  if (!tourNo2.trim() || !/^\d+$/.test(tourNo2.trim())) return null;
  return Number(tourNo2);
}

/** メインキャラクターの先頭だけ。登場キャラ全体には戻さない。メインが無いときは空 */
function characterNoOf(card: CardSortable, ctx: CardSortContext): number | null {
  const name = card.mainCharacters[0] ?? '';
  if (!name) return null;
  const n = ctx.characterNo.get(name);
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

function rarityOrder(rarity: string): number | null {
  const rank = RARITY_ORDER.indexOf(rarity);
  return rank < 0 ? null : rank;
}

/** デフォルト（Notion の昇順スタック）。0 なら同順位 */
export function compareCardsDefault(a: CardSortable, b: CardSortable, ctx: CardSortContext): number {
  return (
    compareNullable(a.media, b.media, 'asc', isBlank, (x, y) => mediaRank(x) - mediaRank(y) || codePoints(x, y)) ||
    compareNullable(a.date, b.date, 'asc', isBlank, codePoints) ||
    compareNullable(tourSortNumber(a.tourNo2), tourSortNumber(b.tourNo2), 'asc', (v) => v === null, (x, y) => x - y) ||
    compareNullable(characterNoOf(a, ctx), characterNoOf(b, ctx), 'asc', (v) => v === null, (x, y) => x - y) ||
    compareNullable(rarityOrder(a.rarity), rarityOrder(b.rarity), 'asc', (v) => v === null, (x, y) => x - y) ||
    compareNullable(a.seriesNames[0] ?? '', b.seriesNames[0] ?? '', 'asc', isBlank, (x, y) => x.localeCompare(y, 'ja')) ||
    compareNullable(a.name, b.name, 'asc', isBlank, (x, y) => x.localeCompare(y, 'ja'))
  );
}

export function compareCards(a: CardSortable, b: CardSortable, rules: readonly SortRule[], ctx: CardSortContext): number {
  for (const r of rules) {
    if (r.key === 'default') {
      const c = compareCardsDefault(a, b, ctx);
      if (c !== 0) return r.dir === 'asc' ? c : -c;
      continue;
    }
    const c =
      r.key === 'date'
        ? compareNullable(a.date, b.date, r.dir, isBlank, codePoints)
        : r.key === 'name'
          ? compareNullable(a.name, b.name, r.dir, isBlank, (x, y) => x.localeCompare(y, 'ja'))
          : 0;
    if (c !== 0) return c;
  }
  return 0;
}
