/**
 * WebP 変換の手段選択と実行。優先順: ffmpeg (libwebp あり) → cwebp コマンド (brew install webp) → sharp (npm パッケージ)。
 * どれも使えない環境でも呼び出し側が壊れないよう、検出結果 (support) を返し、変換は method が決まっているときだけ行う。
 * ffmpeg 経路は既存の convertToWebp (scripts/lib/local-images.mjs) をそのまま使う。
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { promisify } from 'node:util';
import { convertToWebp } from './local-images.mjs';

const execFileAsync = promisify(execFile);

export const WEBP_METHODS = ['ffmpeg', 'cwebp', 'sharp'];

const FFMPEG_EXTS = new Set(['.png', '.jpg', '.jpeg', '.bmp', '.tif', '.tiff']);
const CWEBP_EXTS = new Set(['.png', '.jpg', '.jpeg', '.tif', '.tiff']);
const SHARP_EXTS = new Set(['.png', '.jpg', '.jpeg', '.tif', '.tiff', '.avif']);
const METHOD_EXTS = { ffmpeg: FFMPEG_EXTS, cwebp: CWEBP_EXTS, sharp: SHARP_EXTS };
/** どれかの手段で変換できうる形式 (これ以外は gif / svg など WebP 化しない形式) */
export const WEBP_CANDIDATE_EXTS = new Set([...FFMPEG_EXTS, ...CWEBP_EXTS, ...SHARP_EXTS]);

export const METHOD_LABELS = { ffmpeg: 'ffmpeg (libwebp)', cwebp: 'cwebp コマンド', sharp: 'sharp' };

/** 変換に使う手段。support は detectWebpSupport の戻り値 (libwebp = ffmpeg に libwebp エンコーダがある) */
export function pickWebpMethod(support) {
  if (support?.libwebp) return 'ffmpeg';
  if (support?.cwebp) return 'cwebp';
  if (support?.sharp) return 'sharp';
  return null;
}

/** その手段が元画像 (拡張子) を読めるか。.webp の再エンコードは ffmpeg と sharp のみ */
export const canConvert = (method, ext) => (ext === '.webp' ? method === 'ffmpeg' || method === 'sharp' : Boolean(METHOD_EXTS[method]?.has(ext)));

/** 手段が無いときに警告へ添える導入手順 */
export const WEBP_INSTALL_HINT = [
  '  - macOS: brew install webp          (cwebp コマンドが入ります)',
  '  - または: npm install --no-save sharp   (リポジトリの package.json は変わりません)',
  '  - または: libwebp 付きの ffmpeg (macOS なら brew install ffmpeg)',
  '  導入後、同じ出力先で `npm run notion:assets -- --webp-only` を実行すると、保存済みの画像を再ダウンロードせずに変換します',
].join('\n');

/** ffmpeg (libwebp) / cwebp / sharp の有無を調べる。どれも無ければ method が null */
export async function detectWebpSupport(execFileImpl = execFileAsync, { importSharp = () => import('sharp') } = {}) {
  const support = { ffmpeg: false, libwebp: false, cwebp: false, sharp: false, method: null };
  try {
    await execFileImpl('ffmpeg', ['-version']);
    support.ffmpeg = true;
    try {
      const { stdout } = await execFileImpl('ffmpeg', ['-hide_banner', '-encoders']);
      support.libwebp = /\blibwebp\b/.test(String(stdout));
    } catch {
      /* エンコーダ一覧が取れなければ libwebp 無し扱い */
    }
  } catch {
    /* ffmpeg 無し */
  }
  try {
    await execFileImpl('cwebp', ['-version']);
    support.cwebp = true;
  } catch {
    /* cwebp 無し */
  }
  try {
    support.sharp = Boolean(await importSharp());
  } catch {
    /* sharp 無し */
  }
  support.method = pickWebpMethod(support);
  return support;
}

/** バッファ先頭から画像サイズを読む (PNG / GIF / JPEG / WebP)。判別できなければ null */
export function parseImageSize(b) {
  if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length >= 10 && b.toString('latin1', 0, 3) === 'GIF') return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b.length >= 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (kind === 'VP8L') {
      const bits = b.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = b[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      i += marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 ? 2 : 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

/** PNG / JPEG の画像サイズ (先頭部分だけ読む)。読めない形式・壊れたファイルは null */
export async function readImageSize(file) {
  let fh;
  try {
    fh = await fs.open(file, 'r');
    const buf = Buffer.alloc(1024 * 1024);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    const b = buf.subarray(0, bytesRead);
    if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
      for (let i = 2; i + 9 < b.length; ) {
        if (b[i] !== 0xff) {
          i++;
          continue;
        }
        const marker = b[i + 1];
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
        i += marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 ? 2 : 2 + b.readUInt16BE(i + 2);
      }
    }
  } catch {
    /* 読めなければ縮小せず変換する */
  } finally {
    await fh?.close();
  }
  return null;
}

/** cwebp は「長辺を収める」指定が無いので、PNG / JPEG は寸法を読んで -resize を計算する (読めなければ原寸で変換) */
export async function convertWithCwebp(src, dest, { maxDim = 1600, quality = 82 } = {}, execFileImpl = execFileAsync) {
  const args = ['-quiet', '-mt', '-q', String(quality)];
  const size = await readImageSize(src);
  if (size && Math.max(size.width, size.height) > maxDim) {
    const scale = maxDim / Math.max(size.width, size.height);
    args.push('-resize', String(Math.max(1, Math.round(size.width * scale))), String(Math.max(1, Math.round(size.height * scale))));
  }
  args.push(src, '-o', dest);
  await execFileImpl('cwebp', args);
}

export async function convertWithSharp(src, dest, { maxDim = 1600, quality = 82 } = {}, importSharp = () => import('sharp')) {
  const mod = await importSharp();
  const sharp = mod.default ?? mod;
  await sharp(src, { failOn: 'none' })
    .rotate()
    .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
    .webp({ quality })
    .toFile(dest);
}

/** method に応じた (src, dest, { maxDim, quality }) => Promise の変換関数。dest の拡張子は .webp にすること */
export function createWebpConverter(method, { execFileImpl = execFileAsync, importSharp } = {}) {
  if (method === 'ffmpeg') return (src, dest, opts) => convertToWebp(src, dest, opts);
  if (method === 'cwebp') return (src, dest, opts) => convertWithCwebp(src, dest, opts, execFileImpl);
  if (method === 'sharp') return (src, dest, opts) => convertWithSharp(src, dest, opts, importSharp);
  return async () => {
    throw new Error('WebP 変換手段がありません');
  };
}

/** CLI が表示する、検出結果の説明。手段が無いときは警告 (導入手順つき) */
export function webpAdvice(support) {
  const method = pickWebpMethod(support);
  if (!method) {
    const why = support?.ffmpeg ? 'ffmpeg に libwebp エンコーダが無く、cwebp も sharp も見つかりません' : 'ffmpeg・cwebp・sharp のいずれも見つかりません';
    return { level: 'warn', message: `WebP 変換に使える手段がありません (${why})。原本のみ保存し、webp 済みの画像はコピーします。次のいずれかを導入してください:\n${WEBP_INSTALL_HINT}` };
  }
  const skipped = method === 'ffmpeg' ? '' : support?.ffmpeg ? ' (お使いの ffmpeg には libwebp が無いため)' : ' (ffmpeg が無いため)';
  return { level: 'info', message: `WebP 変換: ${METHOD_LABELS[method]} を使います${skipped}` };
}
