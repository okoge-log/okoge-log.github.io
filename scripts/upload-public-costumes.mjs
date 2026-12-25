#!/usr/bin/env node
/**
 * image-out/public/<db>/ の WebP を、公開 R2 バケットの同じキーへ上げる。
 * 個人用フォルダは送らない。キーは <db>/<行ID>/<連番>.webp（本番の publicImages と同じ）。
 *
 *   npm run images:costumes:upload
 *   npm run images:documents:upload
 *
 * 環境変数は npm run img と同じ (R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET)。
 * 既に同じキーがあるファイルはスキップする。上書きは --force。
 */
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createR2Client, r2ConfigFromEnv } from './lib/r2-client.mjs';
import { IMAGE_OUT_DIR } from './lib/page-images.mjs';
import { mapLimit } from './lib/notion-public.mjs';
import { parseArgs } from './lib/notion-import.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE_CONTROL = 'public, max-age=86400';

const { option, flag } = parseArgs();
const DB = option('--db', 'costumes');
if (!/^[a-z0-9-]+$/.test(DB)) throw new Error('--db は小文字・数字・ハイフンだけにしてください');
const KEY_RE = new RegExp(`^${DB}/[0-9a-f]{12}/\\d+\\.webp$`);
const DRY = flag('--dry-run');
const FORCE = flag('--force');
const CONCURRENCY = Math.max(1, Number(option('--concurrency', '8')) || 8);
const LOCAL = path.resolve(option('--dir', path.join(IMAGE_OUT_DIR, 'public', DB)));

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

async function existingKeys(client) {
  const found = new Set();
  let token = '';
  for (let page = 0; page < 100; page++) {
    const res = await client.list({ prefix: `${DB}/`, maxKeys: 1000, continuationToken: token });
    for (const key of res.keys) found.add(key);
    if (!res.truncated || !res.nextToken) break;
    token = res.nextToken;
  }
  return found;
}

async function main() {
  loadDotEnv();
  const root = path.resolve(LOCAL);
  const files = (await walkWebp(root)).sort();
  const planned = [];
  for (const abs of files) {
    const key = path.relative(path.dirname(root), abs).split(path.sep).join('/');
    if (!KEY_RE.test(key)) throw new Error(`公開用衣装以外のパスは上げません: ${key}`);
    planned.push({ abs, key });
  }
  console.log(`対象 ${planned.length} 枚 (${root})`);
  if (DRY) {
    console.log('[dry-run] 通信しません');
    return;
  }

  const client = createR2Client(r2ConfigFromEnv(process.env));
  const have = FORCE ? new Set() : await existingKeys(client);
  const todo = planned.filter((item) => !have.has(item.key));
  console.log(`R2 に既存 ${have.size} / 今回アップロード ${todo.length} / スキップ ${planned.length - todo.length}`);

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
