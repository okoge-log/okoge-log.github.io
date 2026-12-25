/**
 * 語録本文 HTML の整形とリンクカード化。
 *
 * ## カード種別
 * - **サイト内** `.nb-archive-card` … 語録 / ストーリー / シリーズ。コンパクト・16:9・ブランド accent。
 * - **外部** `.nb-ext-card` … Notion bookmark 風。横長コンパクト・小サムネ・明朝見出し。
 *
 * 埋め込み仕様の詳細: `docs/quote-link-cards.md`
 */

export type ArchiveLinkKind = 'quote' | 'story' | 'series';

export interface ArchiveLinkInfo {
  kind: ArchiveLinkKind;
  id: string;
  href: string;
  /** 任意の1行補足 (概要・媒体など) */
  meta?: string;
  title: string;
  /** 任意のカバー画像 (サイト相対 or 絶対 URL)。ソースは 16:9 推奨・表示はエリア別 object-cover */
  image?: string;
}

export interface ExternalLinkInfo {
  href: string;
  title: string;
  /** 任意の説明文（カード内・OG description 相当） */
  description?: string;
  /** 任意の表示用 URL 行（ホスト名など）。キャプションとは別 */
  urlLabel?: string;
  /**
   * 任意の著者キャプション。カードの下（または横）に控えめに表示。
   * マークアップは `data-caption` または `.nb-ext-card-caption` / 取り込み時 `.nb-card-caption`。
   */
  caption?: string;
  /** 任意のプレビュー画像 (サイト相対 or 絶対 URL)。表示は横カード右の小サムネ object-cover */
  image?: string;
  /** X(旧Twitter) 投稿など */
  variant?: 'default' | 'x';
}

const KIND_LABEL: Record<ArchiveLinkKind, string> = {
  quote: 'パッション語録',
  story: 'ストーリー',
  series: 'シリーズ',
};

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const stripTags = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

/** ホスト名を表示用に短くする */
export function externalHostLabel(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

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
  return `<a class="nb-archive-card" href="${esc(info.href)}" data-kind="${info.kind}" target="_blank" rel="noopener noreferrer">${image}<span class="nb-archive-card-body"><span class="nb-archive-card-kind">${KIND_LABEL[info.kind]}</span><span class="nb-archive-card-title">${esc(info.title)}</span>${meta}</span></a>`;
}

/**
 * 旧取り込みで URL 行に混ざった「キャプション / https://…」を分離する。
 * 明示の caption がある場合はそちらを優先。
 */
export function splitLegacyExtUrlLabel(
  urlLabel: string | undefined,
  href: string,
  caption?: string,
): { urlLabel?: string; caption?: string } {
  const explicit = caption?.trim();
  const raw = (urlLabel || '').trim();
  if (!raw) {
    return {
      ...(explicit ? { caption: explicit } : {}),
      urlLabel: externalHostLabel(href) || href,
    };
  }
  const m = raw.match(/^(.*?)\s+\/\s+(https?:\/\/\S+)$/i);
  if (m) {
    const left = m[1].trim();
    const right = m[2].trim();
    const host = externalHostLabel(href) || externalHostLabel(right) || right;
    return {
      urlLabel: host,
      caption: explicit || left || undefined,
    };
  }
  return {
    urlLabel: raw,
    ...(explicit ? { caption: explicit } : {}),
  };
}

