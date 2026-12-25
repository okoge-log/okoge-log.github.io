import { ALL_BRANDS, matchBrand } from './call-table-filter.ts';
import { isCallerChar, isTargetChar, type CharRole, type RoleCard } from './call-table-role.ts';

/**
 * 呼称表の「クイック検索」(キャラ・役割・ブランド・ユニット) と、詳細検索 (呼ぶ側/呼ばれる側それぞれ) の同期。
 *
 * 単一の情報源のルール:
 * - クイックに条件があるあいだ (isQuickActive) は、クイックが正。詳細の 呼ぶ側/呼ばれる側 のブランド・ユニット・キャラは
 *   quickToDetail で導出した表示用の写しで、URL にも書かない。
 * - 詳細側のそれらを編集したら、クイックの条件は解除する (写しだった値は、そのまま詳細の条件として残る)。
 */

export interface QuickCondition {
  char: string;
  role: CharRole;
  brand: string;
  units: string[];
}

export const QUICK_PARAMS = ['char', 'charRole', 'charBrand', 'charUnits'] as const;
export const DETAIL_SELECT_PARAMS = ['callerBrand', 'targetBrand'] as const;
export const DETAIL_FACET_PARAMS = ['caller', 'callerUnits', 'target', 'targetUnits'] as const;
export const DETAIL_PARAMS: readonly string[] = [...DETAIL_SELECT_PARAMS, ...DETAIL_FACET_PARAMS];

/**
 * キャラ・ブランド・ユニットのどれかが指定されていればクイックは有効 (役割だけでは「条件あり」にはしない)。
 * 役割の切り替えは、条件の有無にかかわらず反対側を「すべて」にする (quickToDetail)。
 * ブランドが既定 (SideM) のままなら、その既定は選んだ側だけに掛け、反対側には掛けない。
 */
export const isQuickActive = (q: QuickCondition, defaultBrand = ALL_BRANDS): boolean =>
  q.char !== '' || (q.brand !== ALL_BRANDS && q.brand !== defaultBrand) || q.units.length > 0;

export interface QuickCard {
  entry: RoleCard;
  callerBrandIds: string[];
  targetBrandIds: string[];
  callerUnitIds: string[];
  targetUnitIds: string[];
}

/** その側が、ブランドとキャラの条件を満たすか */
function sideOk(brandIds: string[], matchesChar: boolean, q: Pick<QuickCondition, 'char' | 'brand'>): boolean {
  if (!matchBrand(brandIds, q.brand)) return false;
  return !q.char || matchesChar;
}

/** 役割の側が、ブランドとキャラの条件を満たすか。「全て」は呼ぶ側か呼ばれる側のどちらか */
function sideMatches(c: QuickCard, q: Pick<QuickCondition, 'char' | 'role' | 'brand'>, charId?: string): boolean {
  if (q.role === 'all') {
    return (
      sideOk(c.callerBrandIds, isCallerChar(c.entry, q.char, charId), q) ||
      sideOk(c.targetBrandIds, isTargetChar(c.entry, q.char, charId), q)
    );
  }
  const caller = q.role === 'caller';
  return sideOk(
    caller ? c.callerBrandIds : c.targetBrandIds,
    caller ? isCallerChar(c.entry, q.char, charId) : isTargetChar(c.entry, q.char, charId),
    q,
  );
}

/** 条件の側のユニット (ユニットのチップの件数に使う)。ブランド・キャラの条件を満たさないカードは空 */
export function quickUnitIds(c: QuickCard, q: Pick<QuickCondition, 'char' | 'role' | 'brand'>, charId?: string): string[] {
  if (q.role === 'all') {
    const ids: string[] = [];
    if (sideOk(c.callerBrandIds, isCallerChar(c.entry, q.char, charId), q)) ids.push(...c.callerUnitIds);
    if (sideOk(c.targetBrandIds, isTargetChar(c.entry, q.char, charId), q)) ids.push(...c.targetUnitIds);
    return [...new Set(ids)];
  }
  if (!sideMatches(c, q, charId)) return [];
  return q.role === 'caller' ? c.callerUnitIds : c.targetUnitIds;
}

/** クイックの条件 (キャラ・ブランド・ユニットのどれか) を、役割の側が満たす。詳細検索へ写したときの絞り込みと同じ結果になる */
export function matchQuick(c: QuickCard, q: QuickCondition, charId?: string): boolean {
  if (!sideMatches(c, q, charId)) return false;
  if (q.units.length === 0) return true;
  return quickUnitIds(c, q, charId).some((u) => q.units.includes(u));
}

export interface DetailPatch {
  selects: Record<(typeof DETAIL_SELECT_PARAMS)[number], string>;
  facets: Record<(typeof DETAIL_FACET_PARAMS)[number], string[]>;
}

/** クイックの条件を、役割の側の欄へそのまま写した値。もう一方の側は絞り込みなし。「全て」は両側とも絞らない */
export function quickToDetail(q: QuickCondition): DetailPatch {
  const empty = { brand: ALL_BRANDS, char: '', units: [] as string[] };
  const mine = { brand: q.brand, char: q.char, units: [...q.units] };
  const c = q.role === 'caller' ? mine : empty;
  const t = q.role === 'target' ? mine : empty;
  return {
    selects: { callerBrand: c.brand, targetBrand: t.brand },
    facets: { caller: c.char ? [c.char] : [], callerUnits: c.units, target: t.char ? [t.char] : [], targetUnits: t.units },
  };
}

/** 詳細検索の既定値。呼ぶ側のブランドは既定ブランド、呼ばれる側はすべて。キャラ・ユニットは指定なし */
export function detailDefaults(defaultBrand: string): DetailPatch {
  return {
    selects: { callerBrand: defaultBrand, targetBrand: ALL_BRANDS },
    facets: { caller: [], callerUnits: [], target: [], targetUnits: [] },
  };
}

/** クイックの条件を解除する値 (役割は操作の好みなので触らない) */
export const clearedQuick = (): { selects: { char: string; charBrand: string }; facets: { charUnits: string[] } } => ({
  selects: { char: '', charBrand: ALL_BRANDS },
  facets: { charUnits: [] },
});

/** 絞り込み欄の並び (ブランド → キャラクター → ユニット)。入力欄・URL クエリ・適用中条件の表示で共通 */
export const CALL_TABLE_PARAM_ORDER = [
  'charBrand', 'char', 'charRole', 'charUnits',
  'callerBrand', 'caller', 'callerUnits', 'callerQ',
  'targetBrand', 'target', 'targetUnits', 'targetQ',
  'callPattern', 'honorificPattern',
] as const;
