const LINK = /\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g;

export const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/**
 * インポートスクリプトが保存する `[表示文字](https://…)` 形式のリンク付きテキストを、
 * エスケープ済みの HTML (リンクは外部リンクとして別タブ・noreferrer、改行は <br>) に変換する。
 * http/https 以外のURLはリンクにならない。
 */
export function richText(text: string): string {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(LINK)) {
    out += escapeHtml(text.slice(last, m.index));
    out += `<a href="${escapeHtml(m[2])}" target="_blank" rel="noopener noreferrer">${escapeHtml(m[1])}</a>`;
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
