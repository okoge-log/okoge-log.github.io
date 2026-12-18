/**
 * Notion のデータベース行ページ (本文) に貼られた画像ブロックの収集と、公開範囲つきの画像出力 (R2 アップロード用)。
 * 衣装・資料・カード・漫画・ストーリーなど「行ページの本文に画像が並ぶ」DBで共通利用する。
 *
 * 画像そのものはリポジトリにコミットしない。出力先 (既定 image-out/。.gitignore 済み) は設定で変えられる:
 *   --out <dir>  または  環境変数 IMAGE_OUT_DIR=<dir>   (例: ~/private-images。リポジトリの外を推奨)
 *   <out>/public/<相対パス>      公開用 R2 バケットへアップロードするファイル
 *   <out>/private/<相対パス>     個人用 R2 バケット (Cloudflare Access で保護) へアップロードするファイル
 *   <out>/manifest.<db>.public.json / manifest.<db>.private.json   アップロード用の一覧
 *   <out>/.private-salt          個人用パスを推測されにくくする鍵 (失うと個人用パスが変わる。バックアップ推奨)
 *   <out>/report.<db>.json       取り込みレポート (画像の枚数など。公開しない)
 * 出力先がリポジトリ内で .gitignore されていない (または public/ src/ docs/ dist/ 配下) の場合は、安全のため中断する。
 */

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { REPO_ROOT } from './notion-import.mjs';
import { createImageSaver, getVal, mapLimit, sleep } from './notion-public.mjs';

const expandHome = (p) => (p === '~' ? os.homedir() : p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p);

function argOut(argv) {
  const a = argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--out') return a[i + 1] || '';
    if (a[i].startsWith('--out=')) return a[i].slice('--out='.length);
  }
  return '';
}

/** 個人用画像の出力先がリポジトリを汚さない場所かを検査する。問題があれば理由を返す (問題なしは '') */
export function outDirProblem(dir, { repoRoot = REPO_ROOT } = {}) {
  const rel = path.relative(repoRoot, dir);
  if (rel === '') return 'リポジトリのルート自体は指定できません';
  if (rel.startsWith('..') || path.isAbsolute(rel)) return '';
  const top = rel.split(path.sep)[0];
  if (['public', 'src', 'docs', 'dist', 'scripts', '.github', 'node_modules'].includes(top)) {
    return `リポジトリ内の ${top}/ 配下は公開物・ソースに混ざるため指定できません`;
  }
  try {
    execFileSync('git', ['check-ignore', '-q', '--', path.join(rel, '.private-salt')], { cwd: repoRoot, stdio: 'ignore' });
    return '';
  } catch {
    return 'リポジトリ内で .gitignore されていません (git add で個人用画像が入る恐れ)。.gitignore に追加するか、リポジトリ外 (例: ~/private-images) を指定してください';
  }
}

/** 出力先: --out > 環境変数 IMAGE_OUT_DIR > 既定 (<repo>/image-out)。~ は展開し、相対パスは実行ディレクトリ基準 */
export function resolveImageOutDir({ argv = process.argv, env = process.env } = {}) {
  const given = expandHome((argOut(argv) || env.IMAGE_OUT_DIR || '').trim());
  const dir = given ? path.resolve(given) : path.join(REPO_ROOT, 'image-out');
  return { dir, explicit: Boolean(given), problem: outDirProblem(dir) };
}

export const IMAGE_OUT_DIR = (() => {
  const { dir, problem } = resolveImageOutDir();
  if (problem) {
    console.error(`個人用画像の出力先 (${dir}) は使えません: ${problem}`);
    process.exit(1);
  }
  return dir;
})();

export const PRIVATE_DATA_DIR = path.join(REPO_ROOT, 'src', 'data', 'private');
export const VISIBILITY_FILE = path.join(REPO_ROOT, 'src', 'data', 'image-visibility.json');
const SALT_FILE = path.join(IMAGE_OUT_DIR, '.private-salt');

