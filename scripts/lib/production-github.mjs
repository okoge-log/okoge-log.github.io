/** 作業データの JSON だけを production に載せ、公開ビルドを main から作り直す。 */

const API = 'https://api.github.com';
export const PRODUCTION_BRANCH = 'production';
export const DEPLOY_WORKFLOW = 'deploy.yml';
export const DEPLOY_REF = 'main';

function headers(token) {
  return {
    authorization: `Bearer ${token}`,
    accept: 'application/vnd.github+json',
    'user-agent': 'okoge-log-admin',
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
  return { ok: response.ok, status: response.status, data };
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

export function decodeGitContent(b64) {
  const binary = atob(String(b64 || '').replace(/\s/g, ''));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * @param {string} token
 * @param {string} repo
 * @param {string} branch
 * @param {string} filePath
 */
export async function readRepoFile(token, repo, branch, filePath) {
  const result = await github(
    token,
    'GET',
    `/repos/${repo}/contents/${filePath}?ref=${encodeURIComponent(branch)}`,
  );
  if (result.status === 404) return null;
  if (!result.ok) {
    throw new Error(`GitHub の ${filePath} (${branch}) を読めませんでした (${result.data?.message || result.status})`);
  }
  if (result.data?.encoding === 'base64' && result.data.content) return decodeGitContent(result.data.content);
  const sha = String(result.data?.sha || '');
  if (!sha) return String(result.data?.content || '');
  const blob = await github(token, 'GET', `/repos/${repo}/git/blobs/${sha}`);
  if (!blob.ok) throw new Error(`GitHub の ${filePath} (${branch}) を読めませんでした (${blob.data?.message || blob.status})`);
  if (blob.data?.encoding === 'base64') return decodeGitContent(blob.data.content || '');
  return String(blob.data?.content || '');
}

/**
 * @param {{ token: string, repo: string, files: { path: string, text: string }[], message?: string }} input
 */
export async function commitProductionDataFiles(input) {
  const token = String(input.token || '').trim();
  if (!token) return { ok: false, skipped: true, reason: 'no_token' };
  const repo = input.repo || 'okoge-log/okoge-log.github.io';
  const files = input.files || [];
  if (!files.length) return { ok: true, skipped: true };

  const ref = await github(token, 'GET', `/repos/${repo}/git/ref/heads/${PRODUCTION_BRANCH}`);
  if (!ref.ok) throw new Error(`production の先頭を読めませんでした (${ref.data?.message || ref.status})`);
  const head = ref.data.object.sha;
  const commit = await github(token, 'GET', `/repos/${repo}/git/commits/${head}`);
  if (!commit.ok) throw new Error(`production のコミットを読めませんでした (${commit.data?.message || commit.status})`);

  const tree = [];
  for (const file of files) {
    const blob = await github(token, 'POST', `/repos/${repo}/git/blobs`, {
      content: encodeBase64(file.text),
      encoding: 'base64',
    });
    if (!blob.ok) throw new Error(`${file.path} のアップロードに失敗しました (${blob.data?.message || blob.status})`);
    tree.push({ path: file.path, mode: '100644', type: 'blob', sha: blob.data.sha });
  }
  const createdTree = await github(token, 'POST', `/repos/${repo}/git/trees`, {
    base_tree: commit.data.tree.sha,
    tree,
  });
  if (!createdTree.ok) throw new Error(`production のツリー作成に失敗しました (${createdTree.data?.message || createdTree.status})`);
  if (createdTree.data.sha === commit.data.tree.sha) {
    return { ok: true, skipped: true, sha: head, branch: PRODUCTION_BRANCH };
  }
  const created = await github(token, 'POST', `/repos/${repo}/git/commits`, {
    message: input.message || '作業環境のデータを公開ブランチへ反映する。',
    tree: createdTree.data.sha,
    parents: [head],
  });
  if (!created.ok) throw new Error(`production へのコミットに失敗しました (${created.data?.message || created.status})`);
  const updated = await github(token, 'PATCH', `/repos/${repo}/git/refs/heads/${PRODUCTION_BRANCH}`, {
    sha: created.data.sha,
  });
  if (!updated.ok) throw new Error(`production の更新に失敗しました (${updated.data?.message || updated.status})`);
  return { ok: true, sha: created.data.sha, branch: PRODUCTION_BRANCH };
}

/**
 * @param {string} token
 * @param {string} repo
 */
export async function dispatchProductionDeploy(token, repo) {
  const result = await github(token, 'POST', `/repos/${repo}/actions/workflows/${DEPLOY_WORKFLOW}/dispatches`, {
    ref: DEPLOY_REF,
  });
  if (result.status === 204) return { ok: true };
  if (result.status === 403 || result.status === 404) {
    return {
      ok: false,
      reason: 'dispatch',
      message: '公開ビルドを自動では開始できませんでした。Actions の Deploy to GitHub Pages を main から実行してください。',
    };
  }
  throw new Error(`公開ビルドの開始に失敗しました (${result.data?.message || result.status})`);
}
