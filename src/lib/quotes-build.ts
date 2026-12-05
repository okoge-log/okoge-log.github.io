/**
 * ビルド / サーバー専用の語録ローダー。
 * `astro:content` を使うため、クライアント脚本 (`src/scripts/*`) からは import しない。
 */
import { siteConfig } from '../config/site';
import { bundledQuotes, normalizeQuotes } from './quotes';
import { loadQuoteMdxEntries } from './quotes-content';
import { mergeQuoteEntries } from './quotes-merge';
import type { QuoteEntry } from './types';

/**
 * ビルド時 (詳細ページの生成用) に語録一覧を取得する。
 * PUBLIC_GAS_QUOTES_API_URL 未設定・取得失敗時は src/data/quotes.json を使い、ビルドを止めない。
 * Tina 管理の `src/content/quotes/*.mdx` (非下書き) を同 id で上書き・追加マージする。
 */
export async function loadQuotesAtBuild(): Promise<QuoteEntry[]> {
  let legacy = bundledQuotes();
  if (siteConfig.quotesApiUrl) {
    try {
      const res = await fetch(siteConfig.quotesApiUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const list = normalizeQuotes(await res.json());
      if (list.length > 0) legacy = list;
    } catch (error) {
      console.warn(`[okoge-log] 語録APIの取得に失敗したため同梱データを使用します: ${error}`);
    }
  }
  const mdx = await loadQuoteMdxEntries();
  return mergeQuoteEntries(legacy, mdx);
}
