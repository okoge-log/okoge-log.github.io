/** 作業環境の保存内容を GitHub の dev へ 1 コミットで載せる。production は更新しない。 */

const API = 'https://api.github.com';

function headers(token) {
  return {
    authorization: `Bearer ${token}`,
    accept: 'application/vnd.github+json',
    'user-agent': 'okoge-log-work',
    'x-github-api-version': '2022-11-28',
  };
}

async function github(token, method, url, body) {
  const response = await fetch(`${API}${url}`, {
    method,
    headers: { ...headers(token), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text.slice(0, 200) };
    }
  }
  if (!response.ok) {
    const message = data?.message || `HTTP ${response.status}`;
    throw new Error(`GitHub ${method} ${url} に失敗しました (${message})`);
  }
  return data;
}

function encodeBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * @param {{ token: string, repo: string, branch: string, files: { path: string, text: string }[], message: string }} input
 */
export async function commitWorkFiles(input) {
  const token = String(input.token || '').trim();
  if (!token) return { ok: false, skipped: true, reason: 'no_token' };
  const repo = input.repo || 'okoge-log/okoge-log.github.io';
  const branch = input.branch || 'dev';
  if (branch !== 'dev') throw new Error('作業環境の保存先は dev だけです');
  const files = input.files || [];
  if (!files.length) return { ok: true, skipped: true };

  const ref = await github(token, 'GET', `/repos/${repo}/git/ref/heads/${branch}`);
  const head = ref.object.sha;
  const commit = await github(token, 'GET', `/repos/${repo}/git/commits/${head}`);
  const tree = [];
  for (const file of files) {
    const blob = await github(token, 'POST', `/repos/${repo}/git/blobs`, {
      content: encodeBase64(file.text),
      encoding: 'base64',
    });
    tree.push({ path: file.path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  const createdTree = await github(token, 'POST', `/repos/${repo}/git/trees`, {
    base_tree: commit.tree.sha,
    tree,
  });
  const created = await github(token, 'POST', `/repos/${repo}/git/commits`, {
    message: input.message || '作業環境の手動編集を保存する。',
    tree: createdTree.sha,
    parents: [head],
  });
  await github(token, 'PATCH', `/repos/${repo}/git/refs/heads/${branch}`, { sha: created.sha });
  return { ok: true, sha: created.sha, branch };
}