/** 行ページ本文の画像ブロックを表示順に集める。戻り値: [{ blockId, src, width, ratio, caption }] */
export async function collectPageImages(client, pageId) {
  const blocks = {};
  let cursor = { stack: [] };
  const seen = new Set();
  for (let chunkNumber = 0; chunkNumber < 40; chunkNumber++) {
    const key = JSON.stringify(cursor);
    if (seen.has(key)) break;
    seen.add(key);
    const chunk = await client.post('loadCachedPageChunk', {
      page: { id: pageId },
      limit: 100,
      cursor,
      chunkNumber,
      verticalColumns: false,
    });
    Object.assign(blocks, chunk.recordMap?.block || {});
    if (!chunk.cursor?.stack?.length) break;
    cursor = chunk.cursor;
  }

  const out = [];
  const visited = new Set();
  async function walk(id) {
    if (visited.has(id)) return;
    visited.add(id);
    if (!getVal(blocks[id])) Object.assign(blocks, await client.fetchRecords('block', [id]));
    const b = getVal(blocks[id]);
    if (!b || b.alive === false) return;
    if (b.type === 'image') {
      const src = b.properties?.source?.[0]?.[0] || b.format?.display_source || '';
      if (src) {
        out.push({
          blockId: b.id,
          src,
          width: b.format?.block_width || 0,
          ratio: b.format?.block_aspect_ratio || 0,
          caption: (b.properties?.caption || []).map((t) => t[0]).join(''),
        });
      }
    }
    // 埋め込みデータベース (collection_view) の中身は別DBの行なので辿らない
    if (b.type === 'collection_view' || b.type === 'collection_view_page') return;
    for (const child of b.content || []) await walk(child);
  }
  const root = getVal(blocks[pageId]);
  for (const child of root?.content || []) await walk(child);
  return out;
}

function imageFromBlock(block) {
  if (!block || block.type !== 'image' || block.alive === false) return null;
  const src = block.properties?.source?.[0]?.[0] || block.format?.display_source || '';
  if (!src) return null;
  return {
    blockId: block.id,
    src,
    width: block.format?.block_width || 0,
    ratio: block.format?.block_aspect_ratio || 0,
    caption: (block.properties?.caption || []).map((part) => part[0]).join(''),
  };
}

/** 直下の画像と同期ブロック先の画像を先に集め、それ以外の入れ子だけページを辿る。rows: [{ id, pageId, content }] */
export async function collectRowImages(client, rows) {
  const childIds = [...new Set(rows.flatMap((row) => row.content || []))];
  const blocks = childIds.length ? await client.fetchRecords('block', childIds) : {};
  const containerIds = [];
  for (const id of childIds) {
    const block = getVal(blocks[id]);
    const pointer = block?.format?.transclusion_reference_pointer?.id;
    if (block?.type === 'transclusion_reference' && pointer) containerIds.push(pointer);
  }
  const containers = containerIds.length ? await client.fetchRecords('block', [...new Set(containerIds)]) : {};
  const syncedChildIds = [];
  for (const id of containerIds) {
    for (const child of getVal(containers[id])?.content || []) syncedChildIds.push(child);
  }
  const syncedBlocks = syncedChildIds.length ? await client.fetchRecords('block', [...new Set(syncedChildIds)]) : {};
  const direct = [];
  const nested = [];
  for (const row of rows) {
    const images = [];
    let walk = false;
    for (const id of row.content || []) {
      const block = getVal(blocks[id]);
      if (!block) {
        walk = true;
        continue;
      }
      if (block.alive === false) continue;
      const image = imageFromBlock(block);
      if (image) {
        images.push(image);
        continue;
      }
      const pointer = block.format?.transclusion_reference_pointer?.id;
      if (block.type === 'transclusion_reference' && pointer) {
        for (const child of getVal(containers[pointer])?.content || []) {
          const synced = imageFromBlock(getVal(syncedBlocks[child]));
          if (synced) images.push(synced);
          else if ((getVal(syncedBlocks[child])?.content || []).length > 0) walk = true;
        }
        continue;
      }
      if ((block.content || []).length > 0) walk = true;
    }
    if (walk) nested.push({ ...row, images });
    else direct.push({ id: row.id, images });
  }
  if (nested.length) console.log(`入れ子の本文を辿る行: ${nested.length}`);
  const walked = [];
  await mapLimit(nested, 2, async (row) => {
    let images = [];
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        images = await collectPageImages(client, row.pageId);
        break;
      } catch (error) {
        if (attempt === 3) throw error;
        await sleep(2000 * (attempt + 1));
      }
    }
    const seen = new Set(images.map((image) => image.blockId));
    walked.push({ id: row.id, images: [...images, ...(row.images || []).filter((image) => !seen.has(image.blockId))] });
  });
  return [...direct, ...walked];
}

