#!/usr/bin/env node
/**
 * Cloudflare R2 への接続確認 (手元の .env を使う。クラウド環境では実行しない)。
 *
 *   npm run r2:check
 *   npm run r2:check -- --origin https://blog.example.com   (確認する Origin を追加。複数指定可)
 *
 * 確認項目:
 *   a. 環境変数 (名前だけを表示。値は表示しない)
 *   b. バケットの一覧取得 (ListObjectsV2)
 *   c. テスト用オブジェクトの PUT → PUBLIC_R2_BASE_URL 経由の GET
 *   d. テスト用オブジェクトの削除
 *   e. CORS: 署名付き PUT のためのプリフライト (OPTIONS) が Origin ごとに通るか
 *
 * 環境変数 (.env / .env.local も読み込む。資格情報はログに出さない):
 *   R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET / PUBLIC_R2_BASE_URL
 *   SITE_URL (任意) 本番ドメインの Origin。未設定なら https://passion.okoge-log.com
 *
 * 終了コード: すべて OK なら 0、1 つでも NG なら 1。
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createR2Client, r2ConfigFromEnv } from './lib/r2-client.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REQUIRED = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'PUBLIC_R2_BASE_URL'];
const ADMIN_ORIGIN = 'http://localhost:4321';
const DEFAULT_SITE_ORIGIN = 'https://passion.okoge-log.com';
const TIMEOUT_MS = 15000;
const PREFIX = '_r2-check';

export const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
};

export function parseArgs(argv) {
  const opts = { origins: [], help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--origin') {
      const v = argv[++i] ?? '';
      if (!originOf(v) || !/^https?:\/\//.test(v)) throw new Error('--origin には http(s):// で始まる URL を指定してください');
      opts.origins.push(originOf(v));
    } else throw new Error(`不明なオプションです: ${a}`);
  }
  return opts;
}

const statusOf = (e) => Number(/HTTP (\d{3})/.exec(e?.message ?? '')?.[1] ?? 0);

/** 失敗した確認ごとに、考えられる原因を返す */
function hintsForList(e) {
  const status = statusOf(e);
  if (status === 403) return ['R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY が違う、またはトークンの権限が不足しています (対象バケットへの「オブジェクト読み取りと書き込み」が必要)', 'API トークンの対象バケットに R2_BUCKET が含まれていない可能性があります'];
  if (status === 404) return ['R2_BUCKET のバケット名が違う可能性があります'];
  if (status === 401) return ['資格情報 (R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY) が無効です'];
  if (status) return [`R2 が HTTP ${status} を返しました。R2_ACCOUNT_ID / R2_BUCKET / 資格情報を確認してください`];
  return ['R2 に接続できませんでした。R2_ACCOUNT_ID (エンドポイントのホスト名) とネットワーク接続を確認してください'];
}

function hintsForPublicGet(status) {
  if (status === 404) return ['PUBLIC_R2_BASE_URL が別のバケットを指している可能性があります', 'バケットの「パブリックアクセス」(r2.dev またはカスタムドメイン) が有効か確認してください'];
  if (status === 403 || status === 401) return ['バケットの公開アクセスが無効、または Cloudflare Access などで保護されている可能性があります'];
  if (status === 0) return ['PUBLIC_R2_BASE_URL のホスト名に接続できませんでした。URL (https://pub-xxxx.r2.dev など) を確認してください'];
  return [`公開 URL が HTTP ${status} を返しました。PUBLIC_R2_BASE_URL を確認してください`];
}

/** プリフライト応答を判定する。戻り値: { ok, problems[] } */
export function judgePreflight(res, origin) {
  const problems = [];
  const h = (name) => res.headers.get(name) ?? '';
  const listHas = (value, token) => value.split(',').map((s) => s.trim().toLowerCase()).some((v) => v === token.toLowerCase() || v === '*');
  if (res.status !== 200 && res.status !== 204) problems.push(`HTTP ${res.status} (CORS ルールに一致しない Origin / メソッドの可能性)`);
  const allowOrigin = h('access-control-allow-origin');
  if (!allowOrigin) problems.push('Access-Control-Allow-Origin がありません');
  else if (allowOrigin !== '*' && allowOrigin !== origin) problems.push(`Access-Control-Allow-Origin が一致しません (${allowOrigin})`);
  const allowMethods = h('access-control-allow-methods');
  if (!listHas(allowMethods, 'PUT')) problems.push(`Access-Control-Allow-Methods に PUT がありません${allowMethods ? ` (${allowMethods})` : ''}`);
  const allowHeaders = h('access-control-allow-headers');
  if (!listHas(allowHeaders, 'content-type')) problems.push(`Access-Control-Allow-Headers に Content-Type がありません${allowHeaders ? ` (${allowHeaders})` : ''}`);
  return { ok: problems.length === 0, problems };
}

