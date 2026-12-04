import type { CallEntry } from './types.ts';

/**
 * 呼称表の既定の並び順。元の Notion データベースのビュー「メイン閲覧用」の並べ替えと同じ。
 *
 *   1. メイン：グループ単位 (チェックなし → あり)
 *   2. メインキャラクターNo (昇順)
 *   3. 対象：グループ単位 (チェックなし → あり)
 *   4. 対象キャラクターNo (昇順)
 *   5. その他キャラカテゴリ (昇順。選択肢の並び順)
 *   6. 関連キャラクターNo (昇順)
 *   7. サブキャラクターNo (昇順)
 *
 * 数値は空欄を末尾に回す。グループ(複数キャラ)の No は先頭メンバーの No で比較する。
 * 5 と 7 は先頭の値だけで比べる。6 は複数値になり得るので先頭から順に比べる (先頭部分が同じなら短い方が先)。
 * 5〜7 の比べ方は、元データベースのビュー順 (3,773 件) と照合して決めた。
 */
export interface CallSortKey {
  callerIsGroup: boolean;
  callerNo: number | null;
  targetIsGroup: boolean;
  targetNo: number | null;
  otherCategoryNos: number[];
  relatedNos: number[];
  subNos: number[];
}

export type CharNoResolver = (id?: string, name?: string) => { no: number | null } | undefined;

const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const finiteList = (v: unknown): number[] => (Array.isArray(v) ? v.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : []);

export function callSortKey(entry: CallEntry, resolve: CharNoResolver): CallSortKey {
  const callerNo = finite(resolve(entry.callerId, entry.caller)?.no);
  const targetIsGroup = Boolean(entry.targetGroup);
  let targetNo: number | null;
  if (targetIsGroup) {
    const firstId = entry.targetIds?.[0];
    const firstName = entry.targetMembers?.[0];
    targetNo = firstId || firstName ? finite(resolve(firstId, firstName)?.no) : null;
  } else {
    targetNo = finite(resolve(entry.targetId, entry.target)?.no);
  }
  return {
    callerIsGroup: Boolean(entry.callerIsGroup),
    callerNo,
    targetIsGroup,
    targetNo,
    otherCategoryNos: finiteList(entry.otherCategoryNos),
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

export function compareCallSortKey(a: CallSortKey, b: CallSortKey): number {
  return (
    cmpFlag(a.callerIsGroup, b.callerIsGroup) ||
    cmpNum(a.callerNo, b.callerNo) ||
    cmpFlag(a.targetIsGroup, b.targetIsGroup) ||
    cmpNum(a.targetNo, b.targetNo) ||
    cmpNum(a.otherCategoryNos[0] ?? null, b.otherCategoryNos[0] ?? null) ||
    cmpList(a.relatedNos, b.relatedNos) ||
    cmpNum(a.subNos[0] ?? null, b.subNos[0] ?? null)
  );
}
