/**
 * 呼称キャラのサムネイル。編集画面のドロップは
 * thumb-host/public/thumbs/<brand-slug>/<No>.webp に置き、データには sidem/1.webp のような相対パスを残す。
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { REPO_ROOT } from './notion-import.mjs';

const execFileAsync = promisify(execFile);

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
const REL_RE = /(?:^|\/)([a-z0-9][a-z0-9-]*)\/([1-9]\d*)\.webp$/i;
const MAX_BYTES = 12 * 1024 * 1024;

/** ブランド ID → thumb-host のフォルダ名。README の対応表に、手元のブランドを足したもの */
export const CALL_THUMB_SLUG = {
  B01: 'idolmaster',
  B02: 'cinderella',
  B03: 'million',
  B04: 'sidem',
  B05: 'shinycolors',
  B06: 'gakuen',
  B07: 'valiv',
  B08: 'other',
};

export const thumbsDirOf = (dir) => dir || path.join(REPO_ROOT, 'thumb-host', 'public', 'thumbs');

/** 相対パスか、末尾が slug/No.webp の URL を sidem/1.webp に揃える。それ以外は空 */
export function callThumbRel(value) {
  const text = String(value ?? '')
    .trim()
    .split(/[?#]/)[0];
  if (text.includes('..') || text.includes('\\')) return '';
  const m = text.match(REL_RE);
  if (!m || !SLUG_RE.test(m[1].toLowerCase())) return '';
  return `${m[1].toLowerCase()}/${m[2]}.webp`;
}

export async function localCallThumb(rel, thumbsDir = thumbsDirOf()) {
  const safe = callThumbRel(rel);
  if (!safe || safe !== String(rel || '').trim()) return null;
  const root = path.resolve(thumbsDir);
  const file = path.resolve(root, safe);
  if (file !== root && !file.startsWith(`${root}${path.sep}`)) return null;
  try {
    const stat = await fs.stat(file);
    return stat.isFile() ? file : null;
  } catch {
    return null;
  }
}

/**
 * ドロップした画像を WebP にして置く。
 * いまのパスが slug/No.webp ならそこを上書きし、無ければブランドと No から決める。
 */
export async function saveCallThumb({ bytes, no, brandId, currentThumb, thumbsDir, convert = true }) {
  if (!bytes || bytes.length === 0) return { ok: false, errors: ['ファイルが空です'] };
  if (bytes.length > MAX_BYTES) return { ok: false, errors: ['12MB を超える画像は受け付けません'] };
  const existing = callThumbRel(currentThumb);
  const slug = existing ? existing.split('/')[0] : CALL_THUMB_SLUG[String(brandId || '')] || '';
  const num = existing ? Number(existing.split('/')[1].replace(/\.webp$/, '')) : Number(no);
  if (!slug || !SLUG_RE.test(slug)) return { ok: false, errors: ['ブランドを先に選んでください'] };
  if (!Number.isInteger(num) || num < 1) return { ok: false, errors: ['No を先に入力してください'] };
  const rel = `${slug}/${num}.webp`;
  const root = path.resolve(thumbsDirOf(thumbsDir));
  const dest = path.resolve(root, rel);
  if (!dest.startsWith(`${root}${path.sep}`)) return { ok: false, errors: ['保存先が不正です'] };
  await fs.mkdir(path.dirname(dest), { recursive: true });
  if (!convert) {
    await fs.writeFile(dest, bytes);
    return { ok: true, thumb: rel, errors: [] };
  }
  const tmp = path.join(os.tmpdir(), `call-thumb-${process.pid}-${Date.now()}`);
  const scaled = `${tmp}.png`;
  await fs.writeFile(tmp, bytes);
  try {
    await execFileAsync('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-i',
      tmp,
      '-frames:v',
      '1',
      '-vf',
      "scale='min(200,iw)':'min(200,ih)':force_original_aspect_ratio=decrease:flags=lanczos",
      scaled,
    ]);
    await execFileAsync('cwebp', ['-q', '82', scaled, '-o', dest]);
  } catch (error) {
    const detail = error instanceof Error ? error.message.split('\n').map((line) => line.trim()).find((line) => line && !line.startsWith('Command failed')) : '';
    return { ok: false, errors: [`画像を保存できませんでした${detail ? `（${detail.slice(0, 160)}）` : ''}`] };
  } finally {
    await fs.unlink(tmp).catch(() => {});
    await fs.unlink(scaled).catch(() => {});
  }
  return { ok: true, thumb: rel, errors: [] };
}
