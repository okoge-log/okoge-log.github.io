import { onRequest as manage } from '../functions/manage.ts';
import { decideWorkGate } from '../scripts/work-gate.mjs';
import { handleWorkManualEntry, handleWorkManualImage, serveWorkData, serveWorkPrivateIndex } from '../scripts/work-manual-entry.mjs';
import { workImageContentType } from '../scripts/lib/work-images.mjs';
import { PUBLIC_DATA_FILES } from '../scripts/lib/work-data.mjs';

const NOINDEX = {
  'cache-control': 'no-store',
  'content-type': 'text/plain; charset=utf-8',
  'x-robots-tag': 'noindex, nofollow',
};

export default {
  /** @param {Request} request @param {{ WORK_SITE_PASSWORD?: string, ASSETS: { fetch: (request: Request) => Promise<Response> }, PRIVATE_IMAGES: { get: (key: string) => Promise<{ body: ReadableStream, httpMetadata?: { contentType?: string } } | null> } }} env */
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

    if (url.pathname.startsWith('/private-images/')) {
      let key = '';
      try {
        key = decodeURIComponent(url.pathname.slice('/private-images/'.length));
      } catch {
        return new Response('Bad Request', { status: 400, headers: NOINDEX });
      }
      if (!key || key.includes('..') || key.includes('\0') || key === 'work-data' || key.startsWith('work-data/')) {
        return new Response('Bad Request', { status: 400, headers: NOINDEX });
      }
      const object = await env.PRIVATE_IMAGES.get(key);
      if (!object) return new Response('Not Found', { status: 404, headers: NOINDEX });
      return new Response(request.method === 'HEAD' ? null : object.body, {
        headers: {
          'content-type': workImageContentType(key, object.httpMetadata?.contentType),
          'cache-control': 'private, max-age=60',
          'x-robots-tag': 'noindex, nofollow',
        },
      });
    }

    if (url.pathname.startsWith('/images/')) {
      const upstream = await fetch(`https://pub-97c15b121d7d40999d7f03843074afd8.r2.dev${url.pathname}`, {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      });
      if (upstream.ok) {
        const headers = new Headers(upstream.headers);
        headers.set('x-robots-tag', 'noindex, nofollow');
        return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
      }
      let key = '';
      try {
        key = decodeURIComponent(url.pathname.slice('/images/'.length));
      } catch {
        key = '';
      }
      if (key && !key.includes('..') && !key.includes('\0') && key !== 'work-data' && !key.startsWith('work-data/')) {
        const object = await env.PRIVATE_IMAGES.get(key);
        if (object) {
          return new Response(request.method === 'HEAD' ? null : object.body, {
            headers: {
              'content-type': workImageContentType(key, object.httpMetadata?.contentType),
              'cache-control': 'private, max-age=60',
              'x-robots-tag': 'noindex, nofollow',
            },
          });
        }
      }
      const headers = new Headers(upstream.headers);
      headers.set('x-robots-tag', 'noindex, nofollow');
      return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
    }

    if (url.pathname === '/api/manual-entry' || url.pathname === '/api/manual-entry/') {
      return handleWorkManualEntry(request, env);
    }
    if (url.pathname === '/api/manual-image' || url.pathname === '/api/manual-image/') {
      return handleWorkManualImage(request, env);
    }
    if (url.pathname.startsWith('/api/private-index/') && (request.method === 'GET' || request.method === 'HEAD')) {
      const name = url.pathname.slice('/api/private-index/'.length);
      const served = await serveWorkPrivateIndex(request, env.PRIVATE_IMAGES, name);
      if (served) return served;
      return new Response('Not Found', { status: 404, headers: NOINDEX });
    }
    const dataName = url.pathname.startsWith('/data/') ? url.pathname.slice('/data/'.length) : '';
    if (dataName && PUBLIC_DATA_FILES.has(dataName) && (request.method === 'GET' || request.method === 'HEAD')) {
      const overlay = await serveWorkData(request, env.PRIVATE_IMAGES, dataName);
      if (overlay) return overlay;
    }

    const storyId = url.pathname.match(/^\/stories\/([0-9a-f]{12})\/?$/)?.[1] || '';
    if (storyId && (request.method === 'GET' || request.method === 'HEAD')) {
      const overlay = await serveWorkData(new Request(new URL('/data/stories.json', url), { method: 'GET' }), env.PRIVATE_IMAGES, 'stories.json');
      if (overlay) {
        const rows = await overlay.json();
        if (Array.isArray(rows) && rows.some((row) => row && row.id === storyId)) {
          const live = await env.ASSETS.fetch(new Request(new URL('/stories/live/', url), request));
          if (live.ok) {
            const headers = new Headers(live.headers);
            headers.set('x-robots-tag', 'noindex, nofollow');
            headers.set('cache-control', 'no-store');
            return new Response(request.method === 'HEAD' ? null : live.body, { status: 200, headers });
          }
        }
      }
      const response = await env.ASSETS.fetch(request);
      const headers = new Headers(response.headers);
      headers.set('x-robots-tag', 'noindex, nofollow');
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }

    const response = await env.ASSETS.fetch(request);
    const headers = new Headers(response.headers);
    headers.set('x-robots-tag', 'noindex, nofollow');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
};
