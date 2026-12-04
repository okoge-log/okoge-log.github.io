import { visibleByBrand } from './call-table-filter.ts';

/** 呼称表の「キャラ指定」: 選んだキャラを呼ぶ側 / 呼ばれる側 / どちらか で探す */
export type CharRole = 'either' | 'caller' | 'target';

export const DEFAULT_CHAR_ROLE: CharRole = 'either';
export const CHAR_ROLES: CharRole[] = ['either', 'caller', 'target'];
export const CHAR_ROLE_LABELS: Record<CharRole, string> = {
  either: 'どちらでも',
  caller: '呼ぶ側として',
  target: '呼ばれる側として',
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
  if (role === 'caller') return isCallerChar(c, name, id);
  if (role === 'target') return isTargetChar(c, name, id);
  return isCallerChar(c, name, id) || isTargetChar(c, name, id);
}

/**
 * キャラ指定の選択肢。役割に応じて「その側に現れるキャラ」だけを、その側のブランド絞り込みで更に絞る。
 * 'どちらでも' は、どちらかの側で選べるキャラの和集合。
 */
export function charChoices(
  role: CharRole,
  o: {
    callers: string[];
    targets: string[];
    brandsOf: (name: string) => string[];
    callerBrand: string;
    targetBrand: string;
  },
): Set<string> {
  const callerSet = visibleByBrand(o.callers, o.brandsOf, o.callerBrand) ?? new Set(o.callers);
  const targetSet = visibleByBrand(o.targets, o.brandsOf, o.targetBrand) ?? new Set(o.targets);
  if (role === 'caller') return callerSet;
  if (role === 'target') return targetSet;
  return new Set([...callerSet, ...targetSet]);
}
