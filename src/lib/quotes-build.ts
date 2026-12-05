/**
 * ビルド / サーバー専用の語録ローダー。
 * `astro:content` を使うため、クライアント脚本 (`src/scripts/*`) からは import しない。
 */
import { siteConfig } from '../config/site';
import { bundledQuotes, normalizeQuotes } from './quotes';
import { loadQuoteMdxEntries, type LoadQuoteMdxOptions } from './quotes-content';
import { mergeQuoteEntries } from './quotes-merge';
import type { QuoteEntry } from './types';

async function loadLegacyQuotes(): Promise<QuoteEntry[]> {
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
  return legacy;
}

/**
 * ビルド時 (詳細ページの生成用) に語録一覧を取得する。
 * PUBLIC_GAS_QUOTES_API_URL 未設定・取得失敗時は src/data/quotes.json を使い、ビルドを止めない。
 * Tina 管理の `src/content/quotes/*.mdx` を同 id で上書き・追加マージする。
 * `includeDrafts: true` のとき下書き MDX も含め、専用プレビュー用に優先する。
 */
export async function loadQuotesAtBuild(opts: LoadQuoteMdxOptions = {}): Promise<QuoteEntry[]> {
  const legacy = await loadLegacyQuotes();
  const mdx = await loadQuoteMdxEntries(opts);
  return mergeQuoteEntries(legacy, mdx);
}
