#!/usr/bin/env node
/**
 * image-out/private/ の WebP を個人用 R2 バケットへ上げる。
 * 公開バケット (R2_BUCKET) には送らない。
 *
 *   node scripts/upload-private-images.mjs
 *   node scripts/upload-private-images.mjs --dry-run
 *
 * 認証は R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY。
 * 送り先は R2_PRIVATE_BUCKET、無ければ okoge-private。
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createR2Client, r2ConfigFromEnv } from './lib/r2-client.mjs';
import { IMAGE_OUT_DIR } from './lib/page-images.mjs';
import { mapLimit } from './lib/notion-public.mjs';
import { parseArgs } from './lib/notion-import.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_BUCKETS = new Set(['okoge-blog-images', 'okoge-public']);
const CACHE_CONTROL = 'private, max-age=86400';

const { option, flag } = parseArgs();
const DRY = flag('--dry-run');
const FORCE = flag('--force');
const CONCURRENCY = Math.max(1, Number(option('--concurrency', '8')) || 8);
const LOCAL = path.resolve(option('--dir', path.join(IMAGE_OUT_DIR, 'private')));

function loadDotEnv() {
  for (const f of ['.env.local', '.env']) {
    const p = path.join(REPO_ROOT, f);
    if (existsSync(p)) process.loadEnvFile(p);
  }
}

async function walkWebp(dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const ent of entries) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...(await walkWebp(abs)));
    else if (ent.isFile() && ent.name.endsWith('.webp')) out.push(abs);
  }
  return out;
}

const STATE_FILE = path.join(IMAGE_OUT_DIR, 'state.private-upload.json');

function wranglerBin() {
  const home = os.homedir();
  const candidates = [
    process.env.WRANGLER_BIN,
    path.join(home, '.npm/_npx/32026684e21afda6/node_modules/wrangler/bin/wrangler.js'),
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) || '';
}

function runWrangler(args) {
  const bin = wranglerBin();
  if (!bin) return Promise.reject(new Error('wrangler が見つかりません'));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bin, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    child.stderr.on('data', (b) => {
      err += b.toString();
    });
    child.stdout.on('data', (b) => {
      err += b.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim().slice(-300) || `wrangler exit ${code}`))));
  });
}

async function uploadWithWrangler(bucket, planned) {
  let state = { keys: [] };
  try {
    state = JSON.parse(await fs.readFile(STATE_FILE, 'utf8'));
  } catch {
    /* 初回 */
  }
  const doneKeys = new Set(state.keys || []);
  const todo = planned.filter((item) => !doneKeys.has(item.key));
  console.log(`Wrangler で ${bucket} へ送ります。済 ${doneKeys.size} / 残り ${todo.length}`);
  let done = 0;
  let failed = 0;
  let writing = Promise.resolve();
  await mapLimit(todo, 4, async (item) => {
    try {
      await runWrangler([
        'r2',
        'object',
        'put',
        `${bucket}/${item.key}`,
        '--file',
        item.abs,
        '--content-type',
        'image/webp',
        '--cache-control',
        CACHE_CONTROL,
        '--remote',
      ]);
      doneKeys.add(item.key);
      if (doneKeys.size % 20 === 0) {
        writing = writing.then(() => fs.writeFile(STATE_FILE, JSON.stringify({ keys: [...doneKeys] })));
        await writing;
      }
    } catch (err) {
      failed++;
      console.error(`エラー: ${item.key}: ${String(err.message || err).slice(0, 180)}`);
    }
    done++;
    if (done % 20 === 0 || done === todo.length) console.error(`送信 ${done}/${todo.length} (失敗 ${failed})`);
  });
  await writing;
  await fs.writeFile(STATE_FILE, JSON.stringify({ keys: [...doneKeys] }));
  console.log(`完了: アップロード ${todo.length - failed} 枚 / 失敗 ${failed}`);
  if (failed > 0) process.exitCode = 1;
}

async function existingKeys(client) {
  const found = new Set();
  let token = '';
  for (let page = 0; page < 200; page++) {
    const res = await client.list({ prefix: '', maxKeys: 1000, continuationToken: token });
    for (const key of res.keys) found.add(key);
    if (!res.truncated || !res.nextToken) break;
    token = res.nextToken;
  }
  return found;
}

async function main() {
  loadDotEnv();
  const bucket = (process.env.R2_PRIVATE_BUCKET || 'okoge-private').trim();
  if (PUBLIC_BUCKETS.has(bucket) || bucket === (process.env.R2_BUCKET || '').trim()) {
    throw new Error(`個人用画像は公開バケット ${bucket} には上げません`);
  }
  const files = (await walkWebp(LOCAL)).sort();
  const planned = files.map((abs) => ({
    abs,
    key: path.relative(LOCAL, abs).split(path.sep).join('/'),
  }));
  console.log(`対象 ${planned.length} 枚 → ${bucket}`);
  if (DRY) {
    console.log('[dry-run] 通信しません');
    return;
  }
  const client = createR2Client(r2ConfigFromEnv({ ...process.env, R2_BUCKET: bucket }));
  let have;
  try {
    have = FORCE ? new Set() : await existingKeys(client);
  } catch (err) {
    if (!/403|AccessDenied|Access Denied/.test(String(err.message || err))) throw err;
    console.log('この鍵では個人用バケットを一覧できないため、Wrangler のログインで送ります');
    await uploadWithWrangler(bucket, planned);
    return;
  }
  const todo = planned.filter((item) => !have.has(item.key));
  console.log(`既存 ${have.size} / 今回 ${todo.length} / スキップ ${planned.length - todo.length}`);
  let done = 0;
  let failed = 0;
  let bytes = 0;
  await mapLimit(todo, CONCURRENCY, async (item) => {
    try {
      const body = await fs.readFile(item.abs);
      await client.put(item.key, body, { contentType: 'image/webp', cacheControl: CACHE_CONTROL });
      bytes += body.length;
    } catch (err) {
      failed++;
      console.error(`エラー: ${item.key}: ${err.message || err}`);
    }
    done++;
    if (done % 200 === 0 || done === todo.length) {
      console.error(`送信 ${done}/${todo.length} (失敗 ${failed} / ${(bytes / (1024 * 1024)).toFixed(1)} MiB)`);
    }
  });
  console.log(`完了: アップロード ${todo.length - failed} 枚 / 失敗 ${failed} / ${(bytes / (1024 * 1024)).toFixed(1)} MiB`);
  if (failed > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
