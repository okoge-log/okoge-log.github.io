const LINK = /\[([^\]\n]+)\]\(((?:https?:\/\/|\/)[^)\s]+)\)/g;
const BARE_URL = /https?:\/\/[^\s<>"'）】」』]+/gi;
const TRAILING_URL_PUNCT = /[.,;:!?。、，．)\]>]+$/;

export const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const externalLink = (href: string, label: string): string =>
  `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;

/** 記法のない http/https URL をリンクにする。末尾の句読点は URL に含めない。 */
function linkifyBareUrls(text: string): string {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(BARE_URL)) {
    const raw = m[0];
    const url = raw.replace(TRAILING_URL_PUNCT, '');
    out += escapeHtml(text.slice(last, m.index));
    if (/^https?:\/\/.+/i.test(url)) out += externalLink(url, url) + escapeHtml(raw.slice(url.length));
    else out += escapeHtml(raw);
    last = (m.index ?? 0) + raw.length;
  }
  out += escapeHtml(text.slice(last));
  return out;
}

/**
 * インポートスクリプトが保存する `[表示文字](URL)` と、本文中の http/https URL をエスケープ済み HTML にする。
 * http/https は別タブ。`/stories/...` のようなサイトルート相対はそのまま開く。改行は br。
 */
export function richText(text: string): string {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(LINK)) {
    out += linkifyBareUrls(text.slice(last, m.index));
    const href = m[2];
    const external = /^https?:/i.test(href);
    const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : '';
    out += `<a href="${escapeHtml(href)}"${attrs}>${escapeHtml(m[1])}</a>`;
    last = (m.index ?? 0) + m[0].length;
  }
  out += linkifyBareUrls(text.slice(last));
  return out.replace(/\n/g, '<br />');
}

/** リンク記法を取り除いた表示文字のみのテキスト (検索・カード表示用) */
export function stripLinks(text: string): string {
  return text.replace(LINK, '$1');
}

/** テキスト中の外部リンク */
export function extractLinks(text: string): { label: string; url: string }[] {
  return [...text.matchAll(LINK)].map((m) => ({ label: m[1], url: m[2] }));
}
