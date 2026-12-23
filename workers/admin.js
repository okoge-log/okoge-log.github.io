import { onRequest as manage } from '../functions/manage.ts';
import { decideWorkGate } from '../scripts/work-gate.mjs';

const NOINDEX = {
  'cache-control': 'no-store',
  'content-type': 'text/plain; charset=utf-8',
  'x-robots-tag': 'noindex, nofollow',
};

export default {
  /** @param {Request} request @param {{ WORK_SITE_PASSWORD?: string, ASSETS: { fetch: (request: Request) => Promise<Response> } }} env */
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/manage' || url.pathname === '/manage/') {
      return manage({ request, env });
    }

    const decision = decideWorkGate({
      cfPages: '1',
      authorization: request.headers.get('authorization') || '',
      password: env.WORK_SITE_PASSWORD || '',
    });
    if (decision === 'unconfigured') {
      return new Response('WORK_SITE_PASSWORD が未設定です。実行用のシークレットに入れてください。\n', {
        status: 403,
        headers: NOINDEX,
      });
    }
    if (decision === 'unauthorized') {
      return new Response('管理サーバです。\n', {
        status: 401,
        headers: { ...NOINDEX, 'www-authenticate': 'Basic realm="okoge-log work", charset="UTF-8"' },
      });
    }

    if (url.pathname.startsWith('/images/')) {
      const upstream = await fetch(`https://pub-97c15b121d7d40999d7f03843074afd8.r2.dev${url.pathname}`, {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      });
      const headers = new Headers(upstream.headers);
      headers.set('x-robots-tag', 'noindex, nofollow');
      return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
    }

    const response = await env.ASSETS.fetch(request);
    const headers = new Headers(response.headers);
    headers.set('x-robots-tag', 'noindex, nofollow');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
};
