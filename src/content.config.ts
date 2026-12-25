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

const quoteRelated = z.object({
  id: z.string(),
  title: z.string().optional().default(''),
});

const quoteLink = z.object({
  title: z.string().optional().default(''),
  url: z.string(),
  date: z.string().optional(),
});

/** Tina 管理のパッション語録 (MDX)。ファイル名が URL の id。既存 JSON+HTML と同名でマージ */
const quotes = defineCollection({
  loader: glob({ pattern: '**/*.mdx', base: './src/content/quotes' }),
  schema: z.object({
    title: z.string(),
    reading: z.string().default(''),
    index: z.string().default(''),
    categories: z.array(z.string()).default([]),
    characters: z.array(z.string()).default([]),
    summary: z.string().default(''),
    aliases: z.string().default(''),
    source: z.string().default(''),
    firstAppearance: z.string().default(''),
    firstAppearanceEnd: z.string().optional(),
    addedAt: z.coerce.date(),
    updatedAt: z.coerce.date().optional(),
    cover: z.string().optional(),
    ogImage: z.string().optional(),
    draft: z.boolean().default(false),
    related: z.array(quoteRelated).default([]),
    /** ストーリーDBへの関連 (id = /stories/<id>/) */
    relatedStories: z.array(quoteRelated).default([]),
    links: z.array(quoteLink).default([]),
    notionUrl: z.string().optional(),
    /** 検索用プレーンテキスト (任意。未指定時はメタのみ検索対象) */
    searchText: z.string().optional().default(''),
  }),
});

export const collections = { blog, quotes };