export function externalLinkCardHtml(info: ExternalLinkInfo): string {
  const href = info.href.trim();
  const host = externalHostLabel(href);
  const isX = info.variant === 'x';
  const kicker = isX ? 'X の投稿' : '外部リンク';
  const hostBit = host ? ` · ${esc(host)}` : '';
  const split = splitLegacyExtUrlLabel(info.urlLabel, href, info.caption);
  const caption = split.caption?.trim() || '';
  const desc = info.description?.trim()
    ? `<span class="nb-ext-card-desc">${esc(info.description.trim())}</span>`
    : '';
  const urlLabel = (split.urlLabel || host || href).trim();
  const url = urlLabel ? `<span class="nb-ext-card-url">${esc(urlLabel)}</span>` : '';
  const image = info.image?.trim()
    ? `<span class="nb-ext-card-media"><img src="${esc(info.image.trim())}" alt="" width="224" height="224" loading="lazy" decoding="async" referrerpolicy="no-referrer" /></span>`
    : '';
  const cls = isX ? 'nb-ext-card nb-ext-card-x' : 'nb-ext-card';
  const dataCap = caption ? ` data-caption="${esc(caption)}"` : '';
  // Notion bookmark 風: 本文左・サムネ右。キャプションはカード外（下）に控えめ表示。
  const card = `<a class="${cls}" href="${esc(href)}"${dataCap} target="_blank" rel="noopener noreferrer"><span class="nb-ext-card-body"><span class="nb-ext-card-kicker">${kicker}${hostBit}</span><span class="nb-ext-card-title">${esc(info.title)}</span>${desc}${url}</span>${image}</a>`;
  if (!caption) return card;
  return `<figure class="nb-ext-card-figure">${card}<figcaption class="nb-ext-card-caption">${esc(caption)}</figcaption></figure>`;
}

export interface EnhanceQuoteBodyOptions {
  /** id → 表示情報。無ければリンク文言や id を使う */
  resolve?: (kind: ArchiveLinkKind, id: string, href: string) => ArchiveLinkInfo | null;
  /** サイトの BASE_URL (末尾スラッシュ無しでも可) */
  base?: string;
}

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
  const abs = withBaseHref(
    href.startsWith('/')
      ? href
      : `/${parsed.kind === 'quote' ? 'quotes' : parsed.kind === 'story' ? 'stories' : 'series'}/${encodeURIComponent(parsed.id)}/`,
    base,
  );
  const resolved = resolve?.(parsed.kind, parsed.id, abs);
  if (resolved) return { ...resolved, href: resolved.href || abs };
  return {
    kind: parsed.kind,
    id: parsed.id,
    href: abs,
    title: fallbackTitle || parsed.id,
  };
}

