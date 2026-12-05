import type { QuoteEntry } from './types';

export interface QuoteMdxLike {
  /** Astro / ファイル名由来の id (= /quotes/<id>/) */
  id: string;
  data: {
    title: string;
    reading?: string;
    index?: string;
    categories?: string[];
    characters?: string[];
    summary?: string;
    aliases?: string;
    source?: string;
    firstAppearance?: string;
    firstAppearanceEnd?: string;
    addedAt: Date | string;
    updatedAt?: Date | string;
    cover?: string;
    ogImage?: string;
    related?: { id: string; title?: string }[];
    relatedStories?: { id: string; title?: string }[];
    links?: { title?: string; url: string; date?: string }[];
    notionUrl?: string;
    searchText?: string;
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Date / ISO / YYYY-MM-DD → YYYY-MM-DD (UTC 基準で日付のみ) */
export function toQuoteDateOnly(value: Date | string | undefined | null): string {
  if (value == null || value === '') return '';
  if (typeof value === 'string') {
    const m = value.match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value.slice(0, 10);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
}

/** Tina MDX 語録 → 一覧用 QuoteEntry */
export function quoteEntryFromMdx(entry: QuoteMdxLike): QuoteEntry {
  const d = entry.data;
  const id = entry.id.trim();
  const addedAt = toQuoteDateOnly(d.addedAt);
  const updatedAt = toQuoteDateOnly(d.updatedAt) || addedAt;
  const firstEnd = d.firstAppearanceEnd?.trim();
  const notion = d.notionUrl?.trim();
  return {
    id,
    title: d.title,
    reading: d.reading || '',
    index: d.index || '',
    categories: d.categories || [],
    characters: d.characters || [],
    summary: d.summary || '',
    aliases: d.aliases || '',
    source: d.source || '',
    firstAppearance: d.firstAppearance || '',
    ...(firstEnd ? { firstAppearanceEnd: firstEnd } : {}),
    addedAt,
    updatedAt,
    related: (d.related || []).map((r) => ({ id: r.id, title: r.title || '' })).filter((r) => r.id),
    ...((d.relatedStories || []).filter((r) => r.id).length
      ? {
          relatedStories: (d.relatedStories || [])
            .map((r) => ({ id: r.id, title: r.title || '' }))
            .filter((r) => r.id),
        }
      : {}),
    links: (d.links || [])
      .map((l) => ({
        title: l.title || '',
        url: l.url,
        ...(l.date ? { date: l.date } : {}),
      }))
      .filter((l) => l.url),
    hasBody: true,
    searchText: d.searchText || '',
    ...(d.cover?.trim() ? { cover: d.cover.trim() } : {}),
    ...(d.ogImage?.trim() ? { ogImage: d.ogImage.trim() } : {}),
    ...(notion ? { notionUrl: notion } : {}),
  };
}

/**
 * JSON/API 語録と Tina MDX をマージする。
 * 同じ id は MDX (呼び出し側で下書き除外済み) が優先。MDX のみの新規語録も追加する。
 */
export function mergeQuoteEntries(legacy: QuoteEntry[], mdxEntries: QuoteMdxLike[]): QuoteEntry[] {
  const mdxById = new Map<string, QuoteEntry>();
  for (const e of mdxEntries) {
    const q = quoteEntryFromMdx(e);
    mdxById.set(q.id, q);
  }
  const seen = new Set<string>();
  const out: QuoteEntry[] = [];
  for (const q of legacy) {
    const over = mdxById.get(q.id);
    out.push(over ?? q);
    seen.add(q.id);
  }
  for (const [id, q] of mdxById) {
    if (!seen.has(id)) out.push(q);
  }
  return out;
}
