import type { CallEntry } from './types.ts';

/**
 * 呼称表の既定の並び順。呼ぶ側のブランドを先に見て、その中は元の Notion ビュー「メイン閲覧用」と同じ。
 *
 *   1. 呼ぶ側のブランド順
 *   2. メイン：グループ単位 (チェックなし → あり)
 *   3. メインキャラクターNo (昇順)
 *   4. 対象：グループ単位 (チェックなし → あり)
 *   5. 対象キャラクターNo (昇順)
 *   6. 関連キャラクターNo (昇順)
 *   7. サブキャラクターNo (昇順)
 *
 * クイック検索、または呼ばれる側のブランドが未指定のときは、4 の前に
 * 呼ぶ側と同じブランドの呼ばれる側 (プロデューサーを含む) を先に置く。
 * 数値は空欄を末尾に回す。グループ(複数キャラ)の No は先頭メンバーの No で比較する。
 * 7 は先頭の値だけで比べる。6 は複数値になり得るので先頭から順に比べる (先頭部分が同じなら短い方が先)。
 * ブランド順が無いキーは 0 として、従来の No 順のまま比べる。
 */
export interface CallSortKey {
  callerBrandRank: number;
  callerIsGroup: boolean;
  callerNo: number | null;
  targetBrandRank: number;
  targetIsGroup: boolean;
  targetNo: number | null;
  relatedNos: number[];
  subNos: number[];
}

export type CharNoResolver = (id?: string, name?: string) => { no: number | null; brandRank?: number | null } | undefined;

const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const finiteList = (v: unknown): number[] => (Array.isArray(v) ? v.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : []);

export function callSortKey(entry: CallEntry, resolve: CharNoResolver): CallSortKey {
  const caller = resolve(entry.callerId, entry.caller);
  const callerBrandRank = finite(caller?.brandRank) ?? 0;
  const callerNo = finite(caller?.no);
  const targetIsGroup = Boolean(entry.targetGroup);
  let targetNo: number | null;
  let targetBrandRank: number;
  if (targetIsGroup) {
    const firstId = entry.targetIds?.[0];
    const firstName = entry.targetMembers?.[0];
    const target = firstId || firstName ? resolve(firstId, firstName) : undefined;
    targetNo = finite(target?.no);
    targetBrandRank = finite(target?.brandRank) ?? 0;
  } else {
    const target = resolve(entry.targetId, entry.target);
    targetNo = finite(target?.no);
    targetBrandRank = finite(target?.brandRank) ?? 0;
  }
  return {
    callerBrandRank,
    callerIsGroup: Boolean(entry.callerIsGroup),
    callerNo,
    targetBrandRank,
    targetIsGroup,
    targetNo,
    relatedNos: finiteList(entry.relatedNos),
    subNos: finiteList(entry.subNos),
  };
}

const cmpFlag = (a: boolean, b: boolean): number => Number(a) - Number(b);

const cmpNum = (a: number | null, b: number | null): number => {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
};

/** 複数値(ロールアップ)の比較。先頭から順に比べ、一方が他方の先頭部分なら短い方を先に置く。空リストは末尾 */
const cmpList = (a: number[], b: number[]): number => {
  if (a.length === 0 || b.length === 0) return cmpNum(a[0] ?? null, b[0] ?? null);
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
};

/** プロデューサー (ブランド順 -1) は、どの呼ぶ側のブランドにも先に並べる */
const targetPrefersCallerBrand = (key: CallSortKey): boolean =>
  key.targetBrandRank === -1 || key.targetBrandRank === key.callerBrandRank;

/**
 * 呼ぶ側のブランドを選んだときの優先度。
 * 0: そのブランドのアイドルが呼ぶ側
 * 1: そのブランドのアイドル以外が呼ぶ側
 * 2: 呼ぶ側はそのブランドではなく、呼ばれる側にそのブランドのアイドルがいる
 * 3: 呼ばれる側だけそのブランド
 * 4: どちらもそのブランドではない
 * ブランドが「すべて」のときは差を付けない。
 */
export function selectedCallerBrandRank(o: {
  brand: string;
  callerBrandIds: readonly string[];
  targetBrandIds: readonly string[];
  callerIdol: boolean;
  targetIdol: boolean;
}): number {
  if (!o.brand || o.brand === 'all') return 0;
  const callerOn = o.callerBrandIds.includes(o.brand);
  const targetOn = o.targetBrandIds.includes(o.brand);
  if (callerOn && o.callerIdol) return 0;
  if (callerOn) return 1;
  if (targetOn && o.targetIdol) return 2;
  if (targetOn) return 3;
  return 4;
}

export function compareCallSortKey(a: CallSortKey, b: CallSortKey, preferCallerBrandOnTarget = false): number {
  const caller =
    cmpNum(a.callerBrandRank, b.callerBrandRank) ||
    cmpFlag(a.callerIsGroup, b.callerIsGroup) ||
    cmpNum(a.callerNo, b.callerNo);
  if (caller) return caller;
  if (preferCallerBrandOnTarget) {
    const preferred = cmpFlag(!targetPrefersCallerBrand(a), !targetPrefersCallerBrand(b));
    if (preferred) return preferred;
  }
  return (
    cmpFlag(a.targetIsGroup, b.targetIsGroup) ||
    cmpNum(a.targetNo, b.targetNo) ||
    cmpList(a.relatedNos, b.relatedNos) ||
    cmpNum(a.subNos[0] ?? null, b.subNos[0] ?? null)
  );
}