function attrValue(attrs: string, name: string): string | undefined {
  const m = attrs.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i'));
  if (m) return m[1];
  const m2 = attrs.match(new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`, 'i'));
  return m2?.[1];
}

function decodeBasicEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function parseNbCardInner(inner: string): {
  title: string;
  description?: string;
  urlLabel?: string;
  caption?: string;
  image?: string;
} {
  const titleM = inner.match(/class="nb-card-title"[^>]*>([\s\S]*?)<\/span>/i);
  const descM = inner.match(/class="nb-card-desc"[^>]*>([\s\S]*?)<\/span>/i);
  const urlM = inner.match(/class="nb-card-url"[^>]*>([\s\S]*?)<\/span>/i);
  const capM = inner.match(
    /class="(?:nb-card-caption|nb-ext-card-caption)"[^>]*>([\s\S]*?)<\/(?:span|figcaption)>/i,
  );
  const imgM = inner.match(/<img\b[^>]*\bsrc="([^"]+)"/i);
  return {
    title: stripTags(titleM?.[1] || ''),
    ...(descM ? { description: stripTags(descM[1]) } : {}),
    ...(urlM ? { urlLabel: stripTags(urlM[1]) } : {}),
    ...(capM ? { caption: stripTags(capM[1]) } : {}),
    ...(imgM ? { image: imgM[1] } : {}),
  };
}

/** 単独の参照行 (「参照：」「参考：」など + アーカイブリンク1つ) をカードへ */
const REF_P =
  /<p>(?:\s|<br\s*\/?>)*(?:参照|参考(?:ワード)?)[：:]\s*<a\s+([^>]*?)href="([^"]+)"([^>]*)>([\s\S]*?)<\/a>\s*<\/p>/gi;

/** 関連語録だけの callout をカードへ */
const RELATED_CALLOUT =
  /<div class="nb-callout[^"]*"[^>]*>\s*<div class="nb-callout-body">\s*<p>\s*関連語録[：:]\s*<a\s+([^>]*?)href="([^"]+)"([^>]*)>([\s\S]*?)<\/a>\s*<\/p>\s*<\/div>\s*<\/div>/gi;

/** 取り込み時の nb-card（サイト内・外部） */
const NB_CARD =
  /<a class="nb-card((?:\s|[^"])*)"\s+href="([^"]+)"([^>]*)>([\s\S]*?)<\/a>/gi;

/** 手書き・再編集で残った .nb-ext-card（figure 未ラップ） */
const EXT_CARD =
  /<a class="nb-ext-card((?:\s|[^"])*)"\s+href="([^"]+)"([^>]*)>([\s\S]*?)<\/a>/gi;

function parseExtCardInner(inner: string): {
  title: string;
  description?: string;
  urlLabel?: string;
  image?: string;
} {
  const titleM = inner.match(/class="nb-ext-card-title"[^>]*>([\s\S]*?)<\/span>/i);
  const descM = inner.match(/class="nb-ext-card-desc"[^>]*>([\s\S]*?)<\/span>/i);
  const urlM = inner.match(/class="nb-ext-card-url"[^>]*>([\s\S]*?)<\/span>/i);
  const imgM = inner.match(/<img\b[^>]*\bsrc="([^"]+)"/i);
  return {
    title: stripTags(titleM?.[1] || ''),
    ...(descM ? { description: stripTags(descM[1]) } : {}),
    ...(urlM ? { urlLabel: stripTags(urlM[1]) } : {}),
    ...(imgM ? { image: imgM[1] } : {}),
  };
}

function isAlreadyCaptionWrapped(full: string, offset: number, matchLen: number): boolean {
  const before = full.slice(Math.max(0, offset - 96), offset);
  const after = full.slice(offset + matchLen, offset + matchLen + 64);
  return /nb-ext-card-figure[^>]*>\s*$/i.test(before) || /^\s*<figcaption\b/i.test(after);
}

/**
 * 語録本文を整形する。
 * - 参照行・関連語録 callout・サイト内 nb-card → `.nb-archive-card`
 * - 外部 nb-card / nb-card-x → `.nb-ext-card`（Notion bookmark 風）
 * - 外部カードの caption（`data-caption` / `.nb-card-caption` / 旧 URL 行混在）を保持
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

  out = out.replace(NB_CARD, (m, classExtra: string, href: string, attrs: string, inner: string) => {
    const parsed = parseNbCardInner(inner);
    const title = parsed.title || stripTags(inner) || href;
    const archive = infoFromHref(href, title, resolve, base);
    if (archive) return archiveLinkCardHtml(archive);

    const isX = /\bnb-card-x\b/.test(classExtra) || /(?:^|\.)(x|twitter)\.com\//i.test(href);
    const dataCap = attrValue(attrs, 'data-caption');
    const caption = parsed.caption || (dataCap ? decodeBasicEntities(dataCap) : undefined);
    return externalLinkCardHtml({
      href,
      title,
      description: parsed.description,
      urlLabel: parsed.urlLabel,
      caption,
      image: parsed.image,
      variant: isX ? 'x' : 'default',
    });
  });

  out = out.replace(EXT_CARD, (m, classExtra: string, href: string, attrs: string, inner: string, offset: number) => {
    const dataCap = attrValue(attrs, 'data-caption');
    if (!dataCap?.trim()) return m;
    if (isAlreadyCaptionWrapped(out, offset, m.length)) return m;
    const parsed = parseExtCardInner(inner);
    const isX = /\bnb-ext-card-x\b/.test(classExtra) || /(?:^|\.)(x|twitter)\.com\//i.test(href);
    return externalLinkCardHtml({
      href,
      title: parsed.title || stripTags(inner) || href,
      description: parsed.description,
      urlLabel: parsed.urlLabel,
      caption: decodeBasicEntities(dataCap),
      image: parsed.image,
      variant: isX ? 'x' : 'default',
    });
  });

  return out;
}
