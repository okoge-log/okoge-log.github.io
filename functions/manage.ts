import {
  DEFAULT_BRANCH,
  DEFAULT_REPO,
  MAINTENANCE_PATH,
  decideAdminGate,
  decodeGitContent,
  encodeGitContent,
  parseMaintenanceForm,
  renderMaintenanceJson,
  renderManageHtml,
} from '../scripts/admin-maintenance.mjs';

interface AdminEnv {
  WORK_SITE_PASSWORD?: string;
  ADMIN_GITHUB_TOKEN?: string;
  ADMIN_GIT_BRANCH?: string;
  ADMIN_GITHUB_REPO?: string;
}

const NOINDEX = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow',
};

function githubHeaders(token: string) {
  return {
    authorization: `Bearer ${token}`,
    accept: 'application/vnd.github+json',
    'user-agent': 'okoge-log-admin',
    'x-github-api-version': '2022-11-28',
  };
}

async function readFile(token: string, repo: string, branch: string) {
  const response = await fetch(
    `https://api.github.com/repos/${repo}/contents/${MAINTENANCE_PATH}?ref=${encodeURIComponent(branch)}`,
    { headers: githubHeaders(token) },
  );
  if (!response.ok) throw new Error(`読み取りに失敗しました (${response.status})`);
  const body = (await response.json()) as { content?: string; sha?: string };
  const json = JSON.parse(decodeGitContent(body.content || '')) as {
    enabled?: boolean;
    title?: string;
    message?: string;
  };
  return { sha: String(body.sha || ''), json };
}

async function writeFile(token: string, repo: string, branch: string, sha: string, text: string) {
  const response = await fetch(`https://api.github.com/repos/${repo}/contents/${MAINTENANCE_PATH}`, {
    method: 'PUT',
    headers: { ...githubHeaders(token), 'content-type': 'application/json' },
    body: JSON.stringify({
      message: '管理サーバから公開サイトのメンテナンス設定を切り替える。',
      content: encodeGitContent(text),
      sha,
      branch,
    }),
  });
  if (!response.ok) throw new Error(`保存に失敗しました (${response.status})`);
}

function page(html: string, status = 200) {
  return new Response(html, { status, headers: NOINDEX });
}

export const onRequest = async (context: { request: Request; env: AdminEnv }): Promise<Response> => {
  const gate = decideAdminGate({
    authorization: context.request.headers.get('authorization') || '',
    password: context.env.WORK_SITE_PASSWORD || '',
  });
  if (gate === 'unconfigured') {
    return new Response('WORK_SITE_PASSWORD が未設定です。\n', {
      status: 403,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' },
    });
  }
  if (gate === 'unauthorized') {
    return new Response('管理サーバです。\n', {
      status: 401,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'no-store',
        'x-robots-tag': 'noindex, nofollow',
        'www-authenticate': 'Basic realm="okoge-log admin", charset="UTF-8"',
      },
    });
  }

  const token = context.env.ADMIN_GITHUB_TOKEN || '';
  const repo = context.env.ADMIN_GITHUB_REPO || DEFAULT_REPO;
  const branch = context.env.ADMIN_GIT_BRANCH || DEFAULT_BRANCH;
  const empty = { enabled: true, title: 'メンテナンス中', message: 'ただいま準備中です。公開までお待ちください。' };

  if (!token) return page(renderManageHtml({ ...empty, tokenReady: false }), 503);

  try {
    const current = await readFile(token, repo, branch);
    if (context.request.method === 'POST') {
      const parsed = parseMaintenanceForm(await context.request.formData());
      if (parsed.errors.length) {
        return page(renderManageHtml({ ...parsed, tokenReady: true }), 400);
      }
      await writeFile(token, repo, branch, current.sha, renderMaintenanceJson(current.json, parsed));
      return page(renderManageHtml({ ...parsed, saved: true, tokenReady: true }));
    }
    return page(
      renderManageHtml({
        enabled: Boolean(current.json.enabled),
        title: String(current.json.title || empty.title),
        message: String(current.json.message || empty.message),
        tokenReady: true,
      }),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : '失敗しました。';
    return page(renderManageHtml({ ...empty, errors: [message], tokenReady: true }), 502);
  }
};
