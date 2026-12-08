import { decideWorkGate } from '../scripts/work-gate.mjs';
import { PRODUCTION_BRANCH } from '../scripts/site-channel.mjs';

interface WorkGateEnv {
  CF_PAGES?: string;
  CF_PAGES_BRANCH?: string;
  WORK_SITE_PASSWORD?: string;
}

const NOINDEX = {
  'content-type': 'text/plain; charset=utf-8',
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow',
};

/** 作業ブランチの Cloudflare Pages 配信を Basic 認証で閉じる。本番ブランチと GitHub Pages は対象外。 */
export const onRequest = async (context: {
  request: Request;
  env: WorkGateEnv;
  next: () => Promise<Response>;
}): Promise<Response> => {
  const branch = context.env.CF_PAGES_BRANCH || '';
  const decision = decideWorkGate({
    branch,
    cfPages: context.env.CF_PAGES || '',
    authorization: context.request.headers.get('authorization') || '',
    password: context.env.WORK_SITE_PASSWORD || '',
  });

  if (decision === 'unconfigured') {
    return new Response(
      'この作業用環境はパスワード未設定のため非公開です。Cloudflare Pages の Secret に WORK_SITE_PASSWORD を入れてください。\n',
      { status: 403, headers: NOINDEX },
    );
  }
  if (decision === 'unauthorized') {
    return new Response('作業用環境です。\n', {
      status: 401,
      headers: {
        ...NOINDEX,
        'www-authenticate': 'Basic realm="okoge-log work", charset="UTF-8"',
      },
    });
  }

  const response = await context.next();
  if (!branch || branch === PRODUCTION_BRANCH) return response;
  const headers = new Headers(response.headers);
  headers.set('x-robots-tag', 'noindex, nofollow');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};
