const LINK = /\[([^\]\n]+)\]\(((?:https?:\/\/|\/)[^)\s]+)\)/g;

export const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/**
 * インポートスクリプトが保存する `[表示文字](URL)` をエスケープ済み HTML にする。
 * http/https は別タブ。`/stories/...` のようなサイトルート相対はそのまま開く。改行は br。
 */
export function richText(text: string): string {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(LINK)) {
    out += escapeHtml(text.slice(last, m.index));
    const href = m[2];
    const external = /^https?:/i.test(href);
    const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : '';
    out += `<a href="${escapeHtml(href)}"${attrs}>${escapeHtml(m[1])}</a>`;
    last = (m.index ?? 0) + m[0].length;
  }
  out += escapeHtml(text.slice(last));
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
