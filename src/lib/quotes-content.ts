import { getCollection, type CollectionEntry } from 'astro:content';
import { mergeQuoteEntries, quoteEntryFromMdx, toQuoteDateOnly } from './quotes-merge';

export type QuoteMdxEntry = CollectionEntry<'quotes'>;
export { mergeQuoteEntries, quoteEntryFromMdx, toQuoteDateOnly };

/** 公開対象の Tina 語録 (下書き除外) */
export async function loadQuoteMdxEntries(): Promise<QuoteMdxEntry[]> {
  const all = await getCollection('quotes');
  return all.filter((e) => !e.data.draft);
}

/** id → MDX エントリ */
export async function loadQuoteMdxById(): Promise<Map<string, QuoteMdxEntry>> {
  const map = new Map<string, QuoteMdxEntry>();
  for (const e of await loadQuoteMdxEntries()) {
    const id = e.id.trim();
    if (id) map.set(id, e);
  }
  return map;
}
