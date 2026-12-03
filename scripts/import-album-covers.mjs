#!/usr/bin/env node
/**
 * アルバムのジャケット画像 (ローカルフォルダ) を、アルバムDBの行と突き合わせて WebP に変換し、
 * R2 個人用バケットにアップロードできる形で <出力先>/private/ に出力する (出力先は --out / 環境変数 IMAGE_OUT_DIR で変更可。既定 image-out/)。
 *
 *   npm run images:albums -- --src "<…/SideMアルバムDB>"
 *
 * - **ジャケットは常に個人用**。出力は image-out/private/ (.gitignore) と src/data/private/albums.images.json (.gitignore) だけで、
 *   画像・パスはリポジトリにも公開サイトにも入りません。
 * - 想定するフォルダ構成: <src>/<アルバム名のフォルダ>/<ファイル名>.jpg (1フォルダ1枚程度)。
 *   フォルダ名を主キーに、NFC/NFD・全角半角・記号・空白を正規化して albums.json の名前と照合します。画像のファイル名は照合に使いません。
 *   Notion エクスポートの外枠フォルダ (SideMアルバムDB) を含む親フォルダを渡してもかまいません。
 * - 照合の優先順: 名前一致 → フォルダ名に含まれるアルバムID → 先頭一致 (一意なときだけ) → ルート直置きファイル名。
 * - 突き合わせ不能なフォルダ・ジャケットのないアルバム・フォルダ内に複数枚あった場合は、コンソールと image-out/report.albums.json に出力します。
 *
 * オプション:
 *   --src <dir>        ジャケットのフォルダ (必須)
 *   --out <dir>        出力先 (環境変数 IMAGE_OUT_DIR でも可。既定 image-out/)。リポジトリ外 (例: ~/private-images) を推奨
 *   --dry-run          照合結果のレポートだけ出し、変換・出力はしない
 *   --max-dim <px>     長辺の上限 (既定 1000。ジャケットは正方形が多く、一覧のサムネイルと詳細表示に十分な大きさ)
 *   --quality <1-100>  WebP の品質 (既定 80)
 *   --all-images       フォルダ内に複数枚あるとき全て出力する (既定は最大サイズの1枚だけ)
 *   --force            変換済みでも作り直す
 *   --albums <file>    アルバムのデータ (既定 src/data/albums.json)
 *
 * 必要なもの: Node 22 以上と ffmpeg (macOS: brew install ffmpeg)
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, parseArgs, readJson } from './lib/notion-import.mjs';
import { IMAGE_OUT_DIR, privateFolder, writeImageOutputs } from './lib/page-images.mjs';
import { convertToWebp, ensureFfmpeg, matchFolders, scanImageFolders } from './lib/local-images.mjs';

const { option, flag } = parseArgs();
const OPT = {
  src: option('--src', ''),
  albums: option('--albums', path.join(DATA_DIR, 'albums.json')),
  dryRun: flag('--dry-run'),
  maxDim: Number(option('--max-dim', '1000')),
  quality: Number(option('--quality', '80')),
  allImages: flag('--all-images'),
  force: flag('--force'),
};

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)}MB`;

async function main() {
  if (!OPT.src) {
    console.error('使い方: npm run images:albums -- --src "<…/SideMアルバムDB>" [--dry-run] [--max-dim 1000] [--quality 80] [--all-images] [--force]');
    process.exit(1);
  }
  const albums = await readJson(OPT.albums, []);
  if (albums.length === 0) throw new Error(`アルバムのデータがありません: ${OPT.albums} (先に npm run import:music)`);
  if (!OPT.dryRun && !(await ensureFfmpeg())) throw new Error('ffmpeg が見つかりません。インストールしてください (macOS: brew install ffmpeg)');

  const scan = await scanImageFolders(OPT.src, { wrapperHint: 'SideMアルバムDB' });
  const totalFiles = scan.folders.reduce((n, f) => n + f.files.length, 0);
  console.log(`フォルダ: ${scan.root}`);
  console.log(`  画像 ${totalFiles} 枚 / サブフォルダ ${scan.folders.filter((f) => f.name).length} 個 / ルート直置き ${scan.folders.find((f) => !f.name)?.files.length ?? 0} 枚`);
  if (totalFiles === 0) throw new Error('画像が見つかりません。--src のパスを確認してください');

  const rows = albums.map((a) => ({ id: a.id, name: a.name, altNames: a.altNames }));
  const { matches, ambiguous, unmatchedFolders, rootUnmatched } = matchFolders(rows, scan.folders);

  // 採用する画像を決める (既定は最大サイズの1枚。--all-images なら全て、大きい順)
  const plan = { publicImages: {}, privateImages: {}, manifest: { public: [], private: [] } };
  const report = {
    generatedAt: new Date().toISOString(),
    src: scan.root,
    options: { maxDim: OPT.maxDim, quality: OPT.quality, allImages: OPT.allImages, dryRun: OPT.dryRun },
    totals: { albums: albums.length, imageFiles: totalFiles, matchedAlbums: matches.size },
    byMethod: {},
    multiImage: [],
    skippedImages: [],
    albumsWithoutImage: [],
    unmatchedFolders,
    unmatchedRootFiles: rootUnmatched.map((f) => f.rel),
    ambiguousFolders: ambiguous.map((a) => ({ folder: a.folder, albums: a.rows.map((id) => albums.find((x) => x.id === id)?.name ?? id) })),
    failed: [],
    converted: 0,
    reused: 0,
    bytesIn: 0,
    bytesOut: 0,
  };

  const jobs = [];
  for (const album of albums) {
    const m = matches.get(album.id);
    if (!m) {
      report.albumsWithoutImage.push({ id: album.id, name: album.name });
      continue;
    }
    report.byMethod[m.method] = (report.byMethod[m.method] ?? 0) + 1;
    const files = [...m.files].sort((a, b) => b.size - a.size || a.rel.localeCompare(b.rel));
    const chosen = OPT.allImages ? files : files.slice(0, 1);
    if (files.length > 1) {
      report.multiImage.push({ id: album.id, name: album.name, folder: m.folder, adopted: chosen.map((f) => f.rel), skipped: files.slice(chosen.length).map((f) => f.rel) });
      report.skippedImages.push(...files.slice(chosen.length).map((f) => f.rel));
    }
    const folder = await privateFolder('albums', album.id);
    chosen.forEach((file, i) => {
      const n = i + 1;
      const rel = `${folder}/${n}.webp`;
      (plan.privateImages[album.id] ??= {})[n] = rel;
      const entry = { path: rel, rowId: album.id, index: n, source: file.rel, bytes: null };
      plan.manifest.private.push(entry);
      jobs.push({ file, rel, entry });
    });
  }

  if (!OPT.dryRun) {
    const outRoot = path.join(IMAGE_OUT_DIR, 'private');
    for (const job of jobs) {
      const dest = path.join(outRoot, job.rel);
      report.bytesIn += job.file.size;
      try {
        const [s, d] = await Promise.all([fs.stat(job.file.abs), fs.stat(dest).catch(() => null)]);
        if (!OPT.force && d && d.mtimeMs >= s.mtimeMs) {
          job.entry.bytes = d.size;
          report.reused++;
        } else {
          const out = await convertToWebp(job.file.abs, dest, { maxDim: OPT.maxDim, quality: OPT.quality });
          Object.assign(job.entry, { bytes: out.bytes, width: out.width, height: out.height });
          report.converted++;
        }
        report.bytesOut += job.entry.bytes ?? 0;
      } catch (e) {
        job.entry.failed = true;
        report.failed.push({ source: job.file.rel, error: String(e.message).split('\n')[0] });
      }
    }
    // 変換に失敗したものは索引から外す (表示側でプレースホルダーになる)
    for (const job of jobs) {
      if (job.entry.failed) {
        delete plan.privateImages[job.entry.rowId]?.[job.entry.index];
        if (plan.privateImages[job.entry.rowId] && Object.keys(plan.privateImages[job.entry.rowId]).length === 0) delete plan.privateImages[job.entry.rowId];
      }
    }
    await writeImageOutputs({ db: 'albums', plan, extra: { source: 'local-folder' } });
    await fs.writeFile(path.join(IMAGE_OUT_DIR, 'report.albums.json'), `${JSON.stringify(report, null, 2)}\n`);
  }

  console.log(`\n== 結果${OPT.dryRun ? ' (dry-run: 変換・出力なし)' : ''} ==`);
  console.log(`ジャケットあり ${matches.size} / ${albums.length} アルバム (照合方法: ${Object.entries(report.byMethod).map(([k, v]) => `${k} ${v}`).join(', ') || 'なし'})`);
  if (!OPT.dryRun) {
    console.log(`変換 ${report.converted} / 変換済みで再利用 ${report.reused} / 失敗 ${report.failed.length}`);
    console.log(`サイズ: ${mb(report.bytesIn)} → ${mb(report.bytesOut)} (長辺 ${OPT.maxDim}px 以内, WebP q${OPT.quality})`);
  }
  if (report.multiImage.length) {
    console.log(`\nフォルダ内に複数枚あったアルバム: ${report.multiImage.length} 件 (${OPT.allImages ? '全て採用' : '最大サイズの1枚を採用'})`);
    for (const m of report.multiImage.slice(0, 10)) console.log(`  - ${m.name}\n      採用: ${m.adopted.join(', ')}\n      未採用: ${m.skipped.join(', ') || '(なし)'}`);
  }
  if (report.unmatchedFolders.length) {
    console.log(`\n突き合わせできなかったフォルダ: ${report.unmatchedFolders.length} 件`);
    for (const u of report.unmatchedFolders.slice(0, 20)) {
      console.log(`  - ${u.folder} (${u.files} 枚)${u.candidates.length ? `\n      近い候補: ${u.candidates.map((c) => `${c.name} [${c.score}]`).join(' / ')}` : ''}`);
    }
  }
  if (report.ambiguousFolders.length) {
    console.log(`\n複数のアルバムに該当して決められなかったフォルダ: ${report.ambiguousFolders.length} 件`);
    for (const a of report.ambiguousFolders) console.log(`  - ${a.folder}: ${a.albums.join(' / ')}`);
  }
  if (report.unmatchedRootFiles.length) console.log(`\nルート直置きで突き合わせできなかった画像: ${report.unmatchedRootFiles.length} 枚 (${report.unmatchedRootFiles.slice(0, 5).join(', ')}…)`);
  console.log(`\nジャケットのないアルバム: ${report.albumsWithoutImage.length} 件${report.albumsWithoutImage.length ? ' (一覧は report.albums.json)' : ''}`);
  if (report.failed.length) for (const f of report.failed.slice(0, 10)) console.log(`  変換失敗: ${f.source}: ${f.error}`);
  if (!OPT.dryRun) {
    console.log(`\n出力: ${path.join(IMAGE_OUT_DIR, 'private')} / manifest.albums.private.json / report.albums.json`);
    console.log(`次: R2 個人用バケットへアップロード (例) rclone copy "${path.join(IMAGE_OUT_DIR, 'private')}" r2:okoge-private --progress`);
  }
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
