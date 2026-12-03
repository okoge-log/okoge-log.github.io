/**
 * ローカルフォルダの画像 (例: Notion エクスポートのジャケット) を DB の行と突き合わせ、WebP に変換する共通部品。
 * フォルダ構成の実物が事前に分からなくても使えるよう、複数の命名パターンを順に試す。
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.heic', '.heif', '.tif', '.tiff', '.bmp']);

/**
 * 比較用の正規化: NFKC (NFC/NFD の差・全角半角の差を吸収) → 小文字 → 文字と数字以外 (記号・空白・アンダースコア・波ダッシュなど) を除去。
 * Notion エクスポートが末尾に付ける 32 桁の ID や macOS 表示上の省略記号は先に取り除く。
 */
export function normKey(input) {
  return String(input ?? '')
    .normalize('NFKC')
    .replace(/[\s_-]*[0-9a-f]{32}$/i, '')
    .replace(/[…]|\.{3}/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** 末尾に「…」が付いた (省略表示をそのままコピーした) 名前か */
export const isTruncated = (input) => /(…|\.{3})\s*$/.test(String(input ?? '').normalize('NFKC'));

/** 文字バイグラムの Dice 係数 (0〜1)。突き合わせ不能なフォルダの近い候補を示すために使う */
export function similarity(a, b) {
  const x = normKey(a);
  const y = normKey(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const grams = (s) => {
    const m = new Map();
    for (let i = 0; i < s.length - 1; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) ?? 0) + 1);
    return m;
  };
  const gx = grams(x);
  const gy = grams(y);
  let hit = 0;
  for (const [g, n] of gx) hit += Math.min(n, gy.get(g) ?? 0);
  return (2 * hit) / Math.max(1, x.length - 1 + (y.length - 1));
}

async function walk(dir, out = []) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await walk(p, out);
    else if (IMAGE_EXTS.has(path.extname(e.name).toLowerCase())) out.push(p);
  }
  return out;
}

/**
 * 画像を「最初のフォルダ名」ごとにまとめる。
 * - root 直下に画像があれば folder '' (ルート直置き) に入る
 * - 「SideMアルバムDB」のようなエクスポートの外枠フォルダが root の下にあれば、その中を対象にする (hint: 外枠フォルダ名の一部)
 * 戻り値: { root, folders: [{ name, files: [{ abs, rel, size, ext }] }] }
 */
export async function scanImageFolders(root, { wrapperHint = '' } = {}) {
  let base = path.resolve(root);
  const stat = await fs.stat(base).catch(() => null);
  if (!stat?.isDirectory()) throw new Error(`フォルダが見つかりません: ${root}`);
  if (wrapperHint) {
    const top = await fs.readdir(base, { withFileTypes: true });
    const wrapper = top.find((e) => e.isDirectory() && normKey(e.name).includes(normKey(wrapperHint)));
    if (wrapper && normKey(path.basename(base)) !== normKey(wrapperHint)) {
      base = path.join(base, wrapper.name);
    }
  }
  const files = await walk(base);
  const byFolder = new Map();
  for (const abs of files) {
    const rel = path.relative(base, abs);
    const parts = rel.split(path.sep);
    const name = parts.length > 1 ? parts[0] : '';
    const size = (await fs.stat(abs)).size;
    if (!byFolder.has(name)) byFolder.set(name, []);
    byFolder.get(name).push({ abs, rel: parts.join('/'), size, ext: path.extname(abs).toLowerCase() });
  }
  return { root: base, folders: [...byFolder].map(([name, list]) => ({ name, files: list })) };
}

/**
 * フォルダと行 (アルバム等) の突き合わせ。優先順:
 *   1. exact : フォルダ名の正規化が行の名前の正規化と一致 (主キー)
 *   2. id    : フォルダ名に行のID (12桁 / 32桁) が含まれる (Notion エクスポートの「名前 <ID>」形式)
 *   3. prefix: 一方が他方の先頭一致 (省略表示のコピーや末尾の語の欠落)。8文字以上で、候補が1つに定まるときだけ
 *   4. file  : ルート直置きのファイル名 (拡張子除く) が行の名前と一致 / 先頭一致
 * rows: [{ id, name, altNames? }]
 * 戻り値: { matches: Map<rowId, { method, folder, files }>, ambiguous: [{ folder, rows }], unmatchedFolders: [{ folder, candidates }] }
 */