/** image-visibility.json (公開にするIDの一覧)。無ければ全て個人用 */
export async function readVisibility() {
  try {
    const j = JSON.parse(await fs.readFile(VISIBILITY_FILE, 'utf8'));
    return {
      default: j.default === 'public' ? 'public' : 'private',
      publicRows: new Set(j.publicRows || []),
      publicImages: new Set(j.publicImages || []),
      privateImages: new Set(j.privateImages || []),
    };
  } catch {
    return { default: 'private', publicRows: new Set(), publicImages: new Set(), privateImages: new Set() };
  }
}

/**
 * 画像の公開範囲を決める。forcePrivate (フォト&カード・漫画・ストーリー) は設定ファイルより優先して常に個人用。
 * 優先順: forcePrivate > forcePublic > privateImages > publicImages > publicRows > default(private)
 */
export function visibilityOf(vis, { rowId, index, forcePrivate = false, forcePublic = false }) {
  if (forcePrivate) return 'private';
  if (forcePublic) return 'public';
  const key = `${rowId}/${index}`;
  if (vis.privateImages.has(key)) return 'private';
  if (vis.publicImages.has(key) || vis.publicRows.has(rowId)) return 'public';
  return vis.default;
}

/** 個人用画像の保存パスを推測されにくくするための鍵 (<出力先>/.private-salt。コミットしない) */
async function privateSalt() {
  try {
    return (await fs.readFile(SALT_FILE, 'utf8')).trim();
  } catch {
    await fs.mkdir(IMAGE_OUT_DIR, { recursive: true });
    const salt = crypto.randomBytes(24).toString('hex');
    await fs.writeFile(SALT_FILE, salt, { mode: 0o600 });
    return salt;
  }
}

export async function privateFolder(db, rowId) {
  const salt = await privateSalt();
  return crypto.createHmac('sha256', salt).update(`${db}:${rowId}`).digest('hex').slice(0, 24);
}

/**
 * 各行の画像を公開範囲で振り分ける。
 * rows: [{ id, images: [{ blockId, src }] }]
 * mode: 'none' (一覧のみ。ダウンロードしない) | 'sample' (sampleRows 行だけ) | 'all'
 * 戻り値: { publicImages: { [rowId]: { [n]: path } }, privateImages: { [rowId]: { [n]: path } }, manifest, stats }
 */
export async function planAndFetchImages({ db, origin, rows, mode = 'none', sampleRows = 12, forcePrivate = false, forcePublic = false, indexOffset = 0, maxDim = 1400, quality = 70, concurrency = 4 }) {
  const vis = await readVisibility();
  const saver = createImageSaver({ origin, enabled: mode !== 'none', quality });
  const publicImages = {};
  const privateImages = {};
  const manifest = { public: [], private: [] };
  const stats = { rows: rows.length, images: 0, public: 0, private: 0, fetched: 0, failed: [], origBytes: 0, savedBytes: 0, sampledRows: 0, sampledImages: 0 };

  const sampleSet = new Set(
    mode === 'sample'
      ? rows
          .filter((r) => r.images.length > 0)
          .filter((_, i, a) => i % Math.max(1, Math.floor(a.length / sampleRows)) === 0)
          .slice(0, sampleRows)
          .map((r) => r.id)
      : [],
  );

  const jobs = [];
  for (const row of rows) {
    const folder = await privateFolder(db, row.id);
    row.images.forEach((img, i) => {
      const n = i + 1 + indexOffset;
      const v = visibilityOf(vis, { rowId: row.id, index: n, forcePrivate, forcePublic });
      const rel = v === 'public' ? `${db}/${row.id}/${n}.webp` : `${folder}/${n}.webp`;
      stats.images++;
      stats[v]++;
      (v === 'public' ? (publicImages[row.id] ??= {}) : (privateImages[row.id] ??= {}))[n] = rel;
      const entry = { path: rel, rowId: row.id, index: n, blockId: img.blockId, bytes: null };
      manifest[v].push(entry);
      if (mode === 'all' || sampleSet.has(row.id)) jobs.push({ v, rel, img, entry, row, n, folder });
    });
  }

  if (jobs.length > 0) {
    await mapLimit(jobs, concurrency, async (job) => {
      const dirRoot = path.join(IMAGE_OUT_DIR, job.v);
      const relDir = path.posix.dirname(job.rel);
      const res = await saver.save(job.img.src, job.img.blockId, [
        { dir: path.join(dirRoot, relDir), webDir: relDir, stem: String(job.n), maxDim },
      ]);
      const out = res[0];
      if (out?.src) {
        const saved = String(out.src).replace(/^\/+/, '');
        if (saved !== job.rel) {
          const bucket = job.v === 'public' ? publicImages : privateImages;
          const numbered = bucket[job.row.id];
          if (numbered) {
            for (const [key, value] of Object.entries(numbered)) {
              if (value === job.rel) numbered[key] = saved;
            }
          }
          job.entry.path = saved;
          job.rel = saved;
        }
        const stat = await fs.stat(path.join(IMAGE_OUT_DIR, job.v, job.rel)).catch(() => null);
        job.entry.bytes = stat?.size ?? null;
        job.entry.width = out.width;
        job.entry.height = out.height;
      } else {
        job.entry.failed = true;
      }
    });
    stats.fetched = saver.stats.fetched + saver.stats.reused;
    stats.failed = saver.stats.failed;
    stats.origBytes = saver.stats.origBytes;
    stats.savedBytes = saver.stats.savedBytes;
    stats.sampledRows = sampleSet.size || rows.length;
    stats.sampledImages = jobs.length;
  }
  return { publicImages, privateImages, manifest, stats };
}

