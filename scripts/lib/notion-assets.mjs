/**
 * Notion の画像資料 (image ブロック・ページの cover / icon) を再帰的に集めて手元へ保存する共通部品。
 * CLI は scripts/download-notion-assets.mjs。Notion API・ネットワーク・ffmpeg は差し替え可能 (tests/notion-assets.test.mjs)。
 *
 * 設計メモ:
 *  - Notion の file URL は約 1 時間で失効する。ブロックを見つけたらすぐダウンロードを始め (onAsset)、
 *    ダウンロード枠が埋まっている間は走査側も待つ。失効 (403 等) したら API から URL を取り直して 1 回だけ再試行する。
 *  - 保存先は内容ハッシュ (sha256) 名。同じ内容は 1 ファイルにまとまり、manifest.json を状態として
 *    「同じ出典 (署名を除いた URL) で保存済み」なら再ダウンロードしない (冪等・途中再開可能)。
 *  - manifest には署名付き URL を残さない (file 型は URL を持たず、external 型もクエリを落とす)。
 */
import { createHash, randomBytes } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { convertToWebp } from './local-images.mjs';
import { backoffMs, createLimiter, retryAfterMs, scrub, stripUrlQuery } from './notion-api.mjs';
import { REPO_ROOT } from './notion-import.mjs';
import { sleep } from './notion-public.mjs';

const execFileAsync = promisify(execFile);

export const DEFAULT_OUT_DIR = path.join(REPO_ROOT, '.notion-assets');
export const MANIFEST_NAME = 'manifest.json';
export const MANIFEST_VERSION = 1;
const CONVERTIBLE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.bmp', '.tif', '.tiff']);
const CONTENT_TYPE_EXTS = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
  'image/tiff': '.tif',
  'image/heic': '.heic',
};

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '不明';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

/* ------------------------------------------------------------------ */
/* 出力先                                                               */
/* ------------------------------------------------------------------ */

export const expandHome = (p) => (p === '~' ? os.homedir() : p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p);

/** 出力先がリポジトリを汚さない場所かを検査する。問題があれば理由を返す (問題なしは '') */
export function assetsOutDirProblem(dir, { repoRoot = REPO_ROOT } = {}) {
  const rel = path.relative(repoRoot, dir);
  if (rel === '') return 'リポジトリのルート自体は指定できません';
  if (rel.startsWith('..') || path.isAbsolute(rel)) return '';
  const top = rel.split(path.sep)[0];
  if (['public', 'src', 'docs', 'dist', 'scripts', 'tests', 'thumb-host', 'gas', '.github', 'node_modules'].includes(top)) {
    return `リポジトリ内の ${top}/ 配下は公開物・ソースに混ざるため指定できません`;
  }
  try {
    execFileSync('git', ['check-ignore', '-q', '--', path.join(rel, MANIFEST_NAME)], { cwd: repoRoot, stdio: 'ignore' });
    return '';
  } catch {
    return 'リポジトリ内で .gitignore されていません (git add で画像が入る恐れ)。.gitignore に追加するか、リポジトリ外 (例: ~/notion-assets) を指定してください';
  }
}

/* ------------------------------------------------------------------ */
/* Notion オブジェクトからの抽出                                          */
/* ------------------------------------------------------------------ */

const plain = (rich) => (Array.isArray(rich) ? rich.map((t) => t?.plain_text ?? '').join('') : '');

export function pageTitle(page) {
  const prop = Object.values(page?.properties || {}).find((p) => p?.type === 'title');
  return plain(prop?.title).trim();
}

/** cover / icon / image ブロックの { type: 'file' | 'external', ... } から保存対象を取り出す (絵文字などは null) */
export function fileSource(obj) {
  if (obj?.type === 'file' && obj.file?.url) return { sourceType: 'file', url: obj.file.url };
  if (obj?.type === 'external' && obj.external?.url) return { sourceType: 'external', url: obj.external.url };
  return null;
}

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/** 出典の同一性。署名 (クエリ) を除いた URL のハッシュ。署名が毎回変わる file URL でも同じ画像なら同じ値になる */
export function sourceIdOf(source) {
  return sha256(source.sourceType === 'external' ? source.url : stripUrlQuery(source.url)).slice(0, 24);
}

export function originalFilenameOf(url, fallback = '') {
  try {
    const last = new URL(url).pathname.split('/').filter(Boolean).pop() || '';
    return decodeURIComponent(last) || fallback;
  } catch {
    return fallback;
  }
}

