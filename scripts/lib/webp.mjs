/**
 * 画像を「長辺 maxDim 以内の WebP」へ変換する共通部品。
 * 変換手段を ffmpeg (libwebp) → cwebp → sharp (導入済みの場合のみ) の順に自動選択する。
 * ffmpeg の変換本体は scripts/lib/local-images.mjs の convertToWebp を流用する。
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { convertToWebp } from './local-images.mjs';

const execFileAsync = promisify(execFile);

/** 画像ヘッダから { width, height } を読む (PNG / GIF / JPEG / WebP)。判別できなければ null */
export function readImageSize(buf) {
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf.length >= 10 && buf.toString('latin1', 0, 3) === 'GIF') return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = buf[i + 1];
      if (marker === 0xff) {
        i++;
        continue;
      }
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      }
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9) || marker === 0x01) i += 2;
      else i += 2 + buf.readUInt16BE(i + 2);
    }
    return null;
  }
  if (buf.length >= 30 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const kind = buf.toString('latin1', 12, 16);
    if (kind === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    if (kind === 'VP8L') {
      const b = buf.readUInt32LE(21);
      return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  }
  return null;
}

/** 長辺が maxDim を超えるときだけ縮小後のサイズを返す (拡大はしない) */
export function fitWithin({ width, height }, maxDim) {
  const long = Math.max(width, height);
  if (long <= maxDim) return { width, height };
  const scale = maxDim / long;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function probe(cmd, args, test = () => true) {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, { maxBuffer: 16 * 1024 * 1024 });
    return test(`${stdout}${stderr}`);
  } catch {
    return false;
  }
}

async function loadSharp() {
  try {
    return (await import('sharp')).default;
  } catch {
    return null;
  }
}

const BACKENDS = {
  ffmpeg: {
    available: () => probe('ffmpeg', ['-hide_banner', '-encoders'], (out) => /\blibwebp\b/.test(out)),
    async convert(src, dest, { maxDim, quality }) {
      await convertToWebp(src, dest, { maxDim, quality });
    },
  },
  cwebp: {
    available: () => probe('cwebp', ['-version']),
    async convert(src, dest, { maxDim, quality }) {
      const size = readImageSize(await fs.readFile(src));
      const args = ['-quiet', '-q', String(quality), '-metadata', 'none'];
      if (size) {
        const fit = fitWithin(size, maxDim);
        if (fit.width !== size.width || fit.height !== size.height) args.push('-resize', String(fit.width), String(fit.height));
      }
      await execFileAsync('cwebp', [...args, src, '-o', dest]);
    },
  },
  sharp: {
    available: async () => Boolean(await loadSharp()),
    async convert(src, dest, { maxDim, quality }) {
      const sharp = await loadSharp();
      await sharp(src).rotate().resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true }).webp({ quality }).toFile(dest);
    },
  },
};

export const BACKEND_ORDER = ['ffmpeg', 'cwebp', 'sharp'];

/** 使える変換手段の名前を優先順に返す (環境により 0 件もありうる) */
export async function detectBackends() {
  const found = [];
  for (const name of BACKEND_ORDER) if (await BACKENDS[name].available()) found.push(name);
  return found;
}

/**
 * src を長辺 maxDim 以内の WebP として dest に書き出す。
 * 戻り値: { backend, width, height, bytes }。使える手段が無いときは Error。
 */
export async function optimizeToWebp(src, dest, { maxDim = 1600, quality = 82, backends } = {}) {
  const candidates = backends ?? (await detectBackends());
  if (candidates.length === 0) {
    throw new Error('WebP 変換に使えるツールがありません。ffmpeg (libwebp 対応) か cwebp をインストールしてください (macOS: brew install ffmpeg または webp)');
  }
  await fs.mkdir(path.dirname(dest), { recursive: true });
  const errors = [];
  for (const name of candidates) {
    try {
      await BACKENDS[name].convert(src, dest, { maxDim, quality });
      const buf = await fs.readFile(dest);
      const size = readImageSize(buf) ?? { width: 0, height: 0 };
      return { backend: name, ...size, bytes: buf.length };
    } catch (e) {
      errors.push(`${name}: ${String(e.message || e).split('\n')[0]}`);
    }
  }
  throw new Error(`WebP 変換に失敗しました (${errors.join(' / ')})`);
}