/**
 * 本体。通信と出力は deps で差し替え可能 (テストでは実 R2 に接続しない)。
 *   deps.env / deps.fetchImpl / deps.log / deps.now
 * 戻り値: { ok, results: [{ id, ok, title }] }
 */
export async function runR2Check(opts = {}, deps = {}) {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const rawLog = deps.log ?? ((line) => console.log(line));
  const now = deps.now ?? (() => Date.now());
  const results = [];

  const secrets = [env.R2_ACCESS_KEY_ID, env.R2_SECRET_ACCESS_KEY].map((v) => (v ?? '').trim()).filter((v) => v.length >= 4);
  const mask = (text) => secrets.reduce((t, s) => t.split(s).join('***'), String(text));
  const log = (line = '') => rawLog(mask(line));
  const report = (id, ok, title, { problems = [], hints = [] } = {}) => {
    results.push({ id, ok, title });
    log(`${ok ? '[OK]' : '[NG]'} ${id}. ${title}`);
    for (const p of problems) log(`       - ${p}`);
    if (hints.length) {
      log('       考えられる原因:');
      for (const hnt of hints) log(`         ・${hnt}`);
    }
  };
  const timedFetch = (url, init = {}) => fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const finish = () => {
    const ng = results.filter((r) => !r.ok);
    log();
    log(ng.length ? `結果: ${ng.length} 件の確認が失敗しました (${ng.map((r) => r.id).join(', ')})` : '結果: すべての確認に成功しました');
    return { ok: ng.length === 0, results };
  };

  log('R2 接続確認を開始します (資格情報の値は表示しません)');
  log();

  const present = REQUIRED.filter((n) => (env[n] ?? '').trim());
  const missing = REQUIRED.filter((n) => !present.includes(n));
  let config;
  let configError = '';
  if (!missing.length) {
    try {
      config = r2ConfigFromEnv(env);
    } catch (e) {
      configError = e.message;
    }
  }
  const baseUrl = (env.PUBLIC_R2_BASE_URL ?? '').trim().replace(/\/+$/, '');
  if (!missing.length && !configError && !/^https?:\/\/[^/\s]+/.test(baseUrl)) configError = 'PUBLIC_R2_BASE_URL は https://… の形式で指定してください';
  if (missing.length || configError) {
    report('a', false, '環境変数', {
      problems: [missing.length ? `未設定: ${missing.join(', ')}` : configError, `設定済み: ${present.join(', ') || '(なし)'}`],
      hints: ['.env に値を設定してください (.env.example を参照)。値は R2 ダッシュボードの「API トークンの管理」で作成した S3 互換トークンです'],
    });
    log('以降の確認は環境変数が揃うまでスキップします');
    return finish();
  }
  report('a', true, `環境変数が揃っています (${REQUIRED.join(', ')})`);

  const client = createR2Client(config, { fetchImpl: timedFetch });

  try {
    const { keys, truncated } = await client.list({ maxKeys: 5 });
    report('b', true, `バケットの一覧取得 (ListObjectsV2) に成功しました (先頭 ${keys.length} 件を取得${truncated ? '、続きあり' : ''})`);
  } catch (e) {
    report('b', false, 'バケットの一覧取得 (ListObjectsV2)', { problems: [e.message], hints: hintsForList(e) });
  }

  const key = `${PREFIX}/${now()}-${Math.random().toString(36).slice(2, 8)}.txt`;
  const body = `okoge-log r2-check ${new Date(now()).toISOString()}`;
  const publicUrl = `${baseUrl}/${key}`;
  let uploaded = false;
  try {
    await client.put(key, Buffer.from(body), { contentType: 'text/plain; charset=utf-8', cacheControl: 'no-store' });
    uploaded = true;
  } catch (e) {
    report('c', false, `テストオブジェクトの PUT (${key})`, { problems: [e.message], hints: hintsForList(e).map((t) => t.replace('一覧', '書き込み')) });
  }
  if (uploaded) {
    let status = 0;
    let text = '';
    let error = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await timedFetch(publicUrl, { cache: 'no-store' });
        status = res.status;
        text = status === 200 ? await res.text() : '';
        error = '';
      } catch (e) {
        status = 0;
        error = e?.cause?.code || e?.name || 'ネットワークエラー';
      }
      if (status === 200 && text === body) break;
      if (attempt < 2) await new Promise((r) => setTimeout(r, deps.retryDelayMs ?? 1000));
    }
    if (status === 200 && text === body) report('c', true, `テストオブジェクトを PUT し、PUBLIC_R2_BASE_URL 経由で GET できました (${publicUrl})`);
    else if (status === 200) report('c', false, 'PUBLIC_R2_BASE_URL 経由の GET の内容が PUT した内容と一致しません', { hints: ['PUBLIC_R2_BASE_URL が別のバケット・別の配信元 (CDN キャッシュ等) を指している可能性があります'] });
    else report('c', false, `PUT は成功しましたが PUBLIC_R2_BASE_URL 経由で GET できません (${publicUrl})`, { problems: [error ? `接続エラー: ${error}` : `HTTP ${status}`], hints: hintsForPublicGet(status) });

    try {
      await client.delete(key);
      const stillThere = await client.exists(key);
      if (stillThere) report('d', false, 'テストオブジェクトを削除しましたが、まだ存在します', { hints: [`手動で ${key} を削除してください`] });
      else report('d', true, 'テストオブジェクトを削除しました');
    } catch (e) {
      report('d', false, `テストオブジェクトの削除 (${key})`, { problems: [e.message], hints: ['トークンに削除権限が無い可能性があります (「オブジェクト読み取りと書き込み」が必要)', `残ったオブジェクト ${key} は手動で削除してください`] });
    }
  } else {
    log('[--] d. 削除: PUT に失敗したためスキップしました');
  }

  const origins = [...new Set([ADMIN_ORIGIN, originOf(env.SITE_URL ?? '') || DEFAULT_SITE_ORIGIN, ...(opts.origins ?? [])])];
  const target = `${config.endpoint}/${config.bucket}/${PREFIX}/cors-preflight.txt`;
  const corsProblems = [];
  const corsOk = [];
  for (const origin of origins) {
    try {
      const res = await timedFetch(target, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'PUT', 'access-control-request-headers': 'content-type' } });
      const { ok, problems } = judgePreflight(res, origin);
      if (ok) corsOk.push(origin);
      else corsProblems.push(`${origin}: ${problems.join(' / ')}`);
    } catch (e) {
      corsProblems.push(`${origin}: プリフライトを送信できませんでした (${e?.cause?.code || e?.name || 'ネットワークエラー'})`);
    }
  }
  if (!corsProblems.length) report('e', true, `CORS: 署名付き PUT のプリフライトが通りました (${corsOk.join(', ')})`);
  else {
    report('e', false, 'CORS: 署名付き PUT のプリフライト (OPTIONS)', {
      problems: [...corsProblems, ...(corsOk.length ? [`成功した Origin: ${corsOk.join(', ')}`] : [])],
      hints: ['バケットに CORS ポリシーが未設定の可能性があります (R2 > バケット > 設定 > CORS ポリシー。README の「R2 接続確認」に JSON の例があります)', 'AllowedOrigins に管理画面の Origin (開発: http://localhost:4321 / 本番: サイトのドメイン) が含まれているか確認してください', 'AllowedMethods に PUT、AllowedHeaders に Content-Type (または *) が必要です', '設定の反映には数十秒かかることがあります'],
    });
  }
  return finish();
}

function loadDotEnv() {
  for (const f of ['.env.local', '.env']) {
    const p = path.join(REPO_ROOT, f);
    if (existsSync(p)) process.loadEnvFile(p);
  }
}

const HELP = `使い方: npm run r2:check [-- --origin <URL>...]

手元の .env を使って Cloudflare R2 への接続を確認します (一覧取得 / PUT→公開 URL で GET / 削除 / CORS)。
  --origin <URL>  CORS を確認する Origin を追加 (既定: http://localhost:4321 と SITE_URL、未設定なら https://passion.okoge-log.com)
`;

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(HELP);
    } else {
      loadDotEnv();
      const { ok } = await runR2Check(opts);
      process.exitCode = ok ? 0 : 1;
    }
  } catch (e) {
    console.error(e.message);
    process.exitCode = 2;
  }
}