function makeAsset({ source, role, owner, blockId = '', caption = '', refresh }) {
  return {
    key: role === 'block' ? `block:${blockId}` : `${role}:${owner.id}`,
    role,
    sourceType: source.sourceType,
    url: source.url,
    sourceId: sourceIdOf(source),
    pageId: owner.id,
    pageTitle: owner.title,
    blockId: role === 'block' ? blockId : '',
    caption,
    originalFilename: originalFilenameOf(source.url, role === 'block' ? blockId : `${role}-${owner.id}`),
    refresh,
  };
}

/**
 * 指定ページ / データベースを再帰的に辿り、画像を見つけるたびに onAsset(asset) を await で呼ぶ。
 * child_page・child_database・has_children を持つブロック (toggle, column など) の内側、synced_block の元も辿る。
 */
export async function collectAssets(api, { pages = [], databases = [], onAsset, shouldStop = () => false, warn = () => {} }) {
  const seenPages = new Set();
  const seenDatabases = new Set();
  const seenParents = new Set();
  const errors = [];

  const emitCoverIcon = async (obj, owner, refreshKind) => {
    for (const role of ['cover', 'icon']) {
      const source = fileSource(obj?.[role]);
      if (source && !shouldStop()) await onAsset(makeAsset({ source, role, owner, refresh: { kind: refreshKind, id: owner.id, role } }));
    }
  };

  async function visitBlocks(parentId, owner) {
    if (seenParents.has(parentId)) return;
    seenParents.add(parentId);
    for (const block of await api.listChildren(parentId)) {
      if (shouldStop()) return;
      if (block.type === 'image') {
        const source = fileSource(block.image);
        if (source) {
          await onAsset(makeAsset({ source, role: 'block', owner, blockId: block.id, caption: plain(block.image?.caption).trim(), refresh: { kind: 'block', id: block.id } }));
        }
      } else if (block.type === 'child_page') {
        await guard(`ページ ${block.id}`, () => visitPage(block.id));
      } else if (block.type === 'child_database') {
        await guard(`データベース ${block.id}`, () => visitDatabase(block.id));
      } else if (block.type === 'synced_block' && block.synced_block?.synced_from?.block_id) {
        await guard(`同期ブロック ${block.id}`, () => visitBlocks(block.synced_block.synced_from.block_id, owner));
      } else if (block.has_children) {
        await guard(`ブロック ${block.id}`, () => visitBlocks(block.id, owner));
      }
    }
  }

  async function visitPage(id, pageObj) {
    if (seenPages.has(id) || shouldStop()) return;
    seenPages.add(id);
    const page = pageObj ?? (await api.retrievePage(id));
    if (page.archived || page.in_trash) return;
    const owner = { id: page.id || id, title: pageTitle(page) };
    await emitCoverIcon(page, owner, 'page');
    await visitBlocks(id, owner);
  }

  async function visitDatabase(id) {
    if (seenDatabases.has(id) || shouldStop()) return;
    seenDatabases.add(id);
    const db = await api.retrieveDatabase(id);
    if (db.archived || db.in_trash) return;
    await emitCoverIcon(db, { id: db.id || id, title: plain(db.title).trim() }, 'database');
    for (const row of await api.queryDatabase(id)) {
      if (shouldStop()) return;
      await guard(`ページ ${row.id}`, () => visitPage(row.id, row));
    }
  }

  // 配下の失敗 (共有されていない子ページなど) は記録して続行する
  async function guard(label, fn) {
    try {
      await fn();
    } catch (err) {
      errors.push({ target: label, message: err?.message || String(err) });
      warn(`${label} を辿れませんでした: ${err?.message || err}`);
    }
  }

  for (const id of pages) await guard(`ページ ${id}`, () => visitPage(id));
  for (const id of databases) await guard(`データベース ${id}`, () => visitDatabase(id));
  return { pages: seenPages.size, databases: seenDatabases.size, errors };
}

/* ------------------------------------------------------------------ */
/* manifest                                                             */
/* ------------------------------------------------------------------ */

export async function loadManifest(outDir) {
  try {
    const data = JSON.parse(await fs.readFile(path.join(outDir, MANIFEST_NAME), 'utf8'));
    if (data?.version === MANIFEST_VERSION && Array.isArray(data.items)) return new Map(data.items.filter((i) => i?.key).map((i) => [i.key, i]));
  } catch {
    /* 無い・壊れている場合は新規扱い */
  }
  return new Map();
}

