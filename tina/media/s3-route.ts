import type { APIRoute } from 'astro';
import { createR2MediaRequestHandler } from './r2-media-handler';

// 開発サーバー専用 (tina/media/astro-integration.mjs が dev のときだけ登録する)。
// 静的ビルド (GitHub Pages) には含まれない。
export const prerender = false;

const env = { ...process.env, ...import.meta.env } as Record<string, string | undefined>;

const handle = createR2MediaRequestHandler({
  env,
  mediaRoot: 'blog',
  authorized: () => import.meta.env.DEV,
});

export const GET: APIRoute = ({ request }) => handle(request);
export const DELETE: APIRoute = ({ request }) => handle(request);
