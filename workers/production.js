import { decideProductionGate, hasStaffBasicAuth, readCookie, STAFF_COOKIE, STAFF_LOGOUT_PATH, STAFF_PATH, staffCookieValue } from '../scripts/production-gate.mjs';
import { renderMaintenanceHtml } from '../scripts/maintenance-view.mjs';

const NOINDEX = {
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow',
};

async function readMaintenanceState(env) {
  const response = await env.ASSETS.fetch(new Request('https://assets.local/maintenance-state.json'));
  if (!response.ok) return { enabled: true, title: 'メンテナンス中', message: 'ただいま準備中です。公開までお待ちください。' };
  try {
    const state = await response.json();
    return {
      enabled: Boolean(state.enabled),
      title: String(state.title || 'メンテナンス中'),
      message: String(state.message || 'ただいま準備中です。公開までお待ちください。'),
    };
  } catch {
    return { enabled: true, title: 'メンテナンス中', message: 'ただいま準備中です。公開までお待ちください。' };
  }
}

async function maintenanceResponse(env, state) {
  const page = await env.ASSETS.fetch(new Request('https://assets.local/maintenance.html'));
  if (page.ok) {
    return new Response(page.body, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8', ...NOINDEX },
    });
  }
  return new Response(renderMaintenanceHtml(state), {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', ...NOINDEX },
  });
}

function unauthorized() {
  return new Response('作業者確認です。\n', {
    status: 401,
    headers: {
      ...NOINDEX,
      'content-type': 'text/plain; charset=utf-8',
      'www-authenticate': 'Basic realm="okoge-log preview", charset="UTF-8"',
    },
  });
}

const PUBLIC_R2 = 'https://pub-97c15b121d7d40999d7f03843074afd8.r2.dev';

async function servePublicImage(request, url) {
  let decoded = '';
  try {
    decoded = decodeURIComponent(url.pathname);
  } catch {
    return new Response('Bad Request', { status: 400, headers: NOINDEX });
  }
  if (!url.pathname.startsWith('/images/') || decoded.includes('..') || decoded.includes('\0')) {
    return new Response('Bad Request', { status: 400, headers: NOINDEX });
  }
  const upstream = await fetch(`${PUBLIC_R2}${url.pathname}${url.search}`, {
    method: request.method === 'HEAD' ? 'HEAD' : 'GET',
  });
  const headers = new Headers(upstream.headers);
  headers.set('x-robots-tag', 'noindex, nofollow');
  return new Response(request.method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const password = env.WORK_SITE_PASSWORD || '';
    const state = await readMaintenanceState(env);
    const cookie = readCookie(request.headers.get('cookie') || '', STAFF_COOKIE);
    const expectedCookie = password ? await staffCookieValue(password) : '';

    if (url.pathname === STAFF_LOGOUT_PATH) {
      return new Response(null, {
        status: 302,
        headers: {
          location: '/',
          'set-cookie': `${STAFF_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
          ...NOINDEX,
        },
      });
    }

    if (url.pathname === STAFF_PATH || url.pathname === `${STAFF_PATH}/`) {
      if (!password) {
        return new Response('WORK_SITE_PASSWORD が未設定です。\n', {
          status: 403,
          headers: { ...NOINDEX, 'content-type': 'text/plain; charset=utf-8' },
        });
      }
      if (!hasStaffBasicAuth({ authorization: request.headers.get('authorization') || '', password })) {
        return unauthorized();
      }
      return new Response(null, {
        status: 302,
        headers: {
          location: '/',
          'set-cookie': `${STAFF_COOKIE}=${expectedCookie}; Path=/; HttpOnly; Secure; SameSite=Lax`,
          ...NOINDEX,
        },
      });
    }

    const decision = decideProductionGate({
      maintenanceEnabled: state.enabled,
      authorization: request.headers.get('authorization') || '',
      cookie,
      password,
      staffCookie: expectedCookie,
    });

    if (decision === 'maintenance') return maintenanceResponse(env, state);

    const response = url.pathname.startsWith('/images/')
      ? await servePublicImage(request, url)
      : await env.ASSETS.fetch(request);
    if (decision !== 'preview') return response;
    const headers = new Headers(response.headers);
    headers.set('cache-control', 'private, no-store');
    headers.set('x-robots-tag', 'noindex, nofollow');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
};
