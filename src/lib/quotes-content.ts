import { getCollection, type CollectionEntry } from 'astro:content';
import { mergeQuoteEntries, quoteEntryFromMdx, toQuoteDateOnly } from './quotes-merge';

export type QuoteMdxEntry = CollectionEntry<'quotes'>;
export { mergeQuoteEntries, quoteEntryFromMdx, toQuoteDateOnly };

export interface LoadQuoteMdxOptions {
  /** true なら下書きも含める (専用プレビュー用) */
  includeDrafts?: boolean;
}

/** Tina 語録。既定は公開のみ (下書き除外) */
export async function loadQuoteMdxEntries(opts: LoadQuoteMdxOptions = {}): Promise<QuoteMdxEntry[]> {
  const all = await getCollection('quotes');
  if (opts.includeDrafts) return all;
  return all.filter((e) => !e.data.draft);
}

/** id → MDX エントリ */
export async function loadQuoteMdxById(opts: LoadQuoteMdxOptions = {}): Promise<Map<string, QuoteMdxEntry>> {
  const map = new Map<string, QuoteMdxEntry>();
  for (const e of await loadQuoteMdxEntries(opts)) {
    const id = e.id.trim();
    if (id) map.set(id, e);
  }
  return map;
}
