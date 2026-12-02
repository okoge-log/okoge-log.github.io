import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import tailwindcss from '@tailwindcss/vite';

// ユーザーサイト (okoge-log.github.io) は base が "/" で動作する。
// サブディレクトリ公開 (プロジェクトサイト) にする場合は BASE_PATH=/repo-name を設定する。
const site = process.env.SITE_URL || 'https://okoge-log.github.io';
const base = process.env.BASE_PATH || '/';

export default defineConfig({
  site,
  base,
  integrations: [mdx()],
  vite: {
    plugins: [tailwindcss()],
  },
});
