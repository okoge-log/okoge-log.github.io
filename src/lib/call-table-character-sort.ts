import type { CallTableBrand, CallTableCharacter } from './types.ts';

/**
 * 呼称表 UI のブランド表示順（利用者指定）。
 * B04 SideM → B01 アイドルマスター → B02 シンデレラ → B03 ミリオン →
 * B06 学園アイドルマスター → B07 vα-liv → （一覧に無い B05 シャイニーカラーズ）→ B08 その他
 */
export const CALL_TABLE_BRAND_SORT_IDS = ['B04', 'B01', 'B02', 'B03', 'B06', 'B07', 'B05', 'B08'] as const;

export const CALL_TABLE_PRODUCER_NAME = 'プロデューサー';

/** 呼称表の「その他」ブランド。最初に出るプロデューサーはここ以外へ紐づける */
export const CALL_TABLE_OTHER_BRAND_ID = 'B08';

/** 最初に出るプロデューサーが属するブランド。その他は含めない */
export function callTableProducerBrandIds(brands: readonly Pick<CallTableBrand, 'id' | 'name'>[]): string[] {
  const other = new Set(
    brands.filter((b) => b.id === CALL_TABLE_OTHER_BRAND_ID || b.name === 'その他').map((b) => b.id),
  );
  const known = new Set(brands.map((b) => b.id));
  const ordered: string[] = CALL_TABLE_BRAND_SORT_IDS.filter((id) => known.has(id) && !other.has(id));
  const rest = brands.map((b) => b.id).filter((id) => !other.has(id) && !ordered.includes(id));
  return [...ordered, ...rest];
}

export function brandIdsForCallTableCharacter(
  c: Pick<CallTableCharacter, 'name' | 'brandIds'> | undefined,
  producerBrandIds: readonly string[],
): string[] {
  if (isCallTableProducer(c)) return [...producerBrandIds];
  return c?.brandIds ?? [];
}

/** 検索エリアで最初から展開するキャラクタータイプ（`type` 列） */
export const CALL_TABLE_PRIMARY_CHARACTER_TYPES = new Set([
  'アイドル',
  CALL_TABLE_PRODUCER_NAME,
  '社長',
  '事務員',
  'マスコット',
]);

/** その他エリアに入れないキャラクタータイプ。これ以外のタグ、または未設定は「その他」 */
export const CALL_TABLE_MAIN_CHARACTER_TYPES = new Set([
  'アイドル',
  '事務員',
  '社長',
  'マスコット',
  '教員・トレーナー',
]);

const brandRankOf = (() => {
  const map = new Map<string, number>();
  CALL_TABLE_BRAND_SORT_IDS.forEach((id, i) => map.set(id, i));
  return (brandId: string | undefined): number => (brandId && map.has(brandId) ? (map.get(brandId) as number) : Number.POSITIVE_INFINITY);
})();

export function sortCallTableBrands<T extends CallTableBrand>(brands: T[]): T[] {
  const order = new Map<string, number>(CALL_TABLE_BRAND_SORT_IDS.map((id, i) => [id, i]));
  return [...brands].sort((a, b) => {
    const ra = order.get(a.id) ?? Number.POSITIVE_INFINITY;
    const rb = order.get(b.id) ?? Number.POSITIVE_INFINITY;
    if (ra !== rb) return ra - rb;
    return (a.no ?? Number.POSITIVE_INFINITY) - (b.no ?? Number.POSITIVE_INFINITY) || a.name.localeCompare(b.name, 'ja');
  });
}

export const isCallTableProducer = (c: Pick<CallTableCharacter, 'name'> | undefined): boolean => c?.name === CALL_TABLE_PRODUCER_NAME;

const callTableTypeTags = (type: string): string[] =>
  type
    .split(/[,、，]/)
    .map((tag) => tag.trim())
    .filter(Boolean);

/** 検索エリアで最初から展開するタイプ。未設定、またはメイン以外のタグがあるときは「その他」 */
export const isCallTablePrimaryType = (type: string | undefined): boolean => {
  if (!type) return false;
  const tags = callTableTypeTags(type);
  return tags.length > 0 && tags.every((tag) => CALL_TABLE_MAIN_CHARACTER_TYPES.has(tag));
};

const onlyOtherBrand = (brandIds: string[] | undefined): boolean => {
  const ids = brandIds ?? [];
  return ids.length > 0 && ids.every((id) => id === 'B08');
};

export interface CallTableCharacterSortMeta {
  brandRank: number;
  no: number | null;
}

/**
 * 並び用のブランド順位と No。
 * その他ブランドのみ・No 未設定のときは、ブランドと No が揃った関連キャラを参照する。
 */
export function callTableCharacterSortMeta(
  c: CallTableCharacter,
  byId: ReadonlyMap<string, CallTableCharacter>,
): CallTableCharacterSortMeta {
  const directRank = (): number => {
    const ids = c.brandIds ?? [];
    if (!ids.length) return Number.POSITIVE_INFINITY;
    return Math.min(...ids.map((id) => brandRankOf(id)));
  };
  const directNo = c.no ?? null;
  const needsRelated = onlyOtherBrand(c.brandIds) || directNo === null;
  if (!needsRelated || !c.relatedIds?.length) {
    return { brandRank: directRank(), no: directNo };
  }
  for (const rid of c.relatedIds) {
    const rel = byId.get(rid);
    if (!rel) continue;
    const relNo = rel.no ?? null;
    const relBrands = rel.brandIds ?? [];
    if (relNo === null || !relBrands.length || relBrands.every((id) => id === 'B08')) continue;
    return { brandRank: Math.min(...relBrands.map((id) => brandRankOf(id))), no: relNo };
  }
  return { brandRank: directRank(), no: directNo };
}

export function compareCallTableCharacters(
  a: CallTableCharacter,
  b: CallTableCharacter,
  byId: ReadonlyMap<string, CallTableCharacter>,
): number {
  const pa = isCallTableProducer(a);
  const pb = isCallTableProducer(b);
  if (pa !== pb) return pa ? -1 : 1;

  const ma = callTableCharacterSortMeta(a, byId);
  const mb = callTableCharacterSortMeta(b, byId);
  if (ma.brandRank !== mb.brandRank) return ma.brandRank - mb.brandRank;

  const na = ma.no ?? Number.POSITIVE_INFINITY;
  const nb = mb.no ?? Number.POSITIVE_INFINITY;
  if (na !== nb) return na - nb;

  return a.name.localeCompare(b.name, 'ja');
}

/** 呼称行の No 比較用。ブランド順を織り込んだ序数（小さいほど先） */
export function callTableCharacterSortOrdinal(
  c: CallTableCharacter | undefined,
  byId: ReadonlyMap<string, CallTableCharacter>,
  fallback = Number.POSITIVE_INFINITY,
): number {
  if (!c) return fallback;
  if (isCallTableProducer(c)) return -1;
  const { brandRank, no } = callTableCharacterSortMeta(c, byId);
  if (!Number.isFinite(brandRank)) return fallback;
  const slot = no ?? 999_999;
  return brandRank * 1_000_000 + slot;
}