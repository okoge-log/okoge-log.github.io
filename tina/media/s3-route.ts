import type { APIRoute } from 'astro';
import { MEDIA_ROOT, createR2MediaRequestHandler } from './r2-media-handler';

// ローカル編集 (npm run tina:dev) 専用。tina/media/astro-integration.mjs が dev のときだけ登録するため、
// 静的ビルドには含まれない。本番の /api/s3/* は functions/api/s3/[[media]].ts (Cloudflare Pages Functions)。
export const prerender = false;

const env = { ...process.env, ...import.meta.env } as Record<string, string | undefined>;

const handle = createR2MediaRequestHandler({
  env,
  mediaRoot: MEDIA_ROOT,
  authorized: () => import.meta.env.DEV,
});

export const GET: APIRoute = ({ request }) => handle(request);
export const DELETE: APIRoute = ({ request }) => handle(request);
