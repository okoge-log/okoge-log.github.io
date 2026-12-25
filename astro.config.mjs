import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tinaMediaRoute from './tina/media/astro-integration.mjs';
import { isAstroDev, resolveSiteChannel } from './scripts/site-channel.mjs';
import { resolveMaintenance, writeMaintenanceAssets } from './scripts/maintenance.mjs';

// 公開 URL は passion.okoge-log.com。base は "/" で動作する。
// サブディレクトリ公開 (プロジェクトサイト) にする場合は BASE_PATH=/repo-name を設定する。
const site = process.env.SITE_URL || 'https://passion.okoge-log.com';
const base = process.env.BASE_PATH || '/';

// 作業は dev。GitHub Pages に出るのは production ブランチだけ。
const channel = resolveSiteChannel(process.env, {
  dev: isAstroDev(process.argv, process.env.npm_lifecycle_event),
});
process.env.PUBLIC_SITE_CHANNEL = channel;

const maintenance = resolveMaintenance(process.env);
process.env.PUBLIC_SITE_MAINTENANCE = maintenance.enabled ? 'on' : 'off';

/** 本番ビルドに下書きプレビューやカバー確認ページを残さない */
/** データの手動追加・編集。開発サーバーにだけ書き込み API を足す */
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
        injectRoute({
          pattern: '/api/private-index/[name]',
          entrypoint: './scripts/dev/private-index-route.ts',
          prerender: false,
        });
      },
    },
  };
}

function dropWorkOnlyPages() {
  return {
    name: 'drop-work-only-pages',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        if (channel !== 'production') return;
        const { rm } = await import('node:fs/promises');
        const path = await import('node:path');
        const root = fileURLToPath(dir);
        for (const rel of ['quotes/preview', 'blog/preview', 'quotes/cover-preview', 'quotes/cover-preview.html', 'edit', 'edit.html', 'stories/live', 'stories/live.html']) {
          await rm(path.join(root, rel), { recursive: true, force: true });
        }
        console.log('[site-channel] 本番ビルドから作業用ページを除きました');
        await writeMaintenanceAssets(root, maintenance);
        if (maintenance.enabled) {
          console.log('[maintenance] 中身は残し、未認証向けのメンテナンス画面を書きました');
        }
      },
    },
  };
}

const repoRoot = fileURLToPath(new URL('.', import.meta.url));

/** 開発サーバでは保存直後の stories.json を返し、未生成の詳細 URL は live ページへ回す */
function devLiveStories() {
  const storiesFile = path.resolve(repoRoot, 'src/data/stories.json');
  const seriesFile = path.resolve(repoRoot, 'src/data/series.json');
  const seriesOrderOf = (seriesIds, orderBySeriesId) => {
    const first = seriesIds?.[0];
    if (!first) return null;
    const value = orderBySeriesId.get(first);
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  };
  return {
    name: 'dev-live-stories',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const raw = req.url || '';
        const url = raw.split('?')[0];
        if (url === '/data/stories.json' && (req.method === 'GET' || req.method === 'HEAD')) {
          try {
            const stories = JSON.parse(fs.readFileSync(storiesFile, 'utf8'));
            const series = JSON.parse(fs.readFileSync(seriesFile, 'utf8'));
            const orderBySeriesId = new Map((Array.isArray(series) ? series : []).map((row) => [row.id, row.order ?? null]));
            const body = (Array.isArray(stories) ? stories : []).map((row) => {
              if (row.seriesOrder !== undefined) return row;
              const seriesOrder = seriesOrderOf(row.seriesIds ?? [], orderBySeriesId);
              return seriesOrder === null ? row : { ...row, seriesOrder };
            });
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.end(req.method === 'HEAD' ? '' : JSON.stringify(body));
            return;
          } catch {
            return next();
          }
        }
        const match = url.match(/^\/stories\/([0-9a-f]{12})\/?$/);
        if (!match || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
        try {
          const stories = JSON.parse(fs.readFileSync(storiesFile, 'utf8'));
          if (Array.isArray(stories) && stories.some((row) => row && row.id === match[1])) {
            req.url = '/stories/live/';
          }
        } catch {
          /* 読めなければ通常の詳細ページへ */
        }
        next();
      });
    },
  };
}

/** 開発サーバだけで image-out/public の公開用 WebP を /dev-images/ から配信する */
function devPublicImages() {
  const publicRoot = path.resolve(repoRoot, 'image-out', 'public') + path.sep;
  return {
    name: 'dev-public-images',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url || '').split('?')[0];
        if (!url.startsWith('/dev-images/')) return next();
        let rel = '';
        try {
          rel = decodeURIComponent(url.slice('/dev-images/'.length));
        } catch {
          res.statusCode = 400;
          res.end();
          return;
        }
        if (!rel || rel.includes('..') || path.isAbsolute(rel)) {
          res.statusCode = 400;
          res.end();
          return;
        }
        const file = path.resolve(publicRoot, rel);
        if (!file.startsWith(publicRoot)) {
          res.statusCode = 400;
          res.end();
          return;
        }
        fs.readFile(file, (err, buf) => {
          if (err) return next();
          res.setHeader('Content-Type', 'image/webp');
          res.setHeader('Cache-Control', 'no-cache');
          res.end(buf);
        });
      });
    },
  };
}

export default defineConfig({
  site,
  base,
  devToolbar: { enabled: false },
  integrations: [mdx(), tinaMediaRoute(), manualEntryRoute(), dropWorkOnlyPages()],
  vite: {
    plugins: [tailwindcss(), devLiveStories(), devPublicImages()],
    define: {
      'import.meta.env.PUBLIC_SITE_CHANNEL': JSON.stringify(channel),
      'import.meta.env.PUBLIC_SITE_MAINTENANCE': JSON.stringify(maintenance.enabled ? 'on' : 'off'),
    },
  },
});
