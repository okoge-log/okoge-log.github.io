import { visibleByBrand } from './call-table-filter.ts';

/** 呼称表の「クイック検索」: 選んだキャラを呼ぶ側 / 呼ばれる側 のどちらで探すか */
export type CharRole = 'caller' | 'target';

export const DEFAULT_CHAR_ROLE: CharRole = 'caller';
export const CHAR_ROLES: CharRole[] = ['caller', 'target'];
export const CHAR_ROLE_LABELS: Record<CharRole, string> = {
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
  const names = role === 'caller' ? o.callers : o.targets;
  return visibleByBrand(names, o.brandsOf, o.brand) ?? new Set(names);
}
