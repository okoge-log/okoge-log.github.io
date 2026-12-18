import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const blog = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    pubDate: z.coerce.date(),
    description: z.string(),
    tags: z.array(z.string()).default([]),
    thumbnail: z.string().optional(),
    toc: z.boolean().default(false),
    /**
     * 下書き。true のあいだは一覧・公開詳細・新着に出さない。
     * 確認は /blog/preview/<id>/ 。既存記事は未指定=公開のまま。
     */
    draft: z.boolean().default(false),
    /** 新着一覧への掲載オプトイン。既定 false にして誤字修正などの既存更新で自動掲載されないようにする */
    showInNews: z.boolean().default(false),
    /** 新着に載せた日付 (YYYY-MM-DD)。未指定時は pubDate にフォールバック */
    newsAt: z.coerce.date().optional(),
    /** 新着一覧用の短い文 (任意)。未指定時は title を表示 */
    newsText: z.string().optional(),
  }),
});

/**
 * YAML は `2016-06-30` を Date、`3` を number にする。
 * 語録の文字列フィールドは、そのどちらも文字列に戻してから検証する。
 */
const yamlString = z.preprocess((value) => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return value;
}, z.string());

const quoteRelated = z.object({
  id: yamlString,
  title: yamlString.optional().default(''),
});

const quoteLink = z.object({
  title: yamlString.optional().default(''),
  url: yamlString,
  date: yamlString.optional(),
});

/** Tina 管理のパッション語録 (MDX)。ファイル名が URL の id。既存 JSON+HTML と同名でマージ */
const quotes = defineCollection({
  loader: glob({ pattern: '**/*.mdx', base: './src/content/quotes' }),
  schema: z.object({
    title: yamlString,
    reading: yamlString.default(''),
    index: yamlString.default(''),
    categories: z.array(yamlString).default([]),
    characters: z.array(yamlString).default([]),
    summary: yamlString.default(''),
    aliases: yamlString.default(''),
    source: yamlString.default(''),
    firstAppearance: yamlString.default(''),
    firstAppearanceEnd: yamlString.optional(),
    addedAt: z.coerce.date(),
    updatedAt: z.coerce.date().optional(),
    cover: yamlString.optional(),
    ogImage: yamlString.optional(),
    draft: z.boolean().default(false),
    related: z.array(quoteRelated).default([]),
    /** ストーリーDBへの関連 (id = /stories/<id>/) */
    relatedStories: z.array(quoteRelated).default([]),
    links: z.array(quoteLink).default([]),
    notionUrl: yamlString.optional(),
    /** 検索用プレーンテキスト (任意。未指定時はメタのみ検索対象) */
    searchText: yamlString.optional().default(''),
  }),
});

export const collections = { blog, quotes };
