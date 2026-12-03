export interface DatabaseItem {
  id: string;
  title: string;
  category: string;
  tags: string[];
  publicImageUrl: string;
  summary: string;
  updatedAt: string;
  relatedBlogSlug?: string;
}

export interface CallEntry {
  caller: string;
  target: string;
  callName: string;
  firstPerson?: string;
  note?: string;
}

export interface QuoteLink {
  title: string;
  url: string;
  date?: string;
}

export interface QuoteRelated {
  id: string;
  title: string;
}

/** 語録まとめ 1件。`quotes.json` / GAS API はこの形(配列)で返す */
export interface QuoteEntry {
  id: string;
  title: string;
  reading: string;
  /** Notion の Index 列 (頭文字)。絞り込みには読みから算出した行を使い、これは参考情報 */
  index: string;
  categories: string[];
  characters: string[];
  summary: string;
  aliases: string;
  source: string;
  firstAppearance: string;
  firstAppearanceEnd?: string;
  addedAt: string;
  updatedAt: string;
  related: QuoteRelated[];
  links: QuoteLink[];
  hasBody: boolean;
  /** 本文のプレーンテキスト冒頭 (検索専用・非表示) */
  searchText: string;
  notionUrl?: string;
}

export interface QuoteCategoryMeta {
  name: string;
  color: string;
}

export interface QuoteCharacterMeta {
  name: string;
  icon: string;
}

export interface QuoteMeta {
  title: string;
  description: string;
  fetchedAt?: string;
  categories: QuoteCategoryMeta[];
  characters: QuoteCharacterMeta[];
}
