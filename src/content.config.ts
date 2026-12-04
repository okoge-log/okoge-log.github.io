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
    /** 新着一覧への掲載オプトイン。既定 false にして誤字修正などの既存更新で自動掲載されないようにする */
    showInNews: z.boolean().default(false),
    /** 新着に載せた日付 (YYYY-MM-DD)。未指定時は pubDate にフォールバック */
    newsAt: z.coerce.date().optional(),
    /** 新着一覧用の短い文 (任意)。未指定時は title を表示 */
    newsText: z.string().optional(),
  }),
});

export const collections = { blog };
