#!/usr/bin/env node
/**
 * 個人用画像が「リポジトリ・dist・公開JSON」に混入していないことを検査します。
 *   npm run build && npm run verify:private
 * 失敗時は終了コード 1。CI の公開デプロイ前にも実行できます。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

const DIST = process.env.DIST_DIR || 'dist';
const PRIVATE_INDEX_DIR = 'src/data/private';
const IMAGE_OUT = 'image-out';
const TEXT_EXT = new Set(['.html', '.js', '.mjs', '.css', '.json', '.xml', '.txt', '.svg', '.map', '.webmanifest']);
const IMAGE_EXT = new Set(['.webp', '.png', '.jpg', '.jpeg', '.gif', '.avif']);

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok, detail });

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

const tracked = execFileSync('git', ['ls-files', '-z']).toString().split('\0').filter(Boolean);

// 1) git 管理下に個人用データ・画像出力が無い
const trackedPrivate = tracked.filter((f) => f.startsWith(`${PRIVATE_INDEX_DIR}/`) || f.startsWith(`${IMAGE_OUT}/`) || /\.private\.json$/.test(f));
check('git 管理下に src/data/private・image-out・*.private.json が無い', trackedPrivate.length === 0, trackedPrivate.slice(0, 5).join(', '));

// 2) git 管理下の画像は public/ 配下のみ (サイト用アイコン等) で、巨大なファイルが無い
const trackedImages = tracked.filter((f) => IMAGE_EXT.has(extname(f).toLowerCase()));
const strayImages = trackedImages.filter((f) => !f.startsWith('public/'));
const bigImages = trackedImages.filter((f) => statSync(f).size > 300 * 1024);
check('git 管理下の画像が public/ 以外に無い', strayImages.length === 0, strayImages.slice(0, 5).join(', '));
check('git 管理下に 300KB を超える画像が無い', bigImages.length === 0, bigImages.slice(0, 5).join(', '));

// 3) 個人用の相対パス索引から禁止文字列を集める
const privatePaths = new Set();
const privateFolders = new Set();
for (const f of walk(PRIVATE_INDEX_DIR).filter((p) => p.endsWith('.images.json'))) {
  const json = JSON.parse(readFileSync(f, 'utf8'));
  for (const byRow of Object.values(json))
    for (const path of Object.values(byRow)) {
      privatePaths.add(path);
      privateFolders.add(path.split('/')[0]);
    }
}
const hasIndex = privatePaths.size > 0;

// 4) 個人用ベースURL (環境変数 / .env 系) を集める
const baseUrls = new Set();
const addUrl = (v) => v && v.trim().length > 8 && baseUrls.add(v.trim().replace(/\/+$/, ''));
addUrl(process.env.PUBLIC_R2_PRIVATE_BASE_URL);
for (const f of ['.env', '.env.local', '.env.production', '.env.production.local']) {
  if (!existsSync(f)) continue;
  const m = readFileSync(f, 'utf8').match(/^PUBLIC_R2_PRIVATE_BASE_URL\s*=\s*(.+)$/m);
  if (m) addUrl(m[1].replace(/^["']|["']$/g, ''));
}

if (!existsSync(DIST)) {
  check('dist が存在する (先に npm run build)', false);
} else {
  const files = walk(DIST);
  const textFiles = files.filter((p) => TEXT_EXT.has(extname(p).toLowerCase()));

  // 5) dist に個人用画像の実体 (同一ハッシュ) が無い
  const privateHashes = new Map();
  for (const f of walk(join(IMAGE_OUT, 'private')).filter((p) => IMAGE_EXT.has(extname(p).toLowerCase()))) privateHashes.set(sha(f), f);
  const distImages = files.filter((p) => IMAGE_EXT.has(extname(p).toLowerCase()));
  const leakedBodies = distImages.filter((p) => privateHashes.has(sha(p)));
  check(`dist に個人用画像の実体が無い (dist内の画像 ${distImages.length} 枚 / 照合対象の個人用画像 ${privateHashes.size} 枚)`, leakedBodies.length === 0, leakedBodies.slice(0, 5).join(', '));

  // 6) dist のテキストに個人用パス・ベースURLが無い
  const pathRe = /[0-9a-f]{24}\/\d+\.webp/g;
  const leakedPaths = [];
  const leakedUrls = [];
  const privatePrefixed = [];
  for (const f of textFiles) {
    const body = readFileSync(f, 'utf8');
    for (const m of body.matchAll(pathRe)) if (privateFolders.has(m[0].split('/')[0])) leakedPaths.push(`${f}: ${m[0]}`);
    for (const u of baseUrls) if (body.includes(u)) leakedUrls.push(`${f}: (個人用ベースURL)`);
    if (f.startsWith(`${DIST}/data/`) && /["']private\//.test(body)) privatePrefixed.push(f);
  }
  check(
    hasIndex ? `dist のテキストに個人用パスが無い (索引 ${privatePaths.size} 件と照合)` : 'dist のテキストに個人用パスが無い (個人用索引なし = 公開ビルド相当。索引のある環境でも再実行してください)',
    leakedPaths.length === 0,
    leakedPaths.slice(0, 5).join('\n'),
  );
  check(
    baseUrls.size > 0 ? 'dist に PUBLIC_R2_PRIVATE_BASE_URL の値が無い' : 'PUBLIC_R2_PRIVATE_BASE_URL は未設定 (公開ビルドとして正しい状態)',
    leakedUrls.length === 0,
    leakedUrls.slice(0, 5).join('\n'),
  );
  check('公開JSON (dist/data/*.json) に private/ から始まるパスが無い', privatePrefixed.length === 0, privatePrefixed.join(', '));

  // 7) 公開 JSON が API 想定の形で、個人用の画像パスを含まない (publicImages だけ)
  const badJson = [];
  for (const f of files.filter((p) => p.startsWith(`${DIST}/data/`) && p.endsWith('.json'))) {
    const body = readFileSync(f, 'utf8');
    if (/"privateImages"|"imagePaths"|"privatePath"/.test(body)) badJson.push(f);
  }
  check('公開JSONに個人用画像のキー (privateImages 等) が無い', badJson.length === 0, badJson.join(', '));
}

let failed = 0;
for (const r of results) {
  console.log(`${r.ok ? 'OK  ' : 'NG  '} ${r.name}${r.ok || !r.detail ? '' : `\n     ${r.detail.split('\n').join('\n     ')}`}`);
  if (!r.ok) failed++;
}
console.log(failed === 0 ? '\n結果: すべて合格' : `\n結果: ${failed} 件が不合格`);
process.exit(failed === 0 ? 0 : 1);
