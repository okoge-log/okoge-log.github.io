import { visibleByBrand } from './call-table-filter.ts';

/** 呼称表の「クイック検索」: 選んだキャラを両方 / 呼ぶ側 / 呼ばれる側 のどれで探すか */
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

/**
 * 絞り込みタイプ「全て」の並び。
 * キャラクターごとに、そのキャラが呼ぶ側の行を先、呼ばれる側の行を後に置く。
 * キャラ未指定のときは登場するキャラを順にたどり、同じ行が呼ぶ側と呼ばれる側の両方に現れる。
 */
export function orderAllMode<T>(
  items: T[],
  cardOf: (item: T) => RoleCard,
  focus: string,
  focusId: string | undefined,
  namesInOrder: readonly string[],
  compare: (a: T, b: T) => number,
): T[] {
  const sorted = (rows: T[]): T[] => [...rows].sort(compare);
  if (focus) {
    const out = sorted(items.filter((item) => isCallerChar(cardOf(item), focus, focusId)));
    const inn = sorted(items.filter((item) => !isCallerChar(cardOf(item), focus, focusId) && isTargetChar(cardOf(item), focus, focusId)));
    return [...out, ...inn];
  }
  const buckets = new Map<string, { out: T[]; inn: T[] }>();
  const bucket = (name: string): { out: T[]; inn: T[] } => {
    let found = buckets.get(name);
    if (!found) {
      found = { out: [], inn: [] };
      buckets.set(name, found);
    }
    return found;
  };
  for (const item of items) {
    const card = cardOf(item);
    if (card.caller) bucket(card.caller).out.push(item);
    const targets = card.targetGroup ? (card.targetMembers ?? []) : card.target && card.target !== card.caller ? [card.target] : [];
    for (const name of targets) bucket(name).inn.push(item);
  }
  const known = new Set(namesInOrder);
  const names = [...namesInOrder.filter((n) => buckets.has(n)), ...[...buckets.keys()].filter((n) => !known.has(n))];
  const result: T[] = [];
  for (const name of names) {
    const b = buckets.get(name);
    if (!b) continue;
    result.push(...sorted(b.out), ...sorted(b.inn));
  }
  return result;
}

export function matchCharRole(c: RoleCard, role: CharRole, name: string, id?: string): boolean {
  if (role === 'all') return isCallerChar(c, name, id) || isTargetChar(c, name, id);
  return role === 'caller' ? isCallerChar(c, name, id) : isTargetChar(c, name, id);
}

/** クイック検索のキャラの選択肢。役割の側に現れるキャラだけを、選択中のブランドで更に絞る */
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
