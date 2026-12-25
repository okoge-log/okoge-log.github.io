/**
 * シリーズ画像の連番。
 * 公開コピーの画像は 1 から、個人用コピーの画像は大きくずらして、同じ番号を取り合わない。
 * ギャラリーは番号順なので、公開画像が先、個人用画像が後に並ぶ。
 */
export const SERIES_PRIVATE_INDEX_OFFSET = 10000;

export function seriesImageNumber(position, visibility) {
  const n = position + 1;
  return visibility === 'private' ? n + SERIES_PRIVATE_INDEX_OFFSET : n;
}
