#!/usr/bin/env node
/**
 * 公開サイトの表示を切り替えて、production ブランチをビルドする。
 * dev の未反映の変更は出ない。
 *
 *   npm run site:status
 *   npm run site:preview        # 中身を出す。確認後は site:maintenance
 *   npm run site:maintenance    # メンテナンス画面に戻す
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WORKFLOW = 'deploy.yml';
const REF = 'main';

export function parseRepoSlug(remoteUrl) {
  const text = String(remoteUrl).trim();
  const match = text.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?$/);
  if (!match) throw new Error(`origin が GitHub ではありません: ${text}`);
  return `${match[1]}/${match[2]}`;
}

export function plan(command) {
  if (command === 'status') return { dispatch: false, maintenance: null };
  if (command === 'preview') return { dispatch: true, maintenance: '公開する' };
  if (command === 'maintenance') return { dispatch: true, maintenance: 'メンテナンスにする' };
  throw new Error('使い方: status | preview | maintenance');
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  const command = process.argv[2];
  let planned;
  try {
    planned = plan(command);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  await run(planned);
}

function repoSlug() {
  const remote = spawnSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' });
  if (remote.status !== 0) throw new Error('git remote get-url origin に失敗しました');
  return parseRepoSlug(remote.stdout);
}

function token() {
  const fromEnv = (process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '').trim();
  if (fromEnv) return fromEnv;
  const filled = spawnSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n',
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  const password = filled.stdout?.match(/^password=(.*)$/m)?.[1]?.trim();
  if (filled.status === 0 && password) return password;
  throw new Error('GitHub の認証がありません。GH_TOKEN を設定するか、git の GitHub 認証を済ませてください');
}

async function api(slug, auth, method, apiPath, body) {
  const response = await fetch(`https://api.github.com/repos/${slug}${apiPath}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${auth}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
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
  return { status: response.status, data };
}

function fail(action, result) {
  const message = result.data?.message || '';
  if (result.status === 403) {
    throw new Error(
      `${action}に失敗しました。Git に保存されているトークンでは GitHub Actions を操作できません。Actions の権限がある GH_TOKEN を渡すか、次の画面から「Deploy to GitHub Pages」を手動実行してください。\nhttps://github.com/okoge-log/okoge-log.github.io/actions/workflows/deploy.yml`,
    );
  }
  throw new Error(`${action}に失敗しました (${result.status}): ${message}`);
}

async function readMaintenanceFile(slug, auth) {
  const result = await api(slug, auth, 'GET', '/contents/src/data/maintenance.json?ref=production');
  if (result.status !== 200) return null;
  const json = JSON.parse(Buffer.from(result.data.content, 'base64').toString('utf8'));
  return Boolean(json.enabled);
}

async function dispatch(slug, auth, maintenance) {
  const started = new Date();
  const result = await api(slug, auth, 'POST', `/actions/workflows/${WORKFLOW}/dispatches`, {
    ref: REF,
    inputs: { maintenance },
  });
  if (result.status !== 204) fail('デプロイの開始', result);
  const run = await waitForRun(slug, auth, started);
  console.log(run.html_url);
  if (run.conclusion !== 'success') throw new Error(`デプロイが失敗しました (${run.conclusion})`);
}

async function waitForRun(slug, auth, started) {
  const since = started.getTime() - 15_000;
  for (let i = 0; i < 90; i++) {
    const result = await api(slug, auth, 'GET', `/actions/workflows/${WORKFLOW}/runs?per_page=5`);
    if (result.status !== 200) fail('実行一覧の取得', result);
    const run = (result.data.workflow_runs || []).find((item) => new Date(item.created_at).getTime() >= since);
    if (run?.status === 'completed') return run;
    if (run) console.log(`デプロイ中: ${run.status}`);
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
  throw new Error('デプロイの完了を確認できませんでした');
}

async function run(planned) {
  const slug = repoSlug();
  const auth = token();
  const fileEnabled = await readMaintenanceFile(slug, auth);
  console.log(`maintenance.json: ${fileEnabled == null ? '不明' : fileEnabled ? 'on' : 'off'}`);
  if (!planned.dispatch) return;
  console.log(planned.maintenance === '公開する' ? '公開サイトの中身を出します。' : '公開サイトをメンテナンス画面に戻します。');
  if (planned.maintenance === '公開する') {
    console.log('確認が終わったら npm run site:maintenance を実行してください。');
  }
  await dispatch(slug, auth, planned.maintenance);
}
