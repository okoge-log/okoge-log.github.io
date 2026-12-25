/**
 * カテゴリがリアルイベントのシリーズは、閲覧 URL を officialUrl に置く。
 * 以前アーカイブ URL に入っていた値を移し、archiveUrl は空にする。
 */

export const SERIES_REAL_EVENT = 'リアルイベント';

const isRealEvent = (row) => (row?.categories || []).includes(SERIES_REAL_EVENT);
const text = (value) => String(value || '').trim();

/** 1件を移す。変えたら true */
export function moveSeriesOfficialUrl(row) {
  if (!row || typeof row !== 'object') return false;
  if (!isRealEvent(row)) {
    if (!text(row.officialUrl)) return false;
    delete row.officialUrl;
    return true;
  }
  const official = text(row.officialUrl) || text(row.archiveUrl);
  const hadArchive = Object.prototype.hasOwnProperty.call(row, 'archiveUrl') && text(row.archiveUrl);
  const hadOfficial = text(row.officialUrl);
  if (official) row.officialUrl = official;
  else delete row.officialUrl;
  if (Object.prototype.hasOwnProperty.call(row, 'archiveUrl')) delete row.archiveUrl;
  return Boolean(hadArchive) || official !== hadOfficial;
}

/** @returns {number} 変えた件数 */
export function migrateSeriesOfficialUrls(rows) {
  let changed = 0;
  for (const row of rows || []) {
    if (moveSeriesOfficialUrl(row)) changed += 1;
  }
  return changed;
}
