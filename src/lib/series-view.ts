/**
 * シリーズ一覧カードの見た目部品 (Notion シリーズDBギャラリー寄せ)。
 * ブラウザ・Astro・Node テストから読めるよう、DOM 非依存の純粋関数だけにする。
 */
import { seriesPageUrl } from './story-links.ts';
import { majorColor } from './story-categories.ts';
import { displayHostOf } from './story-view-link.ts';

/** Notion ギャラリー寄せの日付 (YYYY/MM/DD)。空なら空文字 */
export function formatSeriesGalleryDate(date: string): string {
  const m = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[1]}/${m[2]}/${m[3]}` : date.trim();
}

/** 媒体チップ用の色。大カテゴリ名と揃い、未知は無色 */
export function seriesMediaColor(media: string): string {
  return majorColor(media.trim()) || '';
}

/**
 * カードに出す URL。公式URL／アーカイブURLを優先し、
 * 無ければその他URL。Wiki (非公式まとめ) はカードには出さない。
 */
export function seriesCardUrl(entry: { officialUrl?: string; archiveUrl?: string; otherUrl?: string; wikiUrl?: string; categories?: readonly string[] }): string {
  for (const raw of [seriesPageUrl(entry), entry.otherUrl]) {
    const url = (raw ?? '').trim();
    if (/^https?:\/\//i.test(url)) return url;
  }
  return '';
}

/** Notion 風の短縮ホスト表示 (例: youtube.com/wat…4&t=2s) */
export function seriesCardUrlLabel(url: string, maxLen = 22): { host: string; rest: string } {
  let host = displayHostOf(url);
  let rest = '';
  try {
    const u = new URL(url);
    rest = `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return { host: host || url, rest: '' };
  }
  if (!host) return { host: url, rest: '' };
  const full = `${host}${rest}`;
  if (full.length <= maxLen) return { host, rest };
  const keepHost = Math.min(host.length, maxLen - 1);
  const budget = maxLen - keepHost;
  if (budget <= 1) return { host: host.slice(0, maxLen - 1) + '…', rest: '' };
  if (rest.length <= budget) return { host, rest };
  const head = Math.max(1, Math.ceil((budget - 1) / 2));
  const tail = Math.max(1, budget - 1 - head);
  return { host, rest: `${rest.slice(0, head)}…${rest.slice(-tail)}` };
}
