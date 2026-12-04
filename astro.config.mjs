import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import tailwindcss from '@tailwindcss/vite';
import tinaMediaRoute from './tina/media/astro-integration.mjs';

// ユーザーサイト (okoge-log.github.io) は base が "/" で動作する。
// サブディレクトリ公開 (プロジェクトサイト) にする場合は BASE_PATH=/repo-name を設定する。
const site = process.env.SITE_URL || 'https://okoge-log.github.io';
const base = process.env.BASE_PATH || '/';

export default defineConfig({
  site,
  base,
  integrations: [mdx(), tinaMediaRoute()],
  vite: {
    plugins: [tailwindcss()],
  },
});