export function matchFolders(rows, folders) {
  const rowKeys = rows.map((r) => ({ row: r, keys: [r.name, ...(r.altNames ?? [])].map(normKey).filter(Boolean) }));
  const claimed = new Map(); // folder name -> row ids
  const matches = new Map();
  const claim = (row, folder, method) => {
    claimed.set(folder.name, [...(claimed.get(folder.name) ?? []), row.id]);
    const prev = matches.get(row.id);
    if (prev) prev.files.push(...folder.files);
    else matches.set(row.id, { method, folder: folder.name, folders: [folder.name], files: [...folder.files] });
    if (prev && !prev.folders.includes(folder.name)) prev.folders.push(folder.name);
  };

  const real = folders.filter((f) => f.name !== '');
  const rootFiles = folders.find((f) => f.name === '');

  for (const f of real) {
    const fk = normKey(f.name);
    const hit = rowKeys.filter((r) => r.keys.includes(fk));
    if (hit.length === 1) claim(hit[0].row, f, 'exact');
    else if (hit.length > 1) claimed.set(f.name, hit.map((h) => h.row.id));
  }
  const ambiguous = [];
  for (const [folder, ids] of claimed) if (ids.length > 1) ambiguous.push({ folder, rows: ids });
  const ambiguousFolders = new Set(ambiguous.map((a) => a.folder));
  const taken = () => new Set([...claimed].filter(([, ids]) => ids.length > 0).map(([folder]) => folder));

  for (const f of real) {
    if (taken().has(f.name)) continue;
    const hit = rowKeys.filter((r) => f.name.toLowerCase().includes(r.row.id.toLowerCase()) && !matches.has(r.row.id));
    if (hit.length === 1) claim(hit[0].row, f, 'id');
  }

  for (const f of real) {
    if (taken().has(f.name)) continue;
    const fk = normKey(f.name);
    if (fk.length < 8) continue;
    const hit = rowKeys.filter(
      (r) => !matches.has(r.row.id) && r.keys.some((k) => k.length >= 8 && (k.startsWith(fk) || fk.startsWith(k))),
    );
    if (hit.length === 1) {
      const others = real.filter((o) => o !== f && !taken().has(o.name) && (normKey(o.name).startsWith(hit[0].keys[0]) || hit[0].keys[0].startsWith(normKey(o.name))));
      if (others.length === 0) claim(hit[0].row, f, 'prefix');
    }
  }

  if (rootFiles) {
    for (const file of rootFiles.files) {
      const stem = normKey(path.basename(file.rel, path.extname(file.rel)));
      const hit = rowKeys.filter((r) => !matches.has(r.row.id) && r.keys.some((k) => k === stem || (stem.length >= 8 && k.startsWith(stem))));
      if (hit.length === 1) {
        claim(hit[0].row, { name: `(ルート)/${file.rel}`, files: [file] }, 'file');
      }
    }
  }

  const unmatchedFolders = real
    .filter((f) => !taken().has(f.name) && !ambiguousFolders.has(f.name))
    .map((f) => ({
      folder: f.name,
      files: f.files.length,
      candidates: rows
        .map((r) => ({ id: r.id, name: r.name, score: Math.max(similarity(f.name, r.name), ...(r.altNames ?? []).map((a) => similarity(f.name, a))) }))
        .filter((c) => c.score >= 0.4)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map((c) => ({ id: c.id, name: c.name, score: Number(c.score.toFixed(2)) })),
    }));
  const rootUnmatched = (rootFiles?.files ?? []).filter((file) => ![...matches.values()].some((m) => m.files.includes(file)));
  return { matches, ambiguous, unmatchedFolders, rootUnmatched };
}

let ffmpegChecked = null;
export async function ensureFfmpeg() {
  if (ffmpegChecked !== null) return ffmpegChecked;
  try {
    await execFileAsync('ffmpeg', ['-version']);
    ffmpegChecked = true;
  } catch {
    ffmpegChecked = false;
  }
  return ffmpegChecked;
}

/** 画像を長辺 maxDim 以内に縮小して WebP に変換する (ffmpeg)。戻り値: { width, height, bytes } */
export async function convertToWebp(src, dest, { maxDim = 1000, quality = 80 } = {}) {
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await execFileAsync('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-i',
    src,
    '-frames:v',
    '1',
    '-vf',
    `scale='min(${maxDim},iw)':'min(${maxDim},ih)':force_original_aspect_ratio=decrease:flags=lanczos`,
    '-c:v',
    'libwebp',
    '-quality',
    String(quality),
    '-compression_level',
    '6',
    dest,
  ]);
  const bytes = (await fs.stat(dest)).size;
  let width = 0;
  let height = 0;
  try {
    const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', dest]);
    [width, height] = stdout.trim().split(',').map(Number);
  } catch {
    /* ffprobe が無くても続行 */
  }
  return { width, height, bytes };
}
