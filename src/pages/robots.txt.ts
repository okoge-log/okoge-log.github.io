import type { APIRoute } from 'astro';
import { siteConfig } from '../config/site';

/** 作業用ビルドはクロールさせない。本番は許可する。 */
export const GET: APIRoute = () => {
  const body =
    siteConfig.channel === 'work' ? 'User-agent: *\nDisallow: /\n' : 'User-agent: *\nAllow: /\n';
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
