#!/usr/bin/env node
/**
 * ローカルの元画像フォルダから新規・差し替え分だけを差分 WebP 変換し、
 * src/data/image-visibility.json に従って public / private へ振り分けるスクリプト。
 *
 * 元画像の配置ルール (どちらの配置でも自動認識):
 *   1) <src>/<db>/<rowId>/<n>.{png,jpg,jpeg,webp,gif}   (例: costumes/005cb477fa13/1.png)
 *   2) <src>/<db>/<rowId>_<n>.{png,jpg,jpeg,webp,gif}   (例: costumes/005cb477fa13_1.png)
 *
 * 出力:
 *   <IMAGE_OUT_DIR>/public/<db>/<rowId>/<n>.webp         公開用 R2 バケットへ転送するファイル
 *   <IMAGE_OUT_DIR>/private/<hmac>/<n>.webp              個人用 R2 バケットへ転送するファイル
 *   <IMAGE_OUT_DIR>/state.<db>.json                      差分判定キャッシュ (mtime/size/sha256)
 *   <IMAGE_OUT_DIR>/manifest.<db>.{public,private}.json  アップロード用マニフェスト
 *   <IMAGE_OUT_DIR>/report.<db>.json                     集計レポート (公開物に含めない)
 *   src/data/private/<db>.images.json                    個人用画像パス索引 (.gitignore)
 *   docs/manifests/<db>.public.json                      公開用マニフェスト (コミット対象・公開キーのみ)
 *   src/data/<db>.json                                   公開画像がある場合のみ publicImages を同期
 *
 * 使い方:
 *   npm run images:sync:costumes
 *   node scripts/sync-local-images.mjs --db costumes --src ~/private-images-src --ids 005cb477fa13
 *   node scripts/sync-local-images.mjs --db costumes,costume-types --upload
 *
 * オプション:
 *   --db <list>              対象DB (カンマ区切り。既定: costumes,costume-types)
 *   --src <dir>              元画像ルート (既定: IMAGE_SOURCE_DIR または <IMAGE_OUT_DIR>-src)
 *   --out <dir>              出力先ルート (IMAGE_OUT_DIR と同じ)
 *   --ids <id1,id2,...>      特定の行IDだけ再スキャン・再変換する
 *   --force                  ハッシュ一致でも強制再変換する
 *   --max-dim <px>           WebP の長辺上限 (既定: 1400)
 *   --quality <q>            WebP の品質 (既定: 70)
 *   --upload                 変換後に rclone copy で R2 へ差分アップロードする
 *   --public-remote <spec>   公開用 rclone 送信先 (環境変数 RCLONE_PUBLIC_REMOTE でも指定可)
 *   --private-remote <spec>  個人用 rclone 送信先 (環境変数 RCLONE_PRIVATE_REMOTE でも指定可)
 */

import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { DATA_DIR, parseArgs, readJson, writeJson } from './lib/notion-import.mjs';
import {
  IMAGE_OUT_DIR,
  outDirProblem,
  privateFolder,
  readVisibility,
  visibilityOf,
  writeImageOutputs,
  writeImageReport,
} from './lib/page-images.mjs';

const execFileAsync = promisify(execFile);
const expandHome = (p) => (p === '~' ? os.homedir() : p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p);

/** 常に個人用として扱う DB (image-visibility.json より優先) */
const FORCE_PRIVATE_DBS = new Set(['cards', 'manga', 'stories']);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);

const { option, flag } = parseArgs();
const defaultSrc = path.join(path.dirname(IMAGE_OUT_DIR), `${path.basename(IMAGE_OUT_DIR)}-src`);
const rawSrc = expandHome((option('--src', '') || process.env.IMAGE_SOURCE_DIR || '').trim());
const SRC_ROOT = rawSrc ? path.resolve(rawSrc) : defaultSrc;

const OPT = {
  dbs: option('--db', 'costumes,costume-types')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  ids: new Set(
    option('--ids', '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  ),
  force: flag('--force'),
  maxDim: Number(option('--max-dim', '1400')) || 1400,
  quality: Number(option('--quality', '70')) || 70,
  upload: flag('--upload'),
  publicRemote: option('--public-remote', '') || (process.env.RCLONE_PUBLIC_REMOTE || '').trim(),
  privateRemote: option('--private-remote', '') || (process.env.RCLONE_PRIVATE_REMOTE || '').trim(),
};

let ffmpegChecked = null;
async function hasFfmpeg() {
  if (ffmpegChecked !== null) return ffmpegChecked;
  try {
    await execFileAsync('ffmpeg', ['-version']);
    ffmpegChecked = true;
  } catch {
    ffmpegChecked = false;
    console.warn('警告: ffmpeg が見つからないため、WebP 変換せず元ファイルをそのまま配置します');
  }
  return ffmpegChecked;
}

async function probeSize(file) {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height',
      '-of',
      'csv=p=0:s=x',
      file,
    ]);
    const [w, h] = stdout.trim().split('x').map(Number);
    return w && h ? { width: w, height: h } : {};
  } catch {
    return {};
  }
}

async function sha256File(file) {
  const buf = await fs.readFile(file);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function fileExists(file) {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

/**
 * <SRC_ROOT>/<db>/ 配下をスキャンして { rowId, index, srcPath, relSrc } の配列を返す。
 * - サブフォルダ形式: <db>/<rowId>/<n>.<ext>
 * - フラット形式:     <db>/<rowId>_<n>.<ext>
 */
async function scanSourceImages(db, filterIds) {
  const dbDir = path.join(SRC_ROOT, db);
  let entries;
  try {
    entries = await fs.readdir(dbDir, { withFileTypes: true });
  } catch (e) {
    if (e.code === 'ENOENT') return { exists: false, items: [] };
    throw e;
  }

  const found = [];
  for (const ent of entries) {
    if (ent.name.startsWith('.')) continue;
    if (ent.isDirectory()) {
      const rowId = ent.name;
      if (filterIds.size > 0 && !filterIds.has(rowId)) continue;
      const subDir = path.join(dbDir, rowId);
      const subEntries = await fs.readdir(subDir, { withFileTypes: true });
      const imgs = subEntries
        .filter((f) => f.isFile() && !f.name.startsWith('.') && IMAGE_EXTS.has(path.extname(f.name).toLowerCase()))
        .map((f) => {
          const stem = path.basename(f.name, path.extname(f.name));
          const m = stem.match(/^(\d+)/);
          return { name: f.name, num: m ? Number(m[1]) : Number.POSITIVE_INFINITY };
        })
        .sort((a, b) => a.num - b.num || a.name.localeCompare(b.name, 'en'));
      imgs.forEach((f, i) => {
        const index = Number.isFinite(f.num) && f.num > 0 ? f.num : i + 1;
        found.push({
          rowId,
          index,
          srcPath: path.join(subDir, f.name),
          relSrc: path.posix.join(db, rowId, f.name),
        });
      });
    } else if (ent.isFile()) {
      const ext = path.extname(ent.name).toLowerCase();
      if (!IMAGE_EXTS.has(ext)) continue;
      const stem = path.basename(ent.name, ext);
      const m = stem.match(/^([A-Za-z0-9_-]+)_(\d+)$/);
      if (!m) continue;
      const rowId = m[1];
      const index = Number(m[2]);
      if (filterIds.size > 0 && !filterIds.has(rowId)) continue;
      if (!index || index < 1) continue;
      found.push({
        rowId,
        index,
        srcPath: path.join(dbDir, ent.name),
        relSrc: path.posix.join(db, ent.name),
      });
    }
  }

  found.sort((a, b) => a.rowId.localeCompare(b.rowId) || a.index - b.index || a.relSrc.localeCompare(b.relSrc));
  // 同一 (rowId, index) の重複を検出
  const dedup = new Map();
  for (const item of found) {
    const k = `${item.rowId}/${item.index}`;
    if (dedup.has(k)) {
      console.warn(`警告: ${db} で同一番号の画像が重複しています (${k}): ${item.relSrc} を優先`);
    }
    dedup.set(k, item);
  }
  return { exists: true, items: [...dedup.values()] };
}

async function convertToWebp(srcPath, destPath) {
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  if (await hasFfmpeg()) {
    await execFileAsync('ffmpeg', [
      '-y',
      '-i',
      srcPath,
      '-vf',
      `scale='min(${OPT.maxDim},iw)':'min(${OPT.maxDim},ih)':force_original_aspect_ratio=decrease:flags=lanczos`,
      '-c:v',
      'libwebp',
      '-quality',
      String(OPT.quality),
      '-compression_level',
      '6',
      destPath,
    ]);
    const st = await fs.stat(destPath);
    const size = await probeSize(destPath);
    return { bytes: st.size, ...size };
  }
  await fs.copyFile(srcPath, destPath);
  const st = await fs.stat(destPath);
  return { bytes: st.size };
}

async function syncPublicImagesToDataJson(db, publicImagesMap) {
  const jsonFile = path.join(DATA_DIR, `${db}.json`);
  let rows;
  try {
    rows = JSON.parse(await fs.readFile(jsonFile, 'utf8'));
  } catch {
    return { updated: 0, missing: true };
  }
  if (!Array.isArray(rows)) return { updated: 0, missing: false };

  let updated = 0;
  for (const row of rows) {
    const next = publicImagesMap[row.id];
    const nextNorm = next && Object.keys(next).length > 0 ? next : undefined;
    const prevStr = JSON.stringify(row.publicImages || null);
    const nextStr = JSON.stringify(nextNorm || null);
    if (prevStr !== nextStr) {
      if (nextNorm) row.publicImages = nextNorm;
      else delete row.publicImages;
      updated++;
    }
  }
  if (updated > 0) await writeJson(jsonFile, rows);
  return { updated, missing: false };
}

async function syncOneDb(db, vis) {
  const forcePrivate = FORCE_PRIVATE_DBS.has(db);
  const stateFile = path.join(IMAGE_OUT_DIR, `state.${db}.json`);
  const prevState = await readJson(stateFile, { db, version: 1, entries: {} });
  const prevEntries = prevState.entries || {};

  // 既存データJSONの ID 一覧 (未登録IDの警告用)
  const dbRows = await readJson(path.join(DATA_DIR, `${db}.json`), []);
  const knownIds = new Set(Array.isArray(dbRows) ? dbRows.map((r) => r.id) : []);

  const scanned = await scanSourceImages(db, OPT.ids);
  if (!scanned.exists) {
    console.log(`[${db}] 元画像フォルダが存在しません (${path.join(SRC_ROOT, db)}) — スキップ`);
    return { db, skippedDb: true, publicCount: 0, privateCount: 0 };
  }

  const nextEntries = {};
  // --ids 指定時は対象外IDの既存 state をそのまま引き継ぐ
  if (OPT.ids.size > 0) {
    for (const [k, ent] of Object.entries(prevEntries)) {
      if (!OPT.ids.has(ent.rowId)) nextEntries[k] = ent;
    }
  }

  const stats = {
    rows: 0,
    images: 0,
    public: 0,
    private: 0,
    converted: 0,
    reused: 0,
    removed: 0,
    failed: [],
    origBytes: 0,
    savedBytes: 0,
  };

  const unknownIds = new Set();
  for (const item of scanned.items) {
    if (knownIds.size > 0 && !knownIds.has(item.rowId)) unknownIds.add(item.rowId);

    const key = `${item.rowId}/${item.index}`;
    const v = visibilityOf(vis, { db, rowId: item.rowId, index: item.index, forcePrivate });
    const folder = v === 'private' ? await privateFolder(db, item.rowId) : '';
    const outRel = v === 'public' ? `${db}/${item.rowId}/${item.index}.webp` : `${folder}/${item.index}.webp`;
    const outAbs = path.join(IMAGE_OUT_DIR, v, outRel);

    const st = await fs.stat(item.srcPath);
    const prev = prevEntries[key];
    const outExists = await fileExists(outAbs);

    // 公開範囲が変わった場合は古い側の出力ファイルを掃除
    if (prev && (prev.visibility !== v || prev.outRel !== outRel)) {
      const oldAbs = path.join(IMAGE_OUT_DIR, prev.visibility, prev.outRel);
      await fs.unlink(oldAbs).catch(() => {});
    }

    let needConvert = OPT.force || !prev || !outExists || prev.visibility !== v || prev.outRel !== outRel;
    let sha256 = prev?.sha256 || '';

    if (!needConvert) {
      if (prev.mtimeMs === st.mtimeMs && prev.size === st.size) {
        // mtime & size 一致 → ハッシュ計算もスキップ
        needConvert = false;
      } else {
        sha256 = await sha256File(item.srcPath);
        needConvert = sha256 !== prev.sha256;
      }
    }

    if (needConvert) {
      if (!sha256) sha256 = await sha256File(item.srcPath);
      try {
        const res = await convertToWebp(item.srcPath, outAbs);
        stats.converted++;
        stats.origBytes += st.size;
        stats.savedBytes += res.bytes || 0;
        nextEntries[key] = {
          rowId: item.rowId,
          index: item.index,
          relSrc: item.relSrc,
          mtimeMs: st.mtimeMs,
          size: st.size,
          sha256,
          visibility: v,
          outRel,
          bytes: res.bytes ?? null,
          width: res.width ?? null,
          height: res.height ?? null,
        };
      } catch (err) {
        console.error(`エラー: 変換失敗 (${item.relSrc}): ${err.message}`);
        stats.failed.push(item.relSrc);
      }
    } else {
      stats.reused++;
      nextEntries[key] = {
        ...prev,
        mtimeMs: st.mtimeMs,
        size: st.size,
        sha256: sha256 || prev.sha256,
      };
    }
  }

  // 削除された元画像の出力ファイルを掃除
  for (const [key, prev] of Object.entries(prevEntries)) {
    if (OPT.ids.size > 0 && !OPT.ids.has(prev.rowId)) continue;
    if (!nextEntries[key]) {
      const oldAbs = path.join(IMAGE_OUT_DIR, prev.visibility, prev.outRel);
      await fs.unlink(oldAbs).catch(() => {});
      stats.removed++;
    }
  }

  if (unknownIds.size > 0) {
    console.warn(`警告: [${db}] src/data/${db}.json に存在しない ID の画像があります: ${[...unknownIds].join(', ')}`);
  }

  // マニフェスト・インデックス組み立て (全エントリを ID → index 順で決定論的に並べる)
  const sortedEntries = Object.values(nextEntries).sort(
    (a, b) => a.rowId.localeCompare(b.rowId) || a.index - b.index,
  );
  const publicImages = {};
  const privateImages = {};
  const manifest = { public: [], private: [] };
  const rowSet = new Set();

  for (const ent of sortedEntries) {
    rowSet.add(ent.rowId);
    stats.images++;
    stats[ent.visibility]++;
    (ent.visibility === 'public' ? (publicImages[ent.rowId] ??= {}) : (privateImages[ent.rowId] ??= {}))[
      String(ent.index)
    ] = ent.outRel;
    manifest[ent.visibility].push({
      path: ent.outRel,
      rowId: ent.rowId,
      index: ent.index,
      bytes: ent.bytes ?? null,
      ...(ent.width ? { width: ent.width, height: ent.height } : {}),
    });
  }
  stats.rows = rowSet.size;

  const plan = { publicImages, privateImages, manifest, stats };
  await writeImageOutputs({ db, plan, extra: { sourceMode: 'local-diff' } });
  await writeImageReport({ db, plan, extra: { sourceMode: 'local-diff' } });
  await fs.mkdir(IMAGE_OUT_DIR, { recursive: true });
  await fs.writeFile(
    stateFile,
    `${JSON.stringify({ db, version: 1, updatedAt: new Date().toISOString(), entries: nextEntries }, null, 2)}\n`,
  );

  // 公開可能な DB のみ src/data/<db>.json の publicImages を同期
  let jsonSynced = 0;
  if (!forcePrivate) {
    const syncRes = await syncPublicImagesToDataJson(db, publicImages);
    jsonSynced = syncRes.updated;
  }

  console.log(
    `[${db}] 合計 ${stats.images} 枚 (新規/更新 ${stats.converted} / 再利用 ${stats.reused} / 削除 ${stats.removed} / 失敗 ${stats.failed.length})` +
      (jsonSynced > 0 ? ` / ${db}.json の publicImages 更新 ${jsonSynced} 行` : ''),
  );
  return { db, skippedDb: false, publicCount: stats.public, privateCount: stats.private, failed: stats.failed.length };
}

function runCommandInherit(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit' });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exited with code ${code}`));
    });
  });
}

async function runRcloneUpload({ hasPublic, hasPrivate }) {
  if (hasPublic) {
    if (!OPT.publicRemote) {
      console.warn('警告: --upload 指定ですが公開用リモート (RCLONE_PUBLIC_REMOTE / --public-remote) が未設定のためスキップ');
    } else {
      console.log(`rclone copy (public) -> ${OPT.publicRemote}`);
      await runCommandInherit('rclone', ['copy', path.join(IMAGE_OUT_DIR, 'public'), OPT.publicRemote, '--fast-list']);
    }
  }
  if (hasPrivate) {
    if (!OPT.privateRemote) {
      console.warn('警告: --upload 指定ですが個人用リモート (RCLONE_PRIVATE_REMOTE / --private-remote) が未設定のためスキップ');
    } else {
      console.log(`rclone copy (private) -> ${OPT.privateRemote}`);
      await runCommandInherit('rclone', ['copy', path.join(IMAGE_OUT_DIR, 'private'), OPT.privateRemote, '--fast-list']);
    }
  }
}

async function main() {
  const srcProblem = outDirProblem(SRC_ROOT);
  if (srcProblem) {
    console.error(`エラー: 元画像フォルダ (${SRC_ROOT}) は使えません: ${srcProblem}`);
    process.exit(1);
  }

  console.log(`元画像ルート: ${SRC_ROOT}`);
  console.log(`出力先ルート: ${IMAGE_OUT_DIR}`);
  if (OPT.ids.size > 0) console.log(`対象 ID 絞り込み: ${[...OPT.ids].join(', ')}`);

  const vis = await readVisibility();
  const results = [];
  for (const db of OPT.dbs) {
    results.push(await syncOneDb(db, vis));
  }

  const totalFailed = results.reduce((acc, r) => acc + (r.failed || 0), 0);
  if (OPT.upload) {
    await runRcloneUpload({
      hasPublic: results.some((r) => r.publicCount > 0),
      hasPrivate: results.some((r) => r.privateCount > 0),
    });
  }

  if (totalFailed > 0) {
    console.error(`エラー: ${totalFailed} 件の画像変換に失敗しました`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
