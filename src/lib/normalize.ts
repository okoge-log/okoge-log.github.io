import type {
  CallEntry,
  CallTableBrand,
  CallTableBundle,
  CallTableCharacter,
  CallTableUnit,
  DatabaseItem,
} from './types';

const str = (v: unknown): string => (v === undefined || v === null ? '' : String(v).trim());

function toTags(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(str).filter(Boolean);
  // スプレッドシート由来の "a, b、c" 形式にも対応
  return str(v)
    .split(/[,、，\n]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/** GAS が配列・{items:[]}・{data:[]} のいずれで返しても配列として取り出す */
function toArray(raw: unknown): unknown[] {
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

function toNumOrNull(v: unknown): number | null {
  if (typeof v === 'number' && !Number.isNaN(v)) return v;
  const s = str(v);
  if (!s) return null;
  const n = Number(s);
  return Number.isNaN(n) ? null : n;
}

function toStrArray(v: unknown): string[] {
  return Array.isArray(v) ? v.map(str).filter(Boolean) : [];
}

export function normalizeCallTableBundle(raw: unknown): CallTableBundle {
  const items = normalizeCallTable(raw);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { items };
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.characters)) {
    return { items };
  }

  const characters: CallTableCharacter[] = obj.characters
    .map((c) => c as Record<string, unknown>)
    .filter((c) => c && str(c.name))
    .map((c) => ({
      id: str(c.id) || str(c.name),
      name: str(c.name),
      no: toNumOrNull(c.no),
      age: toNumOrNull(c.age),
      thumb: str(c.thumb) || undefined,
      firstPerson: str(c.firstPerson) || undefined,
      brandIds: toStrArray(c.brandIds),
      unitIds: toStrArray(c.unitIds),
    }));

  const rawMasters = obj.masters && typeof obj.masters === 'object' ? (obj.masters as Record<string, unknown>) : null;
  const brands: CallTableBrand[] = rawMasters && Array.isArray(rawMasters.brands)
    ? rawMasters.brands
        .map((b) => b as Record<string, unknown>)
        .filter((b) => b && str(b.name))
        .map((b) => ({
          id: str(b.id) || str(b.name),
          name: str(b.name),
          color: str(b.color) || undefined,
          no: toNumOrNull(b.no),
        }))
    : [];
  const units: CallTableUnit[] = rawMasters && Array.isArray(rawMasters.units)
    ? rawMasters.units
        .map((u) => u as Record<string, unknown>)
        .filter((u) => u && str(u.name))
        .map((u) => ({
          id: str(u.id) || str(u.name),
          name: str(u.name),
          color: str(u.color) || undefined,
          no: toNumOrNull(u.no),
          brandIds: toStrArray(u.brandIds),
        }))
    : [];

  return {
    items,
    characters,
    masters: { brands, units },
  };
}

export function sortByUpdatedDesc(items: DatabaseItem[]): DatabaseItem[] {
  return [...items].sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
}
