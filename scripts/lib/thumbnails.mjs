/**
 * キャラクターのサムネイル(共通アイコン)の割り当て。
 * public/images/icons/<No を2桁0埋め>.webp (例: No.1 → 01.webp, プロデューサー No.99 → 99.webp) を
 * キャラクターの `no` で対応づけ、`thumbnail` フィールドとして持たせる。
 * 画像の置き場所・命名を変えるときは THUMBNAIL_WEB_DIR / thumbnailFileName だけを変更する。
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { callThumbFromWeb, webFromCallThumb } from './call-table-data.mjs';
import { DATA_DIR, REPO_ROOT, readJson, writeJson } from './notion-import.mjs';

const execFileAsync = promisify(execFile);
const ICON_SIZE = 256;

/** 呼称表ブランド id → アイコン配置 slug。SideM は public/images/icons 直下 */
export const CALL_ICON_SLUGS = {
  B01: '765',
  B02: 'cinderella',
  B03: 'million',
  B04: 'sidem',
  B05: 'shinycolors',
  B06: 'gakuen',
  B07: 'valiv',
  B08: 'other',
};

export const THUMB_MAP_FILE = path.join(DATA_DIR, 'character-thumbnails.json');

/** public/images/icons にある共通アイコン一覧。thumb は呼称表の相対パス */
export async function listCallIcons() {
  const icons = [];
  const add = async (dir, slug) => {
    let entries = [];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isFile() || !/^\d+\.webp$/i.test(entry.name)) continue;
      const web = slug === 'sidem' ? `${THUMBNAIL_WEB_DIR}/${entry.name}` : `${THUMBNAIL_WEB_DIR}/${slug}/${entry.name}`;
      icons.push({ slug, no: Number.parseInt(entry.name, 10), web, thumb: callThumbFromWeb(web) });
    }
  };
  await add(THUMBNAIL_DIR, 'sidem');
  let dirs = [];
  try {
    dirs = await fsp.readdir(THUMBNAIL_DIR, { withFileTypes: true });
  } catch {
    dirs = [];
  }
  for (const entry of dirs) {
    if (entry.isDirectory() && /^[a-z0-9][a-z0-9-]*$/.test(entry.name)) {
      await add(path.join(THUMBNAIL_DIR, entry.name), entry.name);
    }
  }
  icons.sort((a, b) => a.slug.localeCompare(b.slug) || a.no - b.no);
  return icons;
}

/** 画像を SideM の共通アイコンと同じ 256x256 WebP にする */
export async function toSquareIconWebp(src, dest) {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'call-icon-png-'));
  const png = path.join(tmp, 'icon.png');
  try {
    await execFileAsync('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-i',
      src,
      '-frames:v',
      '1',
      '-vf',
      `scale=${ICON_SIZE}:${ICON_SIZE}:force_original_aspect_ratio=increase:flags=lanczos,crop=${ICON_SIZE}:${ICON_SIZE}`,
      png,
    ]);
    await execFileAsync('cwebp', ['-quiet', '-q', '82', '-m', '6', png, '-o', dest]);
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
}

/** ブランド slug 内で、そのキャラ用のアイコン配置先を決める */
export function nextCallIcon(slug, { current = '', no = null, used = [] } = {}) {
  const taken = new Set(used);
  const currentMatch = /^([a-z0-9][a-z0-9-]*)\/(\d+)\.webp$/i.exec(String(current || ''));
  if (currentMatch && currentMatch[1].toLowerCase() === slug) {
    const thumb = `${slug}/${Number(currentMatch[2])}.webp`;
    if (!taken.has(thumb)) return { thumb, web: webFromCallThumb(thumb) };
  }
  const preferred = Number.isInteger(no) && no >= 0 ? no + 1 : 1;
  let n = preferred;
  while (taken.has(`${slug}/${n}.webp`)) n += 1;
  const thumb = `${slug}/${n}.webp`;
  return { thumb, web: webFromCallThumb(thumb) };
}

/** 呼称表キャラの thumb を character-thumbnails.json へ反映する */
export function syncCallThumbnail(map, { previousName = '', name, thumb }) {
  const next = { ...(map || {}) };
  if (previousName && previousName !== name) delete next[previousName];
  const web = webFromCallThumb(thumb);
  if (web) next[name] = web;
  else delete next[name];
  return next;
}

export const THUMBNAIL_WEB_DIR = '/images/icons';
const THUMBNAIL_DIR = path.join(REPO_ROOT, 'public', THUMBNAIL_WEB_DIR);

export const thumbnailFileName = (no) => `${String(no).padStart(2, '0')}.webp`;

/** characters 配列へ thumbnail を設定する。戻り値: { missing: 画像の無いキャラ名[], unused: 対応キャラの無い画像ファイル[] } */
export function applyThumbnails(characters) {
  const files = new Set(fs.existsSync(THUMBNAIL_DIR) ? fs.readdirSync(THUMBNAIL_DIR) : []);
  const used = new Set();
  const missing = [];
  for (const c of characters) {
    const file = c.no === null || c.no === undefined ? '' : thumbnailFileName(c.no);
    if (file && files.has(file)) {
      c.thumbnail = `${THUMBNAIL_WEB_DIR}/${file}`;
      used.add(file);
    } else {
      c.thumbnail = '';
      missing.push(c.name);
    }
  }
  return { missing, unused: [...files].filter((f) => !used.has(f) && f.endsWith('.webp')) };
}

/** 名前 → サムネイルパスの小さな対応表 (語録・ストーリーなど他DBのキャラ表示用) */
export async function writeThumbnailMap(characters) {
  const mapFile = path.join(DATA_DIR, 'character-thumbnails.json');
  const previous = await readJson(mapFile, {});
  const brandIcons = Object.fromEntries(
    Object.entries(previous).filter(([, p]) => String(p).startsWith(`${THUMBNAIL_WEB_DIR}/`) && String(p).slice(THUMBNAIL_WEB_DIR.length + 1).includes('/')),
  );
  const map = { ...brandIcons, ...Object.fromEntries(characters.filter((c) => c.thumbnail).map((c) => [c.name, c.thumbnail])) };
  await writeJson(mapFile, map, { pretty: true });
  return map;
}

export async function patchCharactersJson() {
  const file = path.join(DATA_DIR, 'characters.json');
  const characters = await readJson(file, []);
  const result = applyThumbnails(characters);
  await writeJson(file, characters, { pretty: true });
  await writeThumbnailMap(characters);
  return { count: characters.filter((c) => c.thumbnail).length, total: characters.length, ...result };
}
