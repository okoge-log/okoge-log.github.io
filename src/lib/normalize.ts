import type { CallEntry, DatabaseItem } from './types';

export const str = (v: unknown): string => (v === undefined || v === null ? '' : String(v).trim());

export function toTags(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(str).filter(Boolean);
  // スプレッドシート由来の "a, b、c" 形式にも対応
  return str(v)
    .split(/[,、，\n]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/** GAS が配列・{items:[]}・{data:[]} のいずれで返しても配列として取り出す */
export function toArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    for (const key of ['items', 'data', 'rows', 'records']) {
      if (Array.isArray(obj[key])) return obj[key] as unknown[];
    }
  }
  throw new Error('APIレスポンスの形式が不正です (配列が見つかりません)');
}

export function normalizeDatabase(raw: unknown): DatabaseItem[] {
  return toArray(raw)
    .map((r) => r as Record<string, unknown>)
    .filter((r) => r && str(r.id) && str(r.title))
    .map((r) => {
      const related = str(r.relatedBlogSlug);
      return {
        id: str(r.id),
        title: str(r.title),
        category: str(r.category) || '未分類',
        tags: toTags(r.tags),
        publicImageUrl: str(r.publicImageUrl),
        summary: str(r.summary),
        updatedAt: str(r.updatedAt),
        ...(related ? { relatedBlogSlug: related } : {}),
      };
    });
}

export function normalizeCallTable(raw: unknown): CallEntry[] {
  return toArray(raw)
    .map((r) => r as Record<string, unknown>)
    .filter((r) => r && str(r.caller) && str(r.target) && str(r.callName))
    .map((r) => {
      const firstPerson = str(r.firstPerson);
      const note = str(r.note);
      return {
        caller: str(r.caller),
        target: str(r.target),
        callName: str(r.callName),
        ...(firstPerson ? { firstPerson } : {}),
        ...(note ? { note } : {}),
      };
    });
}

export function sortByUpdatedDesc(items: DatabaseItem[]): DatabaseItem[] {
  return [...items].sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
}
