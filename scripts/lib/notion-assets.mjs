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
import { execFileSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { backoffMs, createLimiter, isTimeoutError, retryAfterMs, scrub, stripUrlQuery } from './notion-api.mjs';
import { REPO_ROOT } from './notion-import.mjs';
import { sleep } from './notion-public.mjs';
import { METHOD_LABELS, WEBP_CANDIDATE_EXTS, canConvert, createWebpConverter, detectWebpSupport, pickWebpMethod } from './webp.mjs';

export { detectWebpSupport };

export const DEFAULT_OUT_DIR = path.join(REPO_ROOT, '.notion-assets');
export const MANIFEST_NAME = 'manifest.json';
export const MANIFEST_VERSION = 1;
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
 *
 * 走査は「作業キュー + concurrency 本のワーカー」で並列に行う (子を直列に待たないので、行の多い DB でも API の同時数まで使い切る)。
 * 子の走査は await せずキューへ積むので、入れ子が深くてもワーカー待ちのデッドロックは起きない。
 * counters ({ pages, databases, blocks, rows }) は進捗表示用に走査中随時更新する。
 */
export async function collectAssets(
  api,
  { pages = [], databases = [], onAsset, shouldStop = () => false, warn = () => {}, concurrency = 3, counters = {} },
) {
  Object.assign(counters, { pages: 0, databases: 0, blocks: 0, rows: 0 }, counters);
  const seenPages = new Set();
  const seenDatabases = new Set();
  const seenParents = new Set();
  const errors = [];
  const queue = [];
  let active = 0;
  let waiters = [];
  const wakeAll = () => {
    const w = waiters;
    waiters = [];
    for (const resolve of w) resolve();
  };
  const push = (label, fn) => {
    queue.push({ label, fn });
    wakeAll();
  };

  const emitCoverIcon = async (obj, owner, refreshKind) => {
    for (const role of ['cover', 'icon']) {
      const source = fileSource(obj?.[role]);
      if (source && !shouldStop()) await onAsset(makeAsset({ source, role, owner, refresh: { kind: refreshKind, id: owner.id, role } }));
    }
  };

  async function visitBlocks(parentId, owner) {
    if (seenParents.has(parentId)) return;
    seenParents.add(parentId);
    await api.listChildren(parentId, {
      onPage: async (blocks) => {
        counters.blocks += blocks.length;
        for (const block of blocks) {
          if (shouldStop()) return false;
          if (block.type === 'image') {
            const source = fileSource(block.image);
            if (source) {
              await onAsset(makeAsset({ source, role: 'block', owner, blockId: block.id, caption: plain(block.image?.caption).trim(), refresh: { kind: 'block', id: block.id } }));
            }
          } else if (block.type === 'child_page') {
            push(`ページ ${block.id}`, () => visitPage(block.id));
          } else if (block.type === 'child_database') {
            push(`データベース ${block.id}`, () => visitDatabase(block.id));
          } else if (block.type === 'synced_block' && block.synced_block?.synced_from?.block_id) {
            const from = block.synced_block.synced_from.block_id;
            push(`同期ブロック ${block.id}`, () => visitBlocks(from, owner));
          } else if (block.has_children) {
            push(`ブロック ${block.id}`, () => visitBlocks(block.id, owner));
          }
        }
      },
    });
  }

  async function visitPage(id, pageObj) {
    if (seenPages.has(id) || shouldStop()) return;
    seenPages.add(id);
    counters.pages++;
    const page = pageObj ?? (await api.retrievePage(id));
    if (page.archived || page.in_trash) return;
    const owner = { id: page.id || id, title: pageTitle(page) };
    await emitCoverIcon(page, owner, 'page');
    push(`ブロック ${id}`, () => visitBlocks(id, owner));
  }

  async function visitDatabase(id) {
    if (seenDatabases.has(id) || shouldStop()) return;
    seenDatabases.add(id);
    counters.databases++;
    const db = await api.retrieveDatabase(id);
    if (db.archived || db.in_trash) return;
    await emitCoverIcon(db, { id: db.id || id, title: plain(db.title).trim() }, 'database');
    // 1 ページ (最大 100 行) 取れるたびに行の走査を始める。全行の取得完了を待たない
    await api.queryDatabase(id, {
      onPage: async (rows) => {
        counters.rows += rows.length;
        for (const row of rows) push(`ページ ${row.id}`, () => visitPage(row.id, row));
        return shouldStop() ? false : undefined;
      },
    });
  }

  // 配下の失敗 (共有されていない子ページなど) は記録して続行する
  const worker = async () => {
    for (;;) {
      const task = queue.shift();
      if (task) {
        active++;
        try {
          if (!shouldStop()) await task.fn();
        } catch (err) {
          errors.push({ target: task.label, message: err?.message || String(err) });
          warn(`${task.label} を辿れませんでした: ${err?.message || err}`);
        } finally {
          active--;
          wakeAll();
        }
      } else if (active === 0) {
        return;
      } else {
        await new Promise((resolve) => waiters.push(resolve));
      }
    }
  };

  for (const id of pages) push(`ページ ${id}`, () => visitPage(id));
  for (const id of databases) push(`データベース ${id}`, () => visitDatabase(id));
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  return { pages: seenPages.size, databases: seenDatabases.size, blocks: counters.blocks, rows: counters.rows, errors };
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

/**
 * 429 / 5xx / 接続エラー / タイムアウトを再試行する fetch。それ以外のステータスはそのまま返す (呼び出し側が判断)。
 * 戻り値の watch は「応答 (ヘッダ) が env.timeoutMs 以内に来ること」と「本文が env.timeoutMs 以上止まらないこと」を見張る。
 * 本文を読む側は chunk ごとに watch.touch() し、使い終わったら必ず watch.stop() する。
 */
async function fetchRetry(env, url, init = {}, label = stripUrlQuery(url) || '画像') {
  const ms = env.timeoutMs;
  const secs = Math.round(ms / 1000);
  for (let attempt = 0; ; attempt++) {
    const ctl = new AbortController();
    let timer;
    const watch = {
      touch: () => {
        clearTimeout(timer);
        timer = setTimeout(() => ctl.abort(Object.assign(new Error(`${secs} 秒間応答がありませんでした`), { name: 'TimeoutError' })), ms);
      },
      stop: () => clearTimeout(timer),
    };
    watch.touch();
    let res;
    try {
      res = await env.fetchImpl(url, { redirect: 'follow', ...init, signal: ctl.signal });
    } catch (err) {
      watch.stop();
      const reason = isTimeoutError(err) ? `${secs} 秒応答がなくタイムアウト` : `接続エラー (${scrub(err?.cause?.message || err?.message)})`;
      if (attempt >= env.maxRetries) throw new Error(`${reason}。${attempt + 1} 回試して諦めました`);
      const delay = backoffMs(attempt);
      env.log(`[ダウンロード] ${label}: ${reason}。${Math.ceil(delay / 1000)} 秒後に再試行します (${attempt + 1}/${env.maxRetries})`);
      await env.sleepImpl(delay);
      continue;
    }
    if ((res.status === 429 || res.status >= 500) && attempt < env.maxRetries) {
      watch.stop();
      await res.body?.cancel?.().catch(() => {});
      const retryAfter = retryAfterMs(res);
      const delay = retryAfter ?? backoffMs(attempt);
      env.log(`[ダウンロード] ${label}: HTTP ${res.status}。${retryAfter === null ? '' : 'Retry-After '}${Math.ceil(delay / 1000)} 秒待って再試行します (${attempt + 1}/${env.maxRetries})`);
      await env.sleepImpl(delay);
      continue;
    }
    return { res, watch };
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
  const label = `${asset.originalFilename} (${asset.key})`;
  for (let streamTry = 0; ; ) {
    const { res, watch } = await fetchRetry(env, url, {}, label);
    try {
      if (!res.ok) {
        await res.body?.cancel?.().catch(() => {});
        if ([403, 404, 410].includes(res.status) && asset.sourceType === 'file' && !refreshed) {
          refreshed = true;
          env.log(`[ダウンロード] ${label}: HTTP ${res.status} (URL の失効)。API から URL を取り直します`);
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
          watch.touch();
          hash.update(chunk);
          bytes += chunk.length;
          cb(null, chunk);
        },
      });
      try {
        await pipeline(Readable.fromWeb(res.body), meter, createWriteStream(tmpPath));
      } catch (err) {
        await fs.rm(tmpPath, { force: true });
        const reason = isTimeoutError(err) ? `${Math.round(env.timeoutMs / 1000)} 秒間データが届かずタイムアウト` : `切断されました (${scrub(err?.message)})`;
        if (++streamTry >= 2) throw new Error(`ダウンロード中に${reason}`);
        env.log(`[ダウンロード] ${label}: ${reason}。再試行します (${streamTry}/2)`);
        await env.sleepImpl(backoffMs(streamTry));
        continue;
      }
      if (bytes === 0) throw new Error('応答が空でした (0 バイト)');
      return { sha256: hash.digest('hex'), bytes, contentType };
    } finally {
      watch.stop();
    }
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

/** WebP が未作成 (または作成済みファイルが無い) か。--webp / --webp-only で再処理する対象 */
async function needsWebp(entry, env) {
  if (!entry.webpPath && String(entry.webpNote || '').startsWith('変換対象外の形式')) return false; // gif / svg など、手段を変えても変換しない形式
  return !entry.webpPath || (await fileSizeIfExists(env.outDir, entry.webpPath)) === null;
}

/**
 * entry に webpPath / webpBytes / webpNote を設定する。失敗しても例外にせず原本だけ残す。
 * 変換手段は ffmpeg (libwebp) → cwebp → sharp の順 (pickWebpMethod)。webp の原本は --copy-webp か、再エンコードできる手段が無いときコピーする。
 */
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
  const method = pickWebpMethod(webp.support);
  const copy = ext === '.webp' && (webp.copyWebp || !canConvert(method, ext));
  if (!copy) {
    if (ext !== '.webp' && !WEBP_CANDIDATE_EXTS.has(ext)) return done(`変換対象外の形式 (${ext || '拡張子なし'})`);
    if (!method) return done('WebP 変換手段が無いため未変換 (ffmpeg の libwebp / cwebp / sharp のいずれも使えません。原本のみ保存)');
    if (!canConvert(method, ext)) return done(`${METHOD_LABELS[method]} では変換できない形式 (${ext})`);
  }

  await fs.mkdir(path.dirname(dest), { recursive: true });
  const tmp = path.join(path.dirname(dest), `${entry.sha256}.tmp-${randomBytes(4).toString('hex')}.webp`);
  try {
    if (copy) await fs.copyFile(src, tmp);
    else await env.convertFor(method)(src, tmp, { maxDim: webp.maxDim, quality: webp.quality });
    await fs.rename(tmp, dest);
  } catch (err) {
    await fs.rm(tmp, { force: true });
    return done(`WebP 変換に失敗 (${method}): ${scrub(String(err?.message || err).split('\n')[0])}`);
  }
  return done('');
}

/**
 * 保存済みの manifest から、WebP が未作成のエントリだけを (ダウンロードも Notion API もなしで) 変換する。
 * 戻り値: { total, targets, converted, skipped, notes }。dryRun のときは対象数だけ数える
 */
export async function convertManifestWebp({ outDir, webp, dryRun = false, convert, log = () => {} }) {
  const manifest = await loadManifest(outDir);
  if (manifest.size === 0) throw new Error(`manifest.json が見つかりません (または空です): ${path.join(outDir, MANIFEST_NAME)}`);
  const stats = { webpReady: 0, webpSkipped: 0 };
  const env = { outDir, webp, stats, convertFor: (method) => convert ?? createWebpConverter(method, webp) };
  const targets = [];
  for (const entry of manifest.values()) if (entry.status === 'ok' && entry.sha256 && entry.path && (await needsWebp(entry, env))) targets.push(entry);
  if (!dryRun) {
    let done = 0;
    for (const entry of targets) {
      await makeWebp(entry, env);
      if (++done % 50 === 0) log(`WebP 変換: ${done}/${targets.length}`);
    }
    let prevSources = {};
    try {
      prevSources = JSON.parse(await fs.readFile(path.join(outDir, MANIFEST_NAME), 'utf8')).sources ?? {};
    } catch {
      /* sources は付加情報 */
    }
    if (targets.length > 0) await writeManifest(outDir, manifest, { sources: prevSources });
  }
  const notes = [...new Set(targets.filter((e) => e.webpNote).map((e) => e.webpNote))];
  return { total: manifest.size, targets: targets.length, converted: stats.webpReady, skipped: stats.webpSkipped, notes };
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
    if (env.webp && (await needsWebp(prev, env))) await makeWebp(prev, env);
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

/** Range GET (bytes=0-0) の応答から全体のサイズを読む。署名付き URL は GET 用の署名なので HEAD は 403 になる */
function sizeFromResponse(res) {
  const range = /\/(\d+)\s*$/.exec(res.headers.get('content-range') || '');
  if (range) return Number(range[1]);
  const len = Number(res.headers.get('content-length'));
  return res.status === 200 && Number.isFinite(len) && len > 0 ? len : null;
}

/** ドライラン: 保存済みでないものを (本文を読まずに) 問い合わせ、サイズ見込みを集計する (何も書き込まない) */
async function estimateAsset(asset, env) {
  const { manifest, stats } = env;
  const prev = manifest.get(asset.key);
  if (prev && prev.sourceId === asset.sourceId && (await fileSizeIfExists(env.outDir, prev.path)) === prev.bytes) {
    stats.skipped++;
    return;
  }
  stats.toDownload++;
  try {
    const { res, watch } = await fetchRetry(env, asset.url, { headers: { Range: 'bytes=0-0' } }, `${asset.originalFilename} (サイズ確認)`);
    try {
      await res.body?.cancel?.().catch(() => {});
      const size = res.ok ? sizeFromResponse(res) : null;
      if (size) stats.estimatedBytes += size;
      else stats.unknownSize++;
    } finally {
      watch.stop();
    }
  } catch (err) {
    stats.unknownSize++;
    env.log(`[サイズ確認] ${asset.originalFilename}: ${scrub(err?.message)}`);
  }
}

/* ------------------------------------------------------------------ */
/* 実行                                                                 */
/* ------------------------------------------------------------------ */

export function formatElapsed(ms) {
  const sec = Math.floor(ms / 1000);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = String(sec % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/**
 * pages / databases を辿って画像を保存する (dryRun のときは件数・サイズ見込みだけ)。
 * 走査中は progressIntervalMs ごとに log へ 1 行の進捗 (ページ・ブロック・画像・API の待ち状況・経過時間) を出す。
 * 戻り値: { found, stats, errors, failures, items, elapsedMs, scanMs }
 */
export async function runExport({
  api,
  outDir,
  pages = [],
  databases = [],
  dryRun = false,
  limit = 0,
  concurrency = 4,
  scanConcurrency = 3,
  webp = null, // { copyWebp, maxDim, quality, support } | null
  fetchImpl = globalThis.fetch,
  sleepImpl = sleep,
  convert = null,
  signal,
  log = () => {},
  progressIntervalMs = 3000,
  maxRetries = 5,
  timeoutMs = 30_000,
}) {
  const startedAt = Date.now();
  const manifest = await loadManifest(outDir);
  const bySha = new Map([...manifest.values()].filter((i) => i.sha256 && i.path).map((i) => [i.sha256, i.path]));
  const stats = {
    downloaded: 0,
    skipped: 0,
    failed: 0,
    processed: 0,
    duplicates: 0,
    bytesDownloaded: 0,
    toDownload: 0,
    estimatedBytes: 0,
    unknownSize: 0,
    webpReady: 0,
    webpSkipped: 0,
    failures: [],
  };
  const env = { api, outDir, manifest, bySha, stats, webp, fetchImpl, sleepImpl, convertFor: (method) => convert ?? createWebpConverter(method, webp ?? {}), log, maxRetries, timeoutMs };
  const pool = createLimiter(concurrency);
  const byKind = { image: 0, cover: 0, icon: 0, file: 0, external: 0 };
  const counters = { pages: 0, databases: 0, blocks: 0, rows: 0 };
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

  const progressLine = () => {
    const parts = [`[進捗 ${formatElapsed(Date.now() - startedAt)}]`, `走査: ページ ${counters.pages} / ブロック ${counters.blocks}${counters.rows ? ` / DB行 ${counters.rows}` : ''} / 画像 ${found}`];
    parts.push(dryRun ? `サイズ確認 ${stats.processed}/${found}` : `保存 ${stats.downloaded} / スキップ ${stats.skipped} / 失敗 ${stats.failed}`);
    const st = api.status?.();
    if (st) {
      const slow = st.inflight[0];
      parts.push(`API 実行中 ${st.inflight.length} 件${slow ? ` (最長 ${slow.label} ${Math.floor(slow.ms / 1000)} 秒)` : ''}`);
      if (st.pausedMs > 500) parts.push(`レート制限で待機中 (あと ${Math.ceil(st.pausedMs / 1000)} 秒)`);
      if (st.retries) parts.push(`API 再試行 ${st.retries} 回`);
    }
    return parts.join(' ・ ');
  };

  log(`走査を開始します (${Math.round(progressIntervalMs / 1000)} 秒ごとに進捗を表示。API 待ち ${Math.round(timeoutMs / 1000)} 秒でタイムアウト)`);
  const ticker = setInterval(() => log(progressLine()), progressIntervalMs);
  ticker.unref?.();

  let collected;
  let scanMs = 0;
  const scanStart = Date.now();
  try {
    collected = await collectAssets(api, {
      pages,
      databases,
      shouldStop,
      warn: log,
      concurrency: scanConcurrency,
      counters,
      onAsset: async (asset) => {
        if (shouldStop()) return;
        found++;
        byKind[asset.role === 'block' ? 'image' : asset.role]++;
        byKind[asset.sourceType]++;
        // 取得した URL はすぐ使う。枠が埋まっていれば、枠が空くまでここで走査を止める
        await pool.submit(async () => {
          await (dryRun ? estimateAsset(asset, env) : processAsset(asset, env));
          stats.processed++;
          if (!dryRun && ++sinceFlush >= 25) {
            sinceFlush = 0;
            await flush();
          }
        });
      },
    });
    scanMs = Date.now() - scanStart;
    log(`走査完了 (${formatElapsed(scanMs)}): ページ ${collected.pages} / データベース ${collected.databases} / ブロック ${collected.blocks} / 画像 ${found} 件${collected.errors.length ? ` / 辿れなかった対象 ${collected.errors.length} 件` : ''}`);
    if (stats.processed < found) log(`${dryRun ? 'サイズの確認' : 'ダウンロード'}の完了を待っています (残り ${found - stats.processed} 件)`);
    await pool.drain();
  } finally {
    clearInterval(ticker);
  }
  stats.duplicates = Math.max(0, manifest.size - new Set([...manifest.values()].map((i) => i.sha256)).size);

  if (!dryRun) {
    await flushing;
    await writeManifest(outDir, manifest, { sources, partial: Boolean(signal?.aborted) });
  }
  return {
    found,
    byKind,
    stats,
    pages: collected.pages,
    databases: collected.databases,
    blocks: collected.blocks,
    rows: collected.rows,
    errors: collected.errors,
    failures: stats.failures,
    items: [...manifest.values()],
    scanMs,
    elapsedMs: Date.now() - startedAt,
  };
}
