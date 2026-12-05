/**
 * 語録本文 HTML の整形と、アーカイブ内リンク (語録 / ストーリー / シリーズ) の統一カード化。
 * Notion 取り込み後の断片にも、ビルド時にも使える。
 */

export type ArchiveLinkKind = 'quote' | 'story' | 'series';

export interface ArchiveLinkInfo {
  kind: ArchiveLinkKind;
  id: string;
  href: string;
  title: string;
  /** 任意の1行補足 (概要・媒体など) */
  meta?: string;
  /** 任意のカバー画像 (サイト相対 or 絶対 URL)。ソースは 16:9 推奨・表示はエリア別 object-cover */
  image?: string;
}

const KIND_LABEL: Record<ArchiveLinkKind, string> = {
  quote: 'パッション語録',
  story: 'ストーリー',
  series: 'シリーズ',
};

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** `/quotes/<id>/` などから種別と id を取る。BASE_URL 付きでも可 */
export function parseArchivePath(href: string): { kind: ArchiveLinkKind; id: string } | null {
  const path = href.replace(/^[a-z]+:\/\/[^/]+/i, '').split(/[?#]/)[0] || '';
  const m = path.match(/(?:^|\/)(quotes|stories|series)\/([^/]+)\/?$/);
  if (!m) return null;
  const kind = m[1] === 'quotes' ? 'quote' : m[1] === 'stories' ? 'story' : 'series';
  try {
    return { kind, id: decodeURIComponent(m[2]) };
  } catch {
    return { kind, id: m[2] };
  }
}

export function archiveLinkCardHtml(info: ArchiveLinkInfo): string {
  const meta = info.meta?.trim()
    ? `<span class="nb-archive-card-meta">${esc(info.meta.trim())}</span>`
    : '';
  const image = info.image?.trim()
    ? `<span class="nb-archive-card-media"><img src="${esc(info.image.trim())}" alt="" width="1200" height="675" loading="lazy" decoding="async" /></span>`
    : '';
  return `<a class="nb-archive-card" href="${esc(info.href)}" data-kind="${info.kind}">${image}<span class="nb-archive-card-body"><span class="nb-archive-card-kind">${KIND_LABEL[info.kind]}</span><span class="nb-archive-card-title">${esc(info.title)}</span>${meta}</span></a>`;
}

export interface EnhanceQuoteBodyOptions {
  /** id → 表示情報。無ければリンク文言や id を使う */
  resolve?: (kind: ArchiveLinkKind, id: string, href: string) => ArchiveLinkInfo | null;
  /** サイトの BASE_URL (末尾スラッシュ無しでも可) */
  base?: string;
}

const stripTags = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

function withBaseHref(href: string, base: string): string {
  if (!base || href.startsWith('http') || href.startsWith('//')) return href;
  const b = base.replace(/\/+$/, '');
  return href.startsWith('/') ? `${b}${href}` : href;
}

function infoFromHref(
  href: string,
  fallbackTitle: string,
  resolve: EnhanceQuoteBodyOptions['resolve'],
  base: string,
): ArchiveLinkInfo | null {
  const parsed = parseArchivePath(href);
  if (!parsed) return null;
  const abs = withBaseHref(href.startsWith('/') ? href : `/${parsed.kind === 'quote' ? 'quotes' : parsed.kind === 'story' ? 'stories' : 'series'}/${encodeURIComponent(parsed.id)}/`, base);
  const resolved = resolve?.(parsed.kind, parsed.id, abs);
  if (resolved) return { ...resolved, href: resolved.href || abs };
  return {
    kind: parsed.kind,
    id: parsed.id,
    href: abs,
    title: fallbackTitle || parsed.id,
  };
}

/** 単独の参照行 (「参照：」「参考：」など + アーカイブリンク1つ) をカードへ */
const REF_P =
  /<p>(?:\s|<br\s*\/?>)*(?:参照|参考(?:ワード)?)[：:]\s*<a\s+([^>]*?)href="([^"]+)"([^>]*)>([\s\S]*?)<\/a>\s*<\/p>/gi;

/** 関連語録だけの callout をカードへ */
const RELATED_CALLOUT =
  /<div class="nb-callout[^"]*"[^>]*>\s*<div class="nb-callout-body">\s*<p>\s*関連語録[：:]\s*<a\s+([^>]*?)href="([^"]+)"([^>]*)>([\s\S]*?)<\/a>\s*<\/p>\s*<\/div>\s*<\/div>/gi;

/** 外部向け nb-card のうち、サイト内アーカイブへ向かうものを統一カードへ */
const NB_CARD =
  /<a class="nb-card(?![^"]*nb-card-x)[^"]*"\s+href="([^"]+)"[^>]*>\s*<span class="nb-card-title">([\s\S]*?)<\/span>[\s\S]*?<\/a>/gi;

/**
 * 語録本文を整形する。
 * - 参照行・関連語録 callout・サイト内 nb-card を統一リンクカードへ
 * - 文中のインラインリンクはそのまま残す
 */
export function enhanceQuoteBody(html: string, opts: EnhanceQuoteBodyOptions = {}): string {
  if (!html) return html;
  const base = (opts.base ?? '').replace(/\/+$/, '');
  const resolve = opts.resolve;

  let out = html.replace(REF_P, (_m, _a1, href: string, _a2, inner: string) => {
    const info = infoFromHref(href, stripTags(inner), resolve, base);
    return info ? archiveLinkCardHtml(info) : _m;
  });

  out = out.replace(RELATED_CALLOUT, (_m, _a1, href: string, _a2, inner: string) => {
    const info = infoFromHref(href, stripTags(inner), resolve, base);
    return info ? archiveLinkCardHtml(info) : _m;
  });

  out = out.replace(NB_CARD, (m, href: string, titleHtml: string) => {
    const info = infoFromHref(href, stripTags(titleHtml), resolve, base);
    return info ? archiveLinkCardHtml(info) : m;
  });

  return out;
}
