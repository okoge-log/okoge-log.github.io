import { visibleByBrand } from './call-table-filter.ts';

/** 呼称表の「クイック検索」: 表示する呼称の種類。全て / 呼ぶ側 / 呼ばれる側 */
export type CharRole = 'all' | 'caller' | 'target';

export const DEFAULT_CHAR_ROLE: CharRole = 'all';
export const CHAR_ROLES: CharRole[] = ['all', 'caller', 'target'];
export const CHAR_ROLE_LABELS: Record<CharRole, string> = {
  all: '全て',
  caller: '呼ぶ側',
  target: '呼ばれる側',
};

export const isCharRole = (v: string): v is CharRole => (CHAR_ROLES as string[]).includes(v);

export interface RoleCard {
  caller: string;
  callerId?: string;
  target: string;
  targetId?: string;
  targetGroup?: string;
  targetMembers?: string[];
  targetIds?: string[];
}

const same = (a: string | undefined, b: string | undefined): boolean => Boolean(a) && a === b;

/** 呼ぶ側がそのキャラ */
export const isCallerChar = (c: RoleCard, name: string, id?: string): boolean => c.caller === name || (Boolean(id) && same(c.callerId, id));

/**
 * 呼ばれる側がそのキャラ。個別の呼称に加えて、そのキャラをメンバーに含むグループ宛ての呼称も含む。
 * 一人称 (呼ぶ側と呼ばれる側が同じキャラ) は、そのキャラが呼ばれる側の個別行として扱う。
 */
export function isTargetChar(c: RoleCard, name: string, id?: string): boolean {
  if (c.target === name || (Boolean(id) && same(c.targetId, id))) return true;
  if (!c.targetGroup) return false;
  return (c.targetMembers?.includes(name) ?? false) || (Boolean(id) && (c.targetIds?.includes(id as string) ?? false));
}

export function matchCharRole(c: RoleCard, role: CharRole, name: string, id?: string): boolean {
  if (role === 'all') return isCallerChar(c, name, id) || isTargetChar(c, name, id);
  return role === 'caller' ? isCallerChar(c, name, id) : isTargetChar(c, name, id);
}

/**
 * 「全て」でキャラを指定したときの並び。呼ぶ側の組が先、呼ばれる側だけの組が後。
 * 一人称は呼ぶ側に含める。
 */
export function allRoleOrder(c: RoleCard, name: string, id?: string): 0 | 1 {
  return isCallerChar(c, name, id) ? 0 : 1;
}

/**
 * 絞り込みタイプ「全て」の並び。
 * キャラクターを指定したときは、そのキャラが呼ぶ側の行を先、呼ばれる側の行を後に置く。
 * キャラ未指定のときは、呼ぶ側の並び (ブランド順) のまま各行を1回だけ出す。
 */
export function orderAllMode<T>(
  items: T[],
  cardOf: (item: T) => RoleCard,
  focus: string,
  focusId: string | undefined,
  _namesInOrder: readonly string[],
  compare: (a: T, b: T) => number,
): T[] {
  const sorted = (rows: T[]): T[] => [...rows].sort(compare);
  if (!focus) return sorted(items);
  const out = sorted(items.filter((item) => isCallerChar(cardOf(item), focus, focusId)));
  const inn = sorted(items.filter((item) => !isCallerChar(cardOf(item), focus, focusId) && isTargetChar(cardOf(item), focus, focusId)));
  return [...out, ...inn];
}

/** クイック検索のキャラの選択肢。選んだ種類の側に現れるキャラだけを、選択中のブランドで更に絞る */
export function charChoices(
  role: CharRole,
  o: {
    callers: string[];
    targets: string[];
    brandsOf: (name: string) => string[];
    brand: string;
  },
): Set<string> {
  const names = role === 'caller' ? o.callers : role === 'target' ? o.targets : [...new Set([...o.callers, ...o.targets])];
  return visibleByBrand(names, o.brandsOf, o.brand) ?? new Set(names);
}
