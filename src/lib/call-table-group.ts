import { normalizeText } from './kana.ts';
import type { CallEntry } from './types.ts';

/** 同じ (呼ぶ側 → 呼ばれる側 / グループ) の組を表すキー。一人称レコードは呼ぶ側ごとに1組 */
export function callPairKey(e: CallEntry): string {
  const target = e.targetGroup ? `group:${e.targetGroup}` : e.isSelf ? 'self' : e.targetId || e.target;
  return `${e.callerId || e.caller}|${target}`;
}

/** 優先度 (priority) の小さい順 = 高い順。未設定は末尾、同じなら元の並び */
export function compareByPriority(a: { entry: CallEntry; index: number }, b: { entry: CallEntry; index: number }): number {
  return (a.entry.priority ?? Number.POSITIVE_INFINITY) - (b.entry.priority ?? Number.POSITIVE_INFINITY) || a.index - b.index;
}

/** 同じ組の呼称をまとめ、各組の呼称を優先度順に並べる。組の順序は最初の出現順 */
export function groupCallEntries(entries: CallEntry[]): { entry: CallEntry; index: number }[][] {
  const pairs = new Map<string, { entry: CallEntry; index: number }[]>();
  entries.forEach((entry, index) => {
    const key = callPairKey(entry);
    const list = pairs.get(key) ?? [];
    list.push({ entry, index });
    pairs.set(key, list);
  });
  return [...pairs.values()].map((members) => members.sort(compareByPriority));
}

/**
 * 呼び方の組が無く、逆方向の呼称だけがあるときは、呼び方の空いた組を足す。
 * グループ宛てと一人称は対象外。既に両方向ある組は足さない。
 */
export function withReverseOnlyPairs(
  groups: { entry: CallEntry; index: number }[][],
): { entry: CallEntry; index: number }[][] {
  const keys = new Set(groups.map((members) => callPairKey(members[0].entry)));
  const extra: { entry: CallEntry; index: number }[][] = [];
  for (const members of groups) {
    const entry = members[0].entry;
    if (entry.targetGroup || entry.isSelf || !entry.target || entry.caller === entry.target) continue;
    const reverse: CallEntry = {
      caller: entry.target,
      callerId: entry.targetId,
      target: entry.caller,
      targetId: entry.callerId,
      callName: '',
    };
    const key = callPairKey(reverse);
    if (keys.has(key)) continue;
    keys.add(key);
    extra.push([{ entry: reverse, index: members[0].index }]);
  }
  return extra.length ? [...groups, ...extra] : groups;
}

export interface CallNameMatchInput {
  callPatterns: string[];
  honorificPatterns: string[];
  haystack: string;
}

/**
 * 呼称単位の条件に合う呼称を返す。条件が無い、または全呼称が合う (=強調の必要が無い) ときは null。
 * - 呼称パターン・敬称パターンは、同じ呼称が両方を満たすものだけ
 * - キーワードは、呼ぶ側・呼ばれる側の名前にある語は無視し、残りの語がその呼称・備考に含まれるもの
 * - 上の2つを同時に満たす呼称が無ければ、パターンに合う呼称を返す
 */
export function matchCallNames<T extends CallNameMatchInput>(
  names: T[],
  cond: { callPattern?: string; honorificPattern?: string; query?: string; cardText: string },
): Set<T> | null {
  const cardHay = normalizeText(cond.cardText);
  const words = normalizeText(cond.query ?? '').split(/\s+/).filter(Boolean);
  const nameWords = words.filter((w) => !cardHay.includes(w));
  if (!cond.callPattern && !cond.honorificPattern && nameWords.length === 0) return null;
  const byPattern = names.filter(
    (n) =>
      (!cond.callPattern || n.callPatterns.includes(cond.callPattern)) &&
      (!cond.honorificPattern || n.honorificPatterns.includes(cond.honorificPattern)),
  );
  const byWord = byPattern.filter((n) => {
    if (nameWords.length === 0) return true;
    const hay = normalizeText(n.haystack);
    return nameWords.some((w) => hay.includes(w));
  });
  const matched = byWord.length > 0 ? byWord : byPattern;
  return matched.length < names.length ? new Set(matched) : null;
}

/** カード単位の絞り込み: 呼称パターン・敬称パターンの両方を同じ呼称で満たす呼称が1つでもあるか */
export function hasNameWithPatterns(names: CallNameMatchInput[], callPattern: string, honorificPattern: string): boolean {
  return names.some(
    (n) =>
      (!callPattern || n.callPatterns.includes(callPattern)) && (!honorificPattern || n.honorificPatterns.includes(honorificPattern)),
  );
}
