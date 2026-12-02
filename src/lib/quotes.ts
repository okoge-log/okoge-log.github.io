import { siteConfig } from '../config/site';
import quotesJson from '../data/quotes.json';
import quotesMeta from '../data/quotes.meta.json';
import { INDEX_ROW_ORDER, indexOf, normalizeText, type IndexRow } from './kana';
import { str, toArray, toTags } from './normalize';
import type { QuoteCategoryMeta, QuoteEntry, QuoteLink, QuoteMeta, QuoteRelated } from './types';

/** 絞り込み・並び替え用の派生値を付けた語録 */
export interface PreparedQuote extends QuoteEntry {
  row: IndexRow;
  kana: string;
  titleAlnum: boolean;
  year: string;
  /** 検索対象 (正規化済み) の本文以外 */
  haystack: string;
  /** 本文テキストを含む検索対象 (正規化済み) */
  haystackFull: string;
  order: number;
}

function toJsonArray<T>(v: unknown): T[] {
  if (Array.isArray(v)) return v as T[];
  const text = str(v);
  if (!text) return [];
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function toLinks(v: unknown): QuoteLink[] {
  return toJsonArray<Record<string, unknown>>(v)
    .map((l) => ({ title: str(l?.title), url: str(l?.url), ...(str(l?.date) ? { date: str(l?.date) } : {}) }))
    .filter((l) => l.title || l.url);
}

function toRelated(v: unknown): QuoteRelated[] {
  return toJsonArray<Record<string, unknown>>(v)
    .map((r) => ({ id: str(r?.id), title: str(r?.title) }))
    .filter((r) => r.id);
}

/** GAS が配列・{items:[]} のいずれで返しても、また配列列が JSON 文字列/カンマ区切りでも受け付ける */
export function normalizeQuotes(raw: unknown): QuoteEntry[] {
  return toArray(raw)
    .map((r) => r as Record<string, unknown>)
    .filter((r) => r && str(r.id) && str(r.title))
    .map((r) => {
      const firstEnd = str(r.firstAppearanceEnd);
      const notion = str(r.notionUrl);
      const added = str(r.addedAt);
      return {
        id: str(r.id),
        title: str(r.title),
        reading: str(r.reading),
        index: str(r.index),
        categories: toTags(r.categories),
        characters: toTags(r.characters),
        summary: str(r.summary),
        aliases: str(r.aliases),
        source: str(r.source),
        firstAppearance: str(r.firstAppearance),
        ...(firstEnd ? { firstAppearanceEnd: firstEnd } : {}),
        addedAt: added,
        updatedAt: str(r.updatedAt) || added,
        related: toRelated(r.related),
        links: toLinks(r.links),
        hasBody: r.hasBody === true || str(r.hasBody).toLowerCase() === 'true',
        searchText: str(r.searchText),
        ...(notion ? { notionUrl: notion } : {}),
      };
    });
}

export function prepareQuotes(entries: QuoteEntry[]): PreparedQuote[] {
  return entries.map((e, order) => {
    const idx = indexOf(e.title, e.reading);
    const base = normalizeText(
      [e.title, e.reading, e.aliases, e.summary, e.source, e.categories.join(' '), e.characters.join(' ')].join('\n'),
    );
    return {
      ...e,
      row: idx.row,
      kana: idx.kana,
      titleAlnum: idx.titleAlnum,
      year: /^\d{4}/.test(e.firstAppearance) ? e.firstAppearance.slice(0, 4) : '',
      haystack: base,
      haystackFull: `${base}\n${normalizeText(e.searchText)}`,
      order,
    };
  });
}

const BUNDLED = normalizeQuotes(quotesJson);

export const bundledQuotes = (): QuoteEntry[] => BUNDLED;

/** データベース名・説明・カテゴリ色・キャラクターアイコン (Notion 取得時に quotes.meta.json へ保存) */
export function loadQuotesMeta(): QuoteMeta {
  const m = quotesMeta as Partial<QuoteMeta> & { categories?: (string | QuoteCategoryMeta)[] };
  return {
    title: m.title || '語録まとめ',
    description: m.description || '',
    fetchedAt: m.fetchedAt,
    categories: (m.categories ?? []).map((c) => (typeof c === 'string' ? { name: c, color: 'default' } : c)),
    characters: m.characters ?? [],
  };
}

/**
 * ビルド時 (詳細ページの生成用) に語録一覧を取得する。
 * PUBLIC_GAS_QUOTES_API_URL 未設定・取得失敗時は src/data/quotes.json を使い、ビルドを止めない。
 */
export async function loadQuotesAtBuild(): Promise<QuoteEntry[]> {
  if (siteConfig.quotesApiUrl) {
    try {
      const res = await fetch(siteConfig.quotesApiUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const list = normalizeQuotes(await res.json());
      if (list.length > 0) return list;
    } catch (error) {
      console.warn(`[okoge-log] 語録APIの取得に失敗したため同梱データを使用します: ${error}`);
    }
  }
  return BUNDLED;
}

export const NOTION_COLOR_CLASSES: Record<string, string> = {
  default: 'border-stone-300 bg-stone-100 text-stone-700',
  gray: 'border-stone-300 bg-stone-100 text-stone-700',
  brown: 'border-amber-300 bg-amber-100 text-amber-900',
  orange: 'border-orange-300 bg-orange-100 text-orange-900',
  yellow: 'border-yellow-300 bg-yellow-100 text-yellow-900',
  green: 'border-green-300 bg-green-100 text-green-900',
  blue: 'border-sky-300 bg-sky-100 text-sky-900',
  purple: 'border-purple-300 bg-purple-100 text-purple-900',
  pink: 'border-pink-300 bg-pink-100 text-pink-900',
  red: 'border-red-300 bg-red-100 text-red-900',
};

export const categoryClass = (color: string | undefined): string =>
  NOTION_COLOR_CLASSES[color ?? 'default'] ?? NOTION_COLOR_CLASSES.default;

export { INDEX_ROW_ORDER };