/** マニフェストと個人用画像インデックスを書き出す */
export async function writeImageOutputs({ db, plan, extra = {} }) {
  await fs.mkdir(IMAGE_OUT_DIR, { recursive: true });
  const header = { db, generatedAt: new Date().toISOString(), note: 'path は R2 バケット内のキー。bytes が null のものは未取得', ...extra };
  for (const v of ['public', 'private']) {
    await fs.writeFile(
      path.join(IMAGE_OUT_DIR, `manifest.${db}.${v}.json`),
      `${JSON.stringify({ ...header, visibility: v, files: plan.manifest[v] }, null, 1)}\n`,
    );
  }
  // 個人用画像のパス索引。公開サイトの dist・リポジトリには入れない (src/data/private/ は .gitignore)
  await fs.mkdir(PRIVATE_DATA_DIR, { recursive: true });
  await fs.writeFile(path.join(PRIVATE_DATA_DIR, `${db}.images.json`), `${JSON.stringify(plan.privateImages)}\n`);
  // 公開用のアップロード一覧はコミットする (公開画像のキーのみ。実体は含まない)
  const pubDir = path.join(REPO_ROOT, 'docs', 'manifests');
  await fs.mkdir(pubDir, { recursive: true });
  await fs.writeFile(
    path.join(pubDir, `${db}.public.json`),
    `${JSON.stringify({ ...header, visibility: 'public', files: plan.manifest.public.map(({ path: p, rowId, index }) => ({ path: p, rowId, index })) }, null, 1)}\n`,
  );
}

/** 取り込みレポート (画像の枚数・容量など)。個人用の出力先にだけ書き、リポジトリ・公開物には載せない */
export async function writeImageReport({ db, plan, extra = {} }) {
  await fs.mkdir(IMAGE_OUT_DIR, { recursive: true });
  const report = { db, generatedAt: new Date().toISOString(), stats: plan.stats, ...extra };
  await fs.writeFile(path.join(IMAGE_OUT_DIR, `report.${db}.json`), `${JSON.stringify(report, null, 2)}\n`);
  return path.join(IMAGE_OUT_DIR, `report.${db}.json`);
}

/**
 * 既存の公開マニフェスト (docs/manifests/<db>.public.json) から
 * { [rowId]: { [index]: path } } マップを復元する。
 * メタデータ単独更新時や --no-page-images 実行時に既存の公開画像リンクが消えないよう利用する。
 * 万一 private/ パスが含まれていても除外する。
 */
export async function readPublicImagesMap(db) {
  const file = path.join(REPO_ROOT, 'docs', 'manifests', `${db}.public.json`);
  try {
    const data = JSON.parse(await fs.readFile(file, 'utf8'));
    const map = {};
    for (const f of data?.files || []) {
      if (!f?.rowId || !f?.path) continue;
      if (String(f.path).startsWith('private/') || String(f.path).includes('/private/')) continue;
      const idx = String(f.index ?? '');
      if (!idx) continue;
      (map[String(f.rowId)] ??= {})[idx] = String(f.path);
    }
    return map;
  } catch {
    return {};
  }
}