export async function writeManifest(outDir, items, extra = {}) {
  await fs.mkdir(outDir, { recursive: true });
  const sorted = [...items.values()].sort((a, b) => a.key.localeCompare(b.key));
  const body = { version: MANIFEST_VERSION, generatedAt: new Date().toISOString(), ...extra, items: sorted };
  const file = path.join(outDir, MANIFEST_NAME);
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(body, null, 2)}\n`);
  await fs.rename(tmp, file);
}

const insideOut = (outDir, rel) => {
  const abs = path.resolve(outDir, rel);
  return abs.startsWith(path.resolve(outDir) + path.sep) ? abs : null;
};

async function fileSizeIfExists(outDir, rel) {
  const abs = rel ? insideOut(outDir, rel) : null;
  if (!abs) return null;
  try {
    return (await fs.stat(abs)).size;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* ダウンロード                                                          */
/* ------------------------------------------------------------------ */

/** 429 / 5xx / 接続エラーを再試行する fetch。それ以外のステータスはそのまま返す (呼び出し側が判断) */
async function fetchRetry(env, url, init = {}) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await env.fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(env.timeoutMs), ...init });
    } catch (err) {
      if (attempt >= env.maxRetries) throw new Error(`接続に失敗しました: ${scrub(err?.cause?.message || err?.message)}`);
      await env.sleepImpl(backoffMs(attempt));
      continue;
    }
    if ((res.status === 429 || res.status >= 500) && attempt < env.maxRetries) {
      await res.body?.cancel?.().catch(() => {});
      await env.sleepImpl(retryAfterMs(res) ?? backoffMs(attempt));
      continue;
    }
    return res;
  }
}

const NOT_IMAGE_TYPE = /^(text\/|application\/(json|xml|xhtml))/i;

/** 失効した URL を API から取り直す */
async function refreshUrl(asset, api) {
  const { kind, id, role } = asset.refresh;
  if (kind === 'block') return fileSource((await api.retrieveBlock(id)).image)?.url;
  const obj = kind === 'database' ? await api.retrieveDatabase(id) : await api.retrievePage(id);
  return fileSource(obj?.[role])?.url;
}

/** URL の中身を一時ファイルへ保存しつつ sha256 を計算する。失効 (403/404/410) は URL を取り直して 1 回だけ再試行 */
async function downloadToTemp(asset, env, tmpPath) {
  let url = asset.url;
  let refreshed = false;
  for (let streamTry = 0; ; ) {
    const res = await fetchRetry(env, url);
    if (!res.ok) {
      await res.body?.cancel?.().catch(() => {});
      if ([403, 404, 410].includes(res.status) && asset.sourceType === 'file' && !refreshed) {
        refreshed = true;
        const fresh = await refreshUrl(asset, env.api);
        if (!fresh) throw new Error(`URL が失効し、取り直せませんでした (HTTP ${res.status})`);
        url = fresh;
        continue;
      }
      throw new Error(`ダウンロードに失敗しました (HTTP ${res.status})`);
    }
    const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (NOT_IMAGE_TYPE.test(contentType)) {
      await res.body?.cancel?.().catch(() => {});
      throw new Error(`画像ではない応答でした (${contentType})`);
    }
    if (!res.body) throw new Error('応答が空でした');

    const hash = createHash('sha256');
    let bytes = 0;
    const meter = new Transform({
      transform(chunk, _enc, cb) {
        hash.update(chunk);
        bytes += chunk.length;
        cb(null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(res.body), meter, createWriteStream(tmpPath));
    } catch (err) {
      await fs.rm(tmpPath, { force: true });
      if (++streamTry >= 2) throw new Error(`ダウンロード中に切断されました: ${scrub(err?.message)}`);
      await env.sleepImpl(backoffMs(streamTry));
      continue;
    }
    if (bytes === 0) throw new Error('応答が空でした (0 バイト)');
    return { sha256: hash.digest('hex'), bytes, contentType };
  }
}

function extensionFor(filename, contentType) {
  const ext = path.extname(filename).toLowerCase();
  if (/^\.[a-z0-9]{1,5}$/.test(ext)) return ext;
  return CONTENT_TYPE_EXTS[contentType] || '.bin';
}

/* ------------------------------------------------------------------ */
/* WebP                                                                 */
/* ------------------------------------------------------------------ */

/** ffmpeg と libwebp エンコーダの有無 (どちらかが無ければ変換せず、webp 済みのコピーだけ行う) */
export async function detectWebpSupport(execFileImpl = execFileAsync) {
  try {
    await execFileImpl('ffmpeg', ['-version']);
  } catch {
    return { ffmpeg: false, libwebp: false };
  }
  try {
    const { stdout } = await execFileImpl('ffmpeg', ['-hide_banner', '-encoders']);
    return { ffmpeg: true, libwebp: /\blibwebp\b/.test(String(stdout)) };
  } catch {
    return { ffmpeg: true, libwebp: false };
  }
}

/** entry に webpPath / webpBytes / webpNote を設定する。失敗しても例外にせず原本だけ残す */
async function makeWebp(entry, env) {
  const { outDir, webp } = env;
  const rel = `webp/${entry.sha256}.webp`;
  const dest = path.join(outDir, rel);
  delete entry.webpPath;
  delete entry.webpBytes;
  delete entry.webpNote;

  const done = async (note) => {
    const size = await fileSizeIfExists(outDir, rel);
    if (size !== null) {
      entry.webpPath = rel;
      entry.webpBytes = size;
      env.stats.webpReady++;
    } else {
      entry.webpNote = note;
      env.stats.webpSkipped++;
    }
  };

  if ((await fileSizeIfExists(outDir, rel)) !== null) return done('');

  const src = path.join(outDir, entry.path);
  const ext = path.extname(entry.path).toLowerCase();
  await fs.mkdir(path.dirname(dest), { recursive: true });
  const tmp = path.join(path.dirname(dest), `${entry.sha256}.tmp-${randomBytes(4).toString('hex')}.webp`);
  try {
    if (ext === '.webp' && (webp.copyWebp || !webp.support.libwebp)) {
      await fs.copyFile(src, tmp);
    } else if (ext === '.webp' || CONVERTIBLE_EXTS.has(ext)) {
      if (!webp.support.libwebp) return done('ffmpeg (libwebp) が無いため WebP 変換をスキップ (原本のみ保存)');
      await env.convert(src, tmp, { maxDim: webp.maxDim, quality: webp.quality });
    } else {
      return done(`変換対象外の形式 (${ext || '拡張子なし'})`);
    }
    await fs.rename(tmp, dest);
  } catch (err) {
    await fs.rm(tmp, { force: true });
    return done(`WebP 変換に失敗: ${scrub(String(err?.message || err).split('\n')[0])}`);
  }
  return done('');
}

/* ------------------------------------------------------------------ */
/* 1 件の処理                                                            */
/* ------------------------------------------------------------------ */

async function processAsset(asset, env) {
  const { outDir, manifest, stats } = env;
  const prev = manifest.get(asset.key);

  if (prev && prev.sourceId === asset.sourceId && (await fileSizeIfExists(outDir, prev.path)) === prev.bytes) {
    // 保存済み: 再ダウンロードせず、ページ名など変わりうるメタ情報だけ更新する
    Object.assign(prev, { pageId: asset.pageId, pageTitle: asset.pageTitle, caption: asset.caption });
    stats.skipped++;
    if (env.webp && !prev.webpPath) await makeWebp(prev, env);
    return;
  }

  const tmpDir = path.join(outDir, '.tmp');
  await fs.mkdir(tmpDir, { recursive: true });
  const tmp = path.join(tmpDir, `${randomBytes(8).toString('hex')}.part`);
  try {
    const { sha256: hash, bytes, contentType } = await downloadToTemp(asset, env, tmp);
    const known = env.bySha.get(hash);
    let rel = known;
    if (!rel || (await fileSizeIfExists(outDir, rel)) !== bytes) {
      rel = `files/${hash.slice(0, 2)}/${hash}${extensionFor(asset.originalFilename, contentType)}`;
      await fs.mkdir(path.dirname(path.join(outDir, rel)), { recursive: true });
      await fs.rename(tmp, path.join(outDir, rel));
      env.bySha.set(hash, rel);
    }
    const entry = {
      key: asset.key,
      status: 'ok',
      role: asset.role,
      pageId: asset.pageId,
      pageTitle: asset.pageTitle,
      blockId: asset.blockId,
      sourceType: asset.sourceType,
      originalFilename: asset.originalFilename,
      ...(asset.sourceType === 'external' ? { sourceUrl: stripUrlQuery(asset.url) } : {}),
      caption: asset.caption,
      sourceId: asset.sourceId,
      sha256: hash,
      path: rel,
      bytes,
      contentType,
      downloadedAt: new Date().toISOString(),
    };
    manifest.set(asset.key, entry);
    stats.downloaded++;
    stats.bytesDownloaded += bytes;
    if (env.webp) await makeWebp(entry, env);
  } catch (err) {
    stats.failed++;
    stats.failures.push({ key: asset.key, pageId: asset.pageId, pageTitle: asset.pageTitle, blockId: asset.blockId, message: scrub(err?.message || err) });
    env.log(`失敗: ${asset.key} (${asset.pageTitle || asset.pageId}): ${scrub(err?.message || err)}`);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

/** ドライラン: 保存済みでないものを HEAD で問い合わせ、サイズ見込みを集計する (何も書き込まない) */
async function estimateAsset(asset, env) {
  const { manifest, stats } = env;
  const prev = manifest.get(asset.key);
  if (prev && prev.sourceId === asset.sourceId && (await fileSizeIfExists(env.outDir, prev.path)) === prev.bytes) {
    stats.skipped++;
    return;
  }
  stats.toDownload++;
  try {
    const res = await fetchRetry(env, asset.url, { method: 'HEAD' });
    const len = Number(res.headers.get('content-length'));
    if (res.ok && Number.isFinite(len) && len > 0) stats.estimatedBytes += len;
    else stats.unknownSize++;
  } catch {
    stats.unknownSize++;
  }
}

/* ------------------------------------------------------------------ */
/* 実行                                                                 */
/* ------------------------------------------------------------------ */

/**
 * pages / databases を辿って画像を保存する (dryRun のときは件数・サイズ見込みだけ)。
 * 戻り値: { found, stats, errors, failures, items }
 */
export async function runExport({
  api,
  outDir,
  pages = [],
  databases = [],
  dryRun = false,
  limit = 0,
  concurrency = 4,
  webp = null, // { copyWebp, maxDim, quality, support } | null
  fetchImpl = globalThis.fetch,
  sleepImpl = sleep,
  convert = convertToWebp,
  signal,
  log = () => {},
  maxRetries = 5,
  timeoutMs = 120_000,
}) {
  const manifest = await loadManifest(outDir);
  const bySha = new Map([...manifest.values()].filter((i) => i.sha256 && i.path).map((i) => [i.sha256, i.path]));
  const stats = {
    downloaded: 0,
    skipped: 0,
    failed: 0,
    duplicates: 0,
    bytesDownloaded: 0,
    toDownload: 0,
    estimatedBytes: 0,
    unknownSize: 0,
    webpReady: 0,
    webpSkipped: 0,
    failures: [],
  };
  const env = { api, outDir, manifest, bySha, stats, webp, fetchImpl, sleepImpl, convert, log, maxRetries, timeoutMs };
  const pool = createLimiter(concurrency);
  const byKind = { image: 0, cover: 0, icon: 0, file: 0, external: 0 };
  let found = 0;
  let sinceFlush = 0;
  let flushing = Promise.resolve();
  const sources = { pages, databases };
  const flush = () => {
    if (dryRun) return flushing;
    flushing = flushing.then(() => writeManifest(outDir, manifest, { sources, partial: true }));
    return flushing;
  };

  const shouldStop = () => Boolean(signal?.aborted) || (limit > 0 && found >= limit);

  const collected = await collectAssets(api, {
    pages,
    databases,
    shouldStop,
    warn: log,
    onAsset: async (asset) => {
      if (shouldStop()) return;
      found++;
      byKind[asset.role === 'block' ? 'image' : asset.role]++;
      byKind[asset.sourceType]++;
      // 取得した URL はすぐ使う。枠が埋まっていれば、枠が空くまでここで走査を止める
      await pool.submit(async () => {
        await (dryRun ? estimateAsset(asset, env) : processAsset(asset, env));
        if (!dryRun && ++sinceFlush >= 25) {
          sinceFlush = 0;
          await flush();
        }
        if (!dryRun && (stats.downloaded + stats.skipped + stats.failed) % 10 === 0) {
          log(`進捗: 保存 ${stats.downloaded} / スキップ ${stats.skipped} / 失敗 ${stats.failed} (検出 ${found})`);
        }
      });
    },
  });
  await pool.drain();
  stats.duplicates = Math.max(0, manifest.size - new Set([...manifest.values()].map((i) => i.sha256)).size);

  if (!dryRun) {
    await flushing;
    await writeManifest(outDir, manifest, { sources, partial: Boolean(signal?.aborted) });
  }
  return { found, byKind, stats, pages: collected.pages, databases: collected.databases, errors: collected.errors, failures: stats.failures, items: [...manifest.values()] };
}
