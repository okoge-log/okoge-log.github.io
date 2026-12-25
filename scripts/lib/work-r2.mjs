/**
 * 作業環境の保存用 JSON を非公開 R2 で読み書きする。
 * S3 互換の鍵が個人用バケットを読めないときは、Wrangler のログインを使う。
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { mapLimit } from './notion-public.mjs';
import { createR2Client, r2ConfigFromEnv } from './r2-client.mjs';
import { WORK_DATA_BUCKET, workDataKey } from './work-data.mjs';

const bucketName = () => (process.env.R2_PRIVATE_BUCKET || WORK_DATA_BUCKET).trim();

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      out += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out }));
  });
}

function wranglerBin() {
  const home = os.homedir();
  const candidates = [
    process.env.WRANGLER_BIN,
    path.join(home, '.npm/_npx/32026684e21afda6/node_modules/wrangler/bin/wrangler.js'),
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) || '';
}

async function wrangler(args) {
  const bin = wranglerBin();
  if (bin) return run(process.execPath, [bin, ...args]);
  return run('npx', ['wrangler', ...args]);
}

function s3Client() {
  try {
    return createR2Client(r2ConfigFromEnv({ ...process.env, R2_BUCKET: bucketName() }));
  } catch {
    return null;
  }
}

let mode = '';
const missingRemote = new Set();
let remoteNamesCache = null;

async function detectMode() {
  if (mode) return mode;
  const client = s3Client();
  if (client) {
    try {
      await client.get(workDataKey('manual-additions.json'));
      mode = 's3';
      return mode;
    } catch (error) {
      if (!/403|AccessDenied|Access Denied/.test(String(error?.message || error))) throw error;
    }
  }
  mode = 'wrangler';
  return mode;
}

/** 作業環境に保存用スナップショットがあるか (1 回だけ遠隔を見る) */
export async function hasWorkDataSnapshot() {
  return Boolean(await getWorkObject('manual-additions.json'));
}

/**
 * 非公開 R2 にある work-data/* のファイル名。
 * S3 互換 API で一覧できるときだけ返す。Wrangler 経由のときは null（呼び出し側は並列 get にフォールバック）。
 */
export async function listWorkDataRemoteNames() {
  if (remoteNamesCache) return remoteNamesCache;
  if ((await detectMode()) !== 's3') return null;
  const client = s3Client();
  const names = [];
  let token = '';
  do {
    const page = await client.list({ prefix: 'work-data/', maxKeys: 200, continuationToken: token });
    for (const key of page.keys) {
      const name = key.startsWith('work-data/') ? key.slice('work-data/'.length) : key;
      if (name) names.push(name);
    }
    token = page.truncated ? page.nextToken : '';
  } while (token);
  remoteNamesCache = names;
  for (const name of names) missingRemote.delete(name);
  return names;
}

const tmpNameOf = (name) => String(name || '').replace(/[^A-Za-z0-9._-]+/g, '_');

export async function getWorkKey(key, label = key) {
  if (missingRemote.has(key)) return null;
  if ((await detectMode()) === 's3') {
    const body = await s3Client().get(key);
    if (!body) missingRemote.add(key);
    return body;
  }
  const file = path.join(os.tmpdir(), `okoge-work-${tmpNameOf(label)}`);
  const result = await wrangler(['r2', 'object', 'get', `${bucketName()}/${key}`, '--file', file, '--remote']);
  if (result.code === 0) return fs.readFile(file);
  if (/specified key does not exist|404|Not Found|does not exist/i.test(result.out)) {
    missingRemote.add(key);
    return null;
  }
  throw new Error(`作業データの取得に失敗しました (${label})`);
}

export async function putWorkKey(key, body, contentType = 'application/json; charset=utf-8', label = key) {
  if ((await detectMode()) === 's3') {
    await s3Client().put(key, body, { contentType, cacheControl: 'no-store' });
    return;
  }
  const file = path.join(os.tmpdir(), `okoge-work-put-${tmpNameOf(label)}`);
  await fs.writeFile(file, body);
  const result = await wrangler([
    'r2',
    'object',
    'put',
    `${bucketName()}/${key}`,
    '--file',
    file,
    '--content-type',
    contentType,
    '--cache-control',
    'no-store',
    '--remote',
  ]);
  if (result.code !== 0) throw new Error(`作業データのアップロードに失敗しました (${label})`);
}

export async function getWorkObject(name) {
  return getWorkKey(workDataKey(name), name);
}

export async function putWorkObject(name, body) {
  return putWorkKey(workDataKey(name), body, 'application/json; charset=utf-8', name);
}
