import { str } from './normalize.ts';

/** X / Twitter のステータス URL を正規化。無効なら空文字 */
export function normalizeXPostUrl(raw: unknown): string {
  const text = str(raw).trim();
  if (!text) return '';
  try {
    const u = new URL(text);
    const host = u.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
    if (host !== 'x.com' && host !== 'twitter.com') return '';
    const m = u.pathname.match(/^\/([A-Za-z0-9_]+)\/status\/(\d+)\/?$/);
    if (!m) return '';
    return `https://x.com/${m[1]}/status/${m[2]}`;
  } catch {
    return '';
  }
}