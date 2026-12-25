#!/usr/bin/env node
/**
 * `.notion-assets` に保存済みの Notion 画像を衣装 DB の行へ紐づけ、R2 へ上げる共通形式 (WebP) にする。
 * Notion API も原本の再ダウンロードも行わない。
 * 並びは `.notion-assets/image-order.json`（画面上のブロック順。`npm run images:costumes:order` で更新）。
 * ファイルが無い画像はダウンロード時刻順のままにする。
 *
 *   npm run images:costumes:notion -- --dry-run
 *   npm run images:costumes:notion
 *   npm run images:costumes:notion -- --upload
 *
 * 出力 (画像本体と個人用索引はコミットしない):
 *   <IMAGE_OUT_DIR>/public|private/…webp
 *   <IMAGE_OUT_DIR>/manifest.costumes.{public,private}.json
 *   <IMAGE_OUT_DIR>/report.costumes.json
 *   <IMAGE_OUT_DIR>/state.costumes.notion-assets.json
 *   src/data/private/costumes.images.json
 * 公開画像があるときだけ src/data/costumes.json の publicImages と docs/manifests/costumes.public.json を更新する。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { planNotionCostumeImages } from './lib/notion-costume-images.mjs';
import { blockOrderMap, normalizeBlockId } from './lib/notion-image-order.mjs';
import { DATA_DIR, REPO_ROOT, parseArgs, readJson, writeJson } from './lib/notion-import.mjs';
import { mapLimit } from './lib/notion-public.mjs';
import {
  IMAGE_OUT_DIR,
  privateFolder,
  readVisibility,
  visibilityOf,
  writeImageOutputs,
  writeImageReport,
} from './lib/page-images.mjs';
import { createWebpConverter, detectWebpSupport, parseImageSize, webpAdvice } from './lib/webp.mjs';

const { option, flag } = parseArgs();
const DB = option('--db', 'costumes');
const ASSETS = path.resolve(option('--assets', path.join(REPO_ROOT, '.notion-assets')));
const OPT = {
  dryRun: flag('--dry-run'),
  force: flag('--force'),
  maxDim: Number(option('--max-dim', '1400')) || 1400,
  quality: Number(option('--quality', '70')) || 70,
  concurrency: Math.max(1, Number(option('--concurrency', '4')) || 4),
  limit: Math.max(0, Number(option('--limit', '0')) || 0),
  ids: new Set(
    option('--ids', '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  ),
  upload: flag('--upload'),
  publicRemote: option('--public-remote', '') || (process.env.RCLONE_PUBLIC_REMOTE || '').trim(),
  privateRemote: option('--private-remote', '') || (process.env.RCLONE_PRIVATE_REMOTE || '').trim(),
};

const STATE_FILE = path.join(IMAGE_OUT_DIR, `state.${DB}.notion-assets.json`);

function assetAbs(rel) {
  const abs = path.resolve(ASSETS, rel);
  const root = path.resolve(ASSETS) + path.sep;
  if (!abs.startsWith(root)) throw new Error(`manifest の path が出力先の外を指しています: ${rel}`);
  return abs;
}

async function fileExists(file) {
  try {
    await fs.stat(file);
    return true;
  } catch {
    return false;
  }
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

async function syncPublicImages(publicImages) {
  const jsonFile = path.join(DATA_DIR, `${DB}.json`);
  const rows = await readJson(jsonFile, null);
  if (!Array.isArray(rows)) return 0;
  let updated = 0;
  for (const row of rows) {
    const next = publicImages[row.id];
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
  return updated;
}

async function main() {
  if (DB !== 'costumes' && DB !== 'costume-types') {
    throw new Error('--db は costumes または costume-types です');
  }
  const manifestPath = path.join(ASSETS, 'manifest.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const rows = await readJson(path.join(DATA_DIR, `${DB}.json`), []);
  if (!Array.isArray(rows) || rows.length === 0) throw new Error(`${DB}.json を読めません`);
  let known = new Set(rows.map((r) => r.id));
  if (OPT.ids.size > 0) known = new Set([...known].filter((id) => OPT.ids.has(id)));

  const orderDoc = await readJson(path.join(ASSETS, 'image-order.json'), null);
  const blockOrder = blockOrderMap(orderDoc?.pages);
  const { planned: allPlanned, skipped, rows: rowCount } = planNotionCostumeImages(manifest.items, known, blockOrder);
  const planned = OPT.limit > 0 ? allPlanned.slice(0, OPT.limit) : allPlanned;
  const uniqueSha = new Set(allPlanned.map((p) => p.sha256)).size;
  const origBytes = allPlanned.reduce((sum, p) => sum + p.bytes, 0);
  const ranked = blockOrder.size === 0 ? 0 : allPlanned.filter((p) => blockOrder.has(normalizeBlockId(p.blockId))).length;
  console.log(
    `[${DB}] 行 ${rowCount} / 画像 ${allPlanned.length} 枚 (原本 ${(origBytes / (1024 * 1024)).toFixed(1)} MiB・内容の種類 ${uniqueSha}) / Notion の表示順 ${ranked} 枚`,
  );
  console.log(
    `対象外: 画像ブロック以外 ${skipped.notBlock} / このDBの行ではない ${skipped.unknownPage} / 失敗 ${skipped.notOk} / パス不足 ${skipped.missingFileMeta}`,
  );
  if (OPT.limit > 0) console.log(`--limit ${OPT.limit} のため先頭 ${planned.length} 枚だけ処理し、索引は書き換えません`);
  if (OPT.dryRun) return;

  await fs.access(path.join(ASSETS, 'files')).catch(() => {
    throw new Error(`原本フォルダがありません: ${path.join(ASSETS, 'files')}`);
  });
  const support = await detectWebpSupport();
  const advice = webpAdvice(support);
  if (!support.method) throw new Error(advice.message);
  console.error(advice.message);
  const convert = createWebpConverter(support.method);
  // 個人用パスの鍵を並列変換の前に一度だけ作る
  await privateFolder(DB, rows[0].id);

  const vis = await readVisibility();
  const prevState = await readJson(STATE_FILE, { entries: {} });
  const settingsMatch = prevState.maxDim === OPT.maxDim && prevState.quality === OPT.quality;
  const entries = settingsMatch && !OPT.force ? { ...(prevState.entries || {}) } : {};
  const shaOut = new Map();
  for (const ent of Object.values(entries)) {
    if (!ent?.sha256 || !ent.outRel || !ent.visibility) continue;
    const abs = path.join(IMAGE_OUT_DIR, ent.visibility, ent.outRel);
    if (!shaOut.has(ent.sha256) && (await fileExists(abs))) shaOut.set(ent.sha256, { abs, width: ent.width, height: ent.height, bytes: ent.bytes });
  }
  // 連番の入れ替えで、コピー元の WebP を別の連番が上書きしないように内容ハッシュ単位で退避する
  const cacheDir = path.join(IMAGE_OUT_DIR, '.webp-cache');
  await fs.mkdir(cacheDir, { recursive: true });
  await mapLimit([...shaOut.entries()], OPT.concurrency, async ([sha, info]) => {
    const dest = path.join(cacheDir, `${sha}.webp`);
    if (!(await fileExists(dest))) await fs.copyFile(info.abs, dest);
    shaOut.set(sha, { ...info, abs: dest });
  });

  const stats = { converted: 0, reused: 0, copied: 0, failed: [], origBytes: 0, savedBytes: 0 };
  const nextEntries = {};
  let done = 0;

  let flushChain = Promise.resolve();
  const flushState = () => {
    const run = flushChain.then(async () => {
      await fs.mkdir(IMAGE_OUT_DIR, { recursive: true });
      await fs.writeFile(
        STATE_FILE,
        `${JSON.stringify({ db: DB, version: 1, maxDim: OPT.maxDim, quality: OPT.quality, updatedAt: new Date().toISOString(), entries: { ...entries, ...nextEntries } }, null, 2)}\n`,
      );
    });
    flushChain = run.catch(() => {});
    return run;
  };

  await mapLimit(planned, OPT.concurrency, async (item) => {
    const key = `${item.rowId}/${item.index}`;
    const v = visibilityOf(vis, { db: DB, rowId: item.rowId, index: item.index, forcePrivate: false });
    const folder = v === 'private' ? await privateFolder(DB, item.rowId) : '';
    const outRel = v === 'public' ? `${DB}/${item.rowId}/${item.index}.webp` : `${folder}/${item.index}.webp`;
    const outAbs = path.join(IMAGE_OUT_DIR, v, outRel);
    const prev = entries[key];
    const canReuse = prev && prev.sha256 === item.sha256 && prev.outRel === outRel && prev.visibility === v && (await fileExists(outAbs));

    try {
      let width = prev?.width ?? null;
      let height = prev?.height ?? null;
      let bytes = prev?.bytes ?? null;
      if (canReuse) {
        stats.reused++;
      } else {
        const src = assetAbs(item.path);
        await fs.stat(src);
        const cached = shaOut.get(item.sha256);
        await fs.mkdir(path.dirname(outAbs), { recursive: true });
        if (cached && (await fileExists(cached.abs)) && path.resolve(cached.abs) !== path.resolve(outAbs)) {
          await fs.copyFile(cached.abs, outAbs);
          width = cached.width ?? null;
          height = cached.height ?? null;
          bytes = cached.bytes ?? (await fs.stat(outAbs)).size;
          stats.copied++;
        } else {
          await convert(src, outAbs, { maxDim: OPT.maxDim, quality: OPT.quality });
          const outBuf = await fs.readFile(outAbs);
          const size = parseImageSize(outBuf);
          width = size?.width || null;
          height = size?.height || null;
          bytes = outBuf.length;
          shaOut.set(item.sha256, { abs: outAbs, width, height, bytes });
          stats.converted++;
          stats.origBytes += item.bytes;
          stats.savedBytes += bytes || 0;
        }
      }
      nextEntries[key] = {
        rowId: item.rowId,
        index: item.index,
        key: item.key,
        blockId: item.blockId,
        sha256: item.sha256,
        visibility: v,
        outRel,
        bytes,
        width,
        height,
      };
    } catch (err) {
      stats.failed.push(`${key}: ${err.message}`);
      console.error(`エラー: ${key}: ${err.message}`);
    }
    done++;
    if (done % 100 === 0) {
      console.error(`変換 ${done}/${planned.length} (新規 ${stats.converted} / 複製 ${stats.copied} / 再利用 ${stats.reused} / 失敗 ${stats.failed.length})`);
      await flushState();
    }
  });
  await flushState();

  if (OPT.limit > 0) {
    console.log(`先頭 ${planned.length} 枚を変換しました。索引は --limit なしの実行で書きます`);
    if (stats.failed.length > 0) process.exitCode = 1;
    return;
  }

  const finalEntries = OPT.ids.size > 0 ? { ...entries, ...nextEntries } : { ...nextEntries };
  if (OPT.ids.size > 0) {
    for (const key of Object.keys(finalEntries)) {
      const rowId = key.split('/')[0];
      if (OPT.ids.has(rowId) && !nextEntries[key]) delete finalEntries[key];
    }
  }
  for (const ent of Object.values(prevState.entries || {})) {
    const kept = Object.values(finalEntries).some((e) => e.visibility === ent.visibility && e.outRel === ent.outRel);
    if (!kept && ent.visibility && ent.outRel) {
      await fs.unlink(path.join(IMAGE_OUT_DIR, ent.visibility, ent.outRel)).catch(() => {});
    }
  }
  await fs.writeFile(
    STATE_FILE,
    `${JSON.stringify({ db: DB, version: 1, maxDim: OPT.maxDim, quality: OPT.quality, updatedAt: new Date().toISOString(), entries: finalEntries }, null, 2)}\n`,
  );

  const publicImages = {};
  const privateImages = {};
  const manifestOut = { public: [], private: [] };
  const sorted = Object.values(finalEntries).sort((a, b) => a.rowId.localeCompare(b.rowId) || a.index - b.index);
  for (const ent of sorted) {
    (ent.visibility === 'public' ? (publicImages[ent.rowId] ??= {}) : (privateImages[ent.rowId] ??= {}))[String(ent.index)] = ent.outRel;
    manifestOut[ent.visibility].push({
      path: ent.outRel,
      rowId: ent.rowId,
      index: ent.index,
      bytes: ent.bytes ?? null,
      ...(ent.width ? { width: ent.width, height: ent.height } : {}),
    });
  }

  const pubFile = path.join(REPO_ROOT, 'docs', 'manifests', `${DB}.public.json`);
  const prevPub = await fs.readFile(pubFile, 'utf8').catch(() => '');
  const plan = {
    publicImages,
    privateImages,
    manifest: manifestOut,
    stats: {
      rows: new Set(sorted.map((e) => e.rowId)).size,
      images: sorted.length,
      public: manifestOut.public.length,
      private: manifestOut.private.length,
      converted: stats.converted,
      copied: stats.copied,
      reused: stats.reused,
      failed: stats.failed,
      origBytes: stats.origBytes,
      savedBytes: stats.savedBytes,
    },
  };
  await writeImageOutputs({ db: DB, plan, extra: { sourceMode: 'notion-assets', format: 'webp', maxDim: OPT.maxDim, quality: OPT.quality } });
  await writeImageReport({ db: DB, plan, extra: { sourceMode: 'notion-assets', assets: ASSETS } });

  const afterPub = JSON.parse(await fs.readFile(pubFile, 'utf8'));
  let prevFiles = null;
  try {
    prevFiles = JSON.parse(prevPub).files;
  } catch {
    prevFiles = null;
  }
  if (prevPub && prevFiles && JSON.stringify(prevFiles) === JSON.stringify(afterPub.files)) {
    await fs.writeFile(pubFile, prevPub);
  }

  let jsonSynced = 0;
  if (manifestOut.public.length > 0 || rows.some((r) => r.publicImages)) jsonSynced = await syncPublicImages(publicImages);

  console.log(
    `[${DB}] WebP ${sorted.length} 枚 (新規 ${stats.converted} / 同じ内容を複製 ${stats.copied} / 再利用 ${stats.reused} / 失敗 ${stats.failed.length})` +
      (jsonSynced > 0 ? ` / ${DB}.json の publicImages 更新 ${jsonSynced} 行` : ''),
  );
  console.log(`出力: ${IMAGE_OUT_DIR}`);
  if (stats.converted > 0) {
    console.log(`今回変換した分: ${(stats.origBytes / (1024 * 1024)).toFixed(1)} MiB → ${(stats.savedBytes / (1024 * 1024)).toFixed(1)} MiB`);
  }

  if (OPT.upload) {
    if (manifestOut.public.length > 0 && OPT.publicRemote) {
      console.log(`rclone copy (public) -> ${OPT.publicRemote}`);
      await runCommandInherit('rclone', ['copy', path.join(IMAGE_OUT_DIR, 'public'), OPT.publicRemote, '--fast-list']);
    } else if (manifestOut.public.length > 0) {
      console.warn('警告: 公開画像はありますが RCLONE_PUBLIC_REMOTE / --public-remote が未設定のためアップロードをスキップしました');
    }
    if (manifestOut.private.length > 0 && OPT.privateRemote) {
      console.log(`rclone copy (private) -> ${OPT.privateRemote}`);
      await runCommandInherit('rclone', ['copy', path.join(IMAGE_OUT_DIR, 'private'), OPT.privateRemote, '--fast-list']);
    } else if (manifestOut.private.length > 0) {
      console.warn('警告: 個人用画像はありますが RCLONE_PRIVATE_REMOTE / --private-remote が未設定のためアップロードをスキップしました');
    }
  }

  if (stats.failed.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
