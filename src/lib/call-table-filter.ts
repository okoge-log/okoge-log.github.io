/** 呼称表の「呼ぶ側 / 呼ばれる側」ごとのブランド・ユニット絞り込みと、旧URLクエリの移行 */

export const ALL_BRANDS = 'all';

export interface SideChar {
  brandIds?: string[];
  unitIds?: string[];
}

const union = (lists: (string[] | undefined)[]): string[] => [...new Set(lists.flatMap((l) => l ?? []))];

/**
 * 呼ばれる側として判定するキャラ。
 * 一人称 (自分自身) は呼ぶ側と同じキャラ、グループ宛てはグループのメンバー、それ以外は呼ばれるキャラ本人。
 */
export function targetSideChars<C extends SideChar>(o: {
  isSelf: boolean;
  isGroup: boolean;
  callerChar?: C;
  targetChar?: C;
  memberChars: C[];
}): C[] {
  if (o.isSelf) return o.callerChar ? [o.callerChar] : [];
  if (o.isGroup) return o.memberChars;
  return o.targetChar ? [o.targetChar] : [];
}

export const brandIdsOf = (chars: SideChar[]): string[] => union(chars.map((c) => c.brandIds));
export const unitIdsOf = (chars: SideChar[]): string[] => union(chars.map((c) => c.unitIds));

/** ブランド絞り込み。'all' は絞り込みなし、それ以外はそのブランドに属するキャラが1人でもいれば該当 */
export const matchBrand = (brandIds: string[], value: string): boolean => value === ALL_BRANDS || brandIds.includes(value);

/**
 * 呼ぶ側の条件。呼ばれる側を指定していないときは、呼ばれる側だけ条件に合う行も残す。
 * 呼ばれる側を指定しているときは、呼ぶ側だけを見る。
 */
export const matchCallerFilter = (callerIds: string[], targetIds: string[], value: string, targetSpecified: boolean): boolean =>
  matchBrand(callerIds, value) || (!targetSpecified && matchBrand(targetIds, value));

const QUERY_UNIT_ROLES = ['caller', 'target'] as const;

/**
 * 旧URLクエリ (brand / unitRole+units) を新しいクエリ名に移す。変更が無ければ null。
 * - brand → callerBrand と targetBrand の両方 (新しい名前が既にあればそちらを優先)
 * - unitRole=caller|target と units → callerUnits / targetUnits
 * - unitRole の無い units は「どちらか」の意味のまま残す (画面側の hidden 条件として扱う)
 */
export function migrateCallTableQuery(search: string): string | null {
  const q = new URLSearchParams(search);
  let changed = false;

  if (q.has('brand')) {
    const brand = q.get('brand') ?? '';
    q.delete('brand');
    if (!q.has('callerBrand')) q.set('callerBrand', brand);
    if (!q.has('targetBrand')) q.set('targetBrand', brand);
    changed = true;
  }

  if (q.has('unitRole')) {
    const role = q.get('unitRole') ?? '';
    q.delete('unitRole');
    const units = q.get('units') ?? '';
    if (units && (QUERY_UNIT_ROLES as readonly string[]).includes(role)) {
      q.delete('units');
      const key = role === 'caller' ? 'callerUnits' : 'targetUnits';
      if (!q.has(key)) q.set(key, units);
    }
    changed = true;
  }

  return changed ? q.toString() : null;
}

export interface UnitGroup {
  /** ブランド見出し。ブランド情報が無いときは付けない */
  heading?: string;
  brandId?: string;
  values: string[];
}

export const UNASSIGNED_BRAND_HEADING = 'ブランド未設定';

/**
 * ユニットの選択肢を、その側で選択中のブランドごとにまとめる。
 * - 「すべて」: 全ブランド分をブランド順のセクションで (複数ブランドに属するユニットは各セクションに出す)。どのブランドにも属さないユニットは最後に
 * - 特定ブランド: そのブランドのユニットだけ
 * - ブランドの情報がどこにも無いときは、見出し無しの1グループ
 */
export function groupUnitsByBrand(
  brands: { id: string; name: string }[],
  units: { id: string; brandIds: string[] }[],
  brandValue: string,
): UnitGroup[] {
  const known = new Set(brands.map((b) => b.id));
  const hasBrandInfo = brands.length > 0 && units.some((u) => u.brandIds.some((b) => known.has(b)));
  if (!hasBrandInfo) return units.length ? [{ values: units.map((u) => u.id) }] : [];
  if (brandValue !== ALL_BRANDS) {
    const brand = brands.find((b) => b.id === brandValue);
    const values = units.filter((u) => u.brandIds.includes(brandValue)).map((u) => u.id);
    return values.length ? [{ heading: brand?.name ?? brandValue, brandId: brandValue, values }] : [];
  }
  const groups: UnitGroup[] = brands
    .map((b) => ({ heading: b.name, brandId: b.id, values: units.filter((u) => u.brandIds.includes(b.id)).map((u) => u.id) }))
    .filter((g) => g.values.length > 0);
  const rest = units.filter((u) => !u.brandIds.some((b) => known.has(b))).map((u) => u.id);
  if (rest.length) groups.push({ heading: UNASSIGNED_BRAND_HEADING, values: rest });
  return groups;
}

/** 選択中の値のうち、いま表示しているグループに無いもの (ブランド変更で選べなくなったもの) を除く */
export function pruneToGroups(selected: Iterable<string>, groups: UnitGroup[]): string[] {
  const allowed = new Set(groups.flatMap((g) => g.values));
  return [...selected].filter((v) => allowed.has(v));
}

/** ユニット自身にブランドが無いときは、所属キャラのブランドから補う */
export function effectiveUnitBrandIds(unit: { id: string; brandIds: string[] }, chars: SideChar[]): string[] {
  if (unit.brandIds.length > 0) return unit.brandIds;
  return brandIdsOf(chars.filter((c) => c.unitIds?.includes(unit.id)));
}

/** 選択中ブランドで選べる値だけ。'all' は絞り込みなし (null) */
export function visibleByBrand<T extends string>(all: T[], brandsOf: (v: T) => string[], brandValue: string): Set<T> | null {
  if (brandValue === ALL_BRANDS) return null;
  return new Set(all.filter((v) => matchBrand(brandsOf(v), brandValue)));
}

/** 呼ぶ側/呼ばれる側のキーワード検索の対象文字列 (キャラ名・読み・ユニット名・ブランド名と、グループ名など) */
export function sideSearchText(o: {
  chars: { name?: string; reading?: string }[];
  unitNames: string[];
  brandNames: string[];
  extra?: (string | undefined)[];
}): string {
  return [...o.chars.flatMap((c) => [c.name, c.reading]), ...o.unitNames, ...o.brandNames, ...(o.extra ?? [])].filter(Boolean).join(' ');
}
