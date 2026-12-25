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
  /** 空文字は、呼び方が無く呼ばれ方だけがある組 */
  callName?: string;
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

export type CallFocusSide = 'caller' | 'target' | 'both';

export interface CallFocus {
  name: string;
  id?: string;
  side: CallFocusSide;
}

const focusMatches = (card: RoleCard, focus: CallFocus): boolean => {
  if (focus.side === 'caller') return isCallerChar(card, focus.name, focus.id);
  if (focus.side === 'target') return isTargetChar(card, focus.name, focus.id);
  return matchCharRole(card, 'all', focus.name, focus.id);
};

/**
 * キャラを指定したときの表示順。
 * 0: そのキャラの呼び方がある個別行
 * 1: そのキャラの呼ばれ方がある個別行
 * グループ呼称はキャラのまとまりに入れず、グループ名ごとに後ろへ置く。
 */
export function callFocusRank(card: RoleCard, focus: CallFocus): 0 | 1 {
  if (focus.side === 'target') return 1;
  const callerSide = focus.side === 'caller' || isCallerChar(card, focus.name, focus.id);
  if (callerSide && card.callName !== '') return 0;
  return 1;
}

/** 行を入れるキャラ。グループ呼称はキャラに入れない。複数指定に当たる行は、先に並ぶキャラへ1回だけ入れる */
export function focusGroupName(card: RoleCard, focuses: readonly CallFocus[]): string | undefined {
  if (card.targetGroup) return undefined;
  return focuses.find((focus) => focusMatches(card, focus))?.name;
}

/** 指定キャラごとに、呼び方 → 呼ばれ方の順で並べる。グループ呼称はそのあと、グループ名ごと。どのまとまりにも入らない行は末尾 */
export function orderByCallFocus<T>(
  items: T[],
  cardOf: (item: T) => RoleCard,
  focuses: readonly CallFocus[],
  compare: (a: T, b: T) => number,
): T[] {
  if (focuses.length === 0) return items;
  const remaining = [...items];
  const out: T[] = [];
  for (const focus of focuses) {
    const bucket: T[] = [];
    for (let i = 0; i < remaining.length; ) {
      const card = cardOf(remaining[i]);
      if (!card.targetGroup && focusMatches(card, focus)) bucket.push(...remaining.splice(i, 1));
      else i += 1;
    }
    bucket.sort((a, b) => callFocusRank(cardOf(a), focus) - callFocusRank(cardOf(b), focus) || compare(a, b));
    out.push(...bucket);
  }
  const groups: T[] = [];
  for (let i = 0; i < remaining.length; ) {
    if (cardOf(remaining[i]).targetGroup) groups.push(...remaining.splice(i, 1));
    else i += 1;
  }
  const groupName = (item: T): string => cardOf(item).targetGroup ?? '';
  groups.sort((a, b) => groupName(a).localeCompare(groupName(b), 'ja') || compare(a, b));
  return [...out, ...groups, ...remaining.sort(compare)];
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
