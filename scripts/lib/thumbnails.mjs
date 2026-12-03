/**
 * キャラクターのサムネイル(共通アイコン)の割り当て。
 * public/images/icons/<No を2桁0埋め>.webp (例: No.1 → 01.webp, プロデューサー No.99 → 99.webp) を
 * キャラクターの `no` で対応づけ、`thumbnail` フィールドとして持たせる。
 * 画像の置き場所・命名を変えるときは THUMBNAIL_WEB_DIR / thumbnailFileName だけを変更する。
 */
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, REPO_ROOT, readJson, writeJson } from './notion-import.mjs';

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
  const map = Object.fromEntries(characters.filter((c) => c.thumbnail).map((c) => [c.name, c.thumbnail]));
  await writeJson(path.join(DATA_DIR, 'character-thumbnails.json'), map, { pretty: true });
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
