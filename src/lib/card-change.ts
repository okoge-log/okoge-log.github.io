/**
 * チェンジ前後のペア。
 * 同じ名前・メディア・メインキャラクター・シリーズで、レアリティが無印と「+」の1組だけを結ぶ。
 * 同じ側が2枚ある、片側しか無い、EX / CP はペアにしない。
 */

const CHANGE_BASES = new Set(['N', 'R', 'SR', 'SSR']);

export interface ChangeCard {
  id: string;
  name: string;
  media: string;
  rarity: string;
  mainCharacters: readonly string[];
  seriesIds: readonly string[];
}

/** 無印側のレアリティ。チェンジ対象でなければ null */
export function changeBaseRarity(rarity: string): string | null {
  if (CHANGE_BASES.has(rarity)) return rarity;
  if (rarity.endsWith('+') && CHANGE_BASES.has(rarity.slice(0, -1))) return rarity.slice(0, -1);
  return null;
}

/** レアリティに + が付いたチェンジ後か */
export function isChangePlus(rarity: string): boolean {
  const base = changeBaseRarity(rarity);
  return base !== null && rarity !== base;
}

function changeKey(card: ChangeCard): string | null {
  const base = changeBaseRarity(card.rarity);
  if (!base) return null;
  const series = [...card.seriesIds].sort().join(',');
  return [card.name, card.media, card.mainCharacters[0] ?? '', series, base].join('\0');
}

/** 相手のカード。ペアが1対1のときだけ入る */
export function changePartners<T extends ChangeCard>(cards: readonly T[]): Map<string, T> {
  const buckets = new Map<string, T[]>();
  for (const card of cards) {
    const key = changeKey(card);
    if (!key) continue;
    const list = buckets.get(key);
    if (list) list.push(card);
    else buckets.set(key, [card]);
  }
  const out = new Map<string, T>();
  for (const list of buckets.values()) {
    const bases = list.filter((c) => !isChangePlus(c.rarity));
    const pluses = list.filter((c) => isChangePlus(c.rarity));
    if (bases.length !== 1 || pluses.length !== 1) continue;
    out.set(bases[0].id, pluses[0]);
    out.set(pluses[0].id, bases[0]);
  }
  return out;
}

/**
 * 一覧のペア表示。チェンジ後は、同じ絞り込み結果にチェンジ前があるとき一覧から外す。
 * 外した側はチェンジ前のカードにまとめて描く。
 */
export function foldChangePairs<T extends ChangeCard>(matched: readonly T[], partner: ReadonlyMap<string, T>): T[] {
  const ids = new Set(matched.map((c) => c.id));
  return matched.filter((c) => {
    if (!isChangePlus(c.rarity)) return true;
    const other = partner.get(c.id);
    return !other || !ids.has(other.id);
  });
}
