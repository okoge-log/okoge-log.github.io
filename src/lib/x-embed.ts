import { normalizeXPostUrl } from './x-post.ts';

/** X 公式の埋め込み (widgets.js)。詳細ページに埋め込みがあるときだけ、表示後に読み込む */
export const X_WIDGETS_SRC = 'https://platform.x.com/widgets.js';

export type XEmbedTheme = 'light' | 'dark';

/**
 * X 公式の埋め込み用 blockquote (HTML)。URL は https://x.com/<user>/status/<id> に正規化したものだけ、不正なら空文字。
 * ポストの本文・画像はサイト側で転載せず、widgets.js が X の iframe に置き換える。
 */
export function xEmbedBlockquoteHtml(rawUrl: unknown, theme: XEmbedTheme = 'light'): string {
  const url = normalizeXPostUrl(rawUrl);
  if (!url) return '';
  return `<blockquote class="twitter-tweet" data-dnt="true" data-theme="${theme === 'dark' ? 'dark' : 'light'}" data-conversation="none"><a href="${url}"></a></blockquote>`;
}
