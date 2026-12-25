export type TextPart = { type: 'text'; text: string } | { type: 'link'; text: string; href: string };

const URL_RE = /https?:\/\/[^\s<>"'`\u3000、。，．！？「」『』（）【】〔〕〈〉《》]+/gi;
// URL の直後に付く句読点・閉じ括弧は URL に含めない
const TRAILING_CHARS = new Set('.,;:!?)]}>、。，．！？」』）】〕〉》'.split(''));

const trimTrailing = (url: string): string => {
  let out = url;
  while (out.length > 0) {
    const ch = out[out.length - 1];
    if (!TRAILING_CHARS.has(ch)) break;
    // Wikipedia などの "(...)" を含む URL は、開き括弧と釣り合う閉じ括弧を残す
    if (ch === ')' && out.split('(').length >= out.split(')').length) break;
    out = out.slice(0, -1);
  }
  return out;
};

/**
 * 文章中の http(s) URL を検出して、テキストとリンクの断片に分ける。
 * href は new URL() で構文確認し、http/https 以外は決してリンクにしない。
 * 戻り値はテキスト断片のまま描画すること (HTML として解釈しない前提)。
 */
const MARKDOWN_LINK = /\[([^\]\n]+)\]\(((?:https?:\/\/|\/)[^)\s]+)\)/g;

/** `[表示](URL)` を表示文字のリンクにし、残りの文章は http(s) の URL をリンクにする */
export function splitRichText(input: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of input.matchAll(MARKDOWN_LINK)) {
    const start = m.index ?? 0;
    if (start > last) parts.push(...splitLinks(input.slice(last, start)));
    const href = m[2];
    if (/^https?:\/\//i.test(href)) {
      try {
        const u = new URL(href);
        if (u.protocol === 'http:' || u.protocol === 'https:') parts.push({ type: 'link', text: m[1], href: u.href });
      } catch {
        parts.push({ type: 'text', text: m[0] });
      }
    } else if (href.startsWith('/') && !href.startsWith('//')) {
      parts.push({ type: 'link', text: m[1], href });
    } else {
      parts.push({ type: 'text', text: m[0] });
    }
    last = start + m[0].length;
  }
  if (last < input.length) parts.push(...splitLinks(input.slice(last)));
  return parts;
}

export function splitLinks(input: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of input.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    const raw = trimTrailing(m[0]);
    let href = '';
    try {
      const u = new URL(raw);
      if (u.protocol === 'http:' || u.protocol === 'https:') href = u.href;
    } catch {
      href = '';
    }
    if (!href) continue;
    if (start > last) parts.push({ type: 'text', text: input.slice(last, start) });
    parts.push({ type: 'link', text: raw, href });
    last = start + raw.length;
  }
  if (last < input.length) parts.push({ type: 'text', text: input.slice(last) });
  return parts;
}
