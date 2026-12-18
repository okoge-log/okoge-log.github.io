import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import tinaMediaRoute from './tina/media/astro-integration.mjs';
import { isAstroDev, resolveSiteChannel } from './scripts/site-channel.mjs';
import { publishMaintenanceOnly, resolveMaintenance } from './scripts/maintenance.mjs';

// ユーザーサイト (okoge-log.github.io) は base が "/" で動作する。
// サブディレクトリ公開 (プロジェクトサイト) にする場合は BASE_PATH=/repo-name を設定する。
const site = process.env.SITE_URL || 'https://okoge-log.github.io';
const base = process.env.BASE_PATH || '/';

// 作業は dev。GitHub Pages に出るのは production ブランチだけ。
const channel = resolveSiteChannel(process.env, {
  dev: isAstroDev(process.argv, process.env.npm_lifecycle_event),
});
process.env.PUBLIC_SITE_CHANNEL = channel;

const maintenance = resolveMaintenance(process.env);
process.env.PUBLIC_SITE_MAINTENANCE = maintenance.enabled ? 'on' : 'off';

/** 本番ビルドに下書きプレビューやカバー確認ページを残さない */
function dropWorkOnlyPages() {
  return {
    name: 'drop-work-only-pages',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        if (channel !== 'production') return;
        const { rm } = await import('node:fs/promises');
        const path = await import('node:path');
        const root = fileURLToPath(dir);
        for (const rel of ['quotes/preview', 'blog/preview', 'quotes/cover-preview', 'quotes/cover-preview.html', 'edit', 'edit.html']) {
          await rm(path.join(root, rel), { recursive: true, force: true });
        }
        console.log('[site-channel] 本番ビルドから作業用ページを除きました');
        if (!maintenance.enabled) return;
        await publishMaintenanceOnly(root, maintenance);
        console.log('[maintenance] 公開ビルドをメンテナンス画面だけにしました');
      },
    },
  };
}

/** ストーリー・シリーズの手元追加。開発サーバーにだけ書き込み API を足す */
function manualEntryRoute() {
  return {
    name: 'manual-entry-route',
    hooks: {
      'astro:config:setup': ({ command, injectRoute }) => {
        if (command !== 'dev') return;
        injectRoute({
          pattern: '/api/manual-entry',
          entrypoint: './scripts/dev/manual-entry-route.ts',
          prerender: false,
        });
        injectRoute({
          pattern: '/api/manual-image',
          entrypoint: './scripts/dev/manual-image-route.ts',
          prerender: false,
        });
      },
    },
  };
}

export default defineConfig({
  site,
  base,
  integrations: [mdx(), tinaMediaRoute(), manualEntryRoute(), dropWorkOnlyPages()],
  vite: {
    plugins: [tailwindcss()],
    define: {
      'import.meta.env.PUBLIC_SITE_CHANNEL': JSON.stringify(channel),
      'import.meta.env.PUBLIC_SITE_MAINTENANCE': JSON.stringify(maintenance.enabled ? 'on' : 'off'),
    },
  },
});
