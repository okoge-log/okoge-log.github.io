import thumbnailMap from '../data/character-thumbnails.json';
import { resolveImageUrl } from './image';

/**
 * キャラクターのサムネイル(小さな円形アイコン)のパス解決をここに集約する。
 * 画像の差し替えは public/images/icons/ のファイルと `npm run thumbnails` (または R2 の相対パス) で行い、
 * 表示側 (一覧・カード・詳細・語録・ストーリーなど) はこのヘルパーだけを使う。
 */

const BY_NAME = new Map(Object.entries(thumbnailMap as Record<string, string>));

/** サムネイルがあれば表示用URL、無ければ fallback (既定は空文字) */
export function thumbnailUrl(path: string | undefined | null, fallback = ''): string {
  return path ? resolveImageUrl(path) : fallback;
}

/** キャラクター1件 (thumbnail → icon → image の順で探す) */
export function characterThumbnail(c: { thumbnail?: string; icon?: string; image?: string }): string {
  return thumbnailUrl(c.thumbnail || c.icon || c.image);
}

/** 呼称表 thumb (`sidem/1.webp`) を、サイトの共通アイコン (`/images/icons/01.webp`) にする */
export function callThumbLocalUrl(thumb: string | undefined | null): string {
  const matched = /^([a-z0-9][a-z0-9-]*)\/(\d+)\.webp$/i.exec((thumb ?? '').trim().replace(/^\/+/, ''));
  if (!matched) return '';
  const slug = matched[1].toLowerCase();
  const file = `${String(Number(matched[2])).padStart(2, '0')}.webp`;
  return slug === 'sidem' ? `/images/icons/${file}` : `/images/icons/${slug}/${file}`;
}

/** キャラクター名から (語録・ストーリー・衣装・カードなど他DBのキャラ表示用)。無ければ fallbackPath を使う */
export function thumbnailByName(name: string, fallbackPath = ''): string {
  return thumbnailUrl(BY_NAME.get(name) || fallbackPath);
}
