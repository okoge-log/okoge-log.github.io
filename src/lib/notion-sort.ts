/**
 * Notion 風の並べ替え UI / シリアライズ用の共通定義。
 * 方向ラベルはプロパティ型ごとに変える (Notion の日本語 UI に合わせる)。
 */

export type SortDir = 'asc' | 'desc';
export type SortValueType = 'date' | 'number' | 'text' | 'select';

export interface SortKeyDef {
  /** URL・内部キー (例: media, date) */
  id: string;
  /** ポップアップに出す表示名 */
  label: string;
  type: SortValueType;
}

export interface SortRule {
  key: string;
  dir: SortDir;
}

/** 型ごとの昇順/降順ラベル (Notion 寄せ) */
export const DIRECTION_LABELS: Record<SortValueType, { asc: string; desc: string }> = {
  date: { asc: '古い→新しい', desc: '新しい→古い' },
  number: { asc: '低い→高い', desc: '高い→低い' },
  text: { asc: 'A→Z', desc: 'Z→A' },
  select: { asc: '昇順で並べ替え', desc: '降順で並べ替え' },
};

export function directionLabel(type: SortValueType, dir: SortDir): string {
  return DIRECTION_LABELS[type][dir];
}

/** `media.asc,date.asc` 形式。空・不正は null */
export function parseSortRules(raw: string, keys: readonly SortKeyDef[]): SortRule[] | null {
  const allowed = new Set(keys.map((k) => k.id));
  const text = raw.trim();
  if (!text) return null;
  const rules: SortRule[] = [];
  const seen = new Set<string>();
  for (const part of text.split(',')) {
    const [key, dir] = part.trim().split('.');
    if (!key || (dir !== 'asc' && dir !== 'desc') || !allowed.has(key) || seen.has(key)) return null;
    seen.add(key);
    rules.push({ key, dir });
  }
  return rules.length ? rules : null;
}

export function serializeSortRules(rules: readonly SortRule[]): string {
  return rules.map((r) => `${r.key}.${r.dir}`).join(',');
}

export function rulesEqual(a: readonly SortRule[], b: readonly SortRule[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((r, i) => r.key === b[i].key && r.dir === b[i].dir);
}

/** 並べ替えなし (URL の sort=none) */
export const SORT_NONE = 'none';

/** URL の sort 値を解釈。空・不正なら defaultRules。`none` はルールなし */
export function rulesFromSortParam(raw: string | null | undefined, keys: readonly SortKeyDef[], defaultRules: readonly SortRule[]): SortRule[] {
  if (!raw) return defaultRules.map((r) => ({ ...r }));
  if (raw === SORT_NONE) return [];
  const parsed = parseSortRules(raw, keys);
  return parsed ?? defaultRules.map((r) => ({ ...r }));
}

/** 既定と同じなら空文字 (URL に出さない)。ルールなしは `none` */
export function encodeSortParam(rules: readonly SortRule[], defaultRules: readonly SortRule[]): string {
  if (rules.length === 0) return SORT_NONE;
  return rulesEqual(rules, defaultRules) ? '' : serializeSortRules(rules);
}

/** URL/内部の sort トークン → 比較用ルール。不正は null */
export function parseSortToken(raw: string, keys: readonly SortKeyDef[]): SortRule[] | null {
  if (raw === SORT_NONE) return [];
  return parseSortRules(raw, keys);
}

/** 空は昇順・降順どちらでも末尾。両方空なら 0 */
export function compareNullable<T>(
  a: T | null | undefined,
  b: T | null | undefined,
  dir: SortDir,
  isEmpty: (v: T | null | undefined) => boolean,
  cmp: (x: T, y: T) => number,
): number {
  const ea = isEmpty(a);
  const eb = isEmpty(b);
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  const c = cmp(a as T, b as T);
  if (c === 0) return 0;
  return dir === 'asc' ? c : -c;
}

export const isBlank = (v: string | number | null | undefined): boolean =>
  v === '' || v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v));
