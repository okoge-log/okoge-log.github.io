/**
 * アーカイブ各 DB のカードに出す「閲覧URLリンク」の部品。選び方・公式判定・HTML 生成をここに集約する。
 * 一覧 (クライアントで HTML 文字列を組み立てる) でも、Astro のページ (set:html) でも、同じ関数で使える。
 * 依存は story-links.ts のみ (Node のテストからも読み込める)。
 *
 * 公式かどうかの判定 (上ほど優先):
 *   1. Notion のデータにあるもの: 「公式ページURL」列のリンク (kind=official) は公式、非公式まとめ (kind=wiki) は非公式。
 *      シリーズ／漫画の「アーカイブURL」列も公式 (buildSeriesLinks / renderArchiveLink)。
 *   2. URL のドメイン: LINK_POLICY.unofficialDomains に当たれば非公式、officialDomains に当たれば公式。
 *   3. どちらにも当たらない (YouTube など、運営者が分からないドメイン) は「判定不能」(公式か不明)。
 * 公式として扱うドメイン・非公式として扱うドメインは、下の LINK_POLICY だけを編集すればよい。
 */
import {
  type StoryLink,
  type StoryLinkKind,
  type StoryLinkSource,
  buildSeriesLinks,
  buildStoryLinks,
  buildWikiOnlyLinks,
} from './story-links.ts';

export const LINK_POLICY = {
  /** 公式として扱うドメイン (サブドメインも含む)。ここに無い公式サイトは Notion の「公式ページURL」列で公式になる */
  officialDomains: ['asobistore.jp', 'idolmaster-official.jp', 'idolmaster.jp', 'bandainamcoent.co.jp'],
  /** 非公式として扱うドメイン (サブドメインも含む)。まとめ・辞典・SNS など */
  unofficialDomains: ['wikiwiki.jp', 'pixiv.net', 'wikipedia.org', 'fandom.com', 'x.com', 'twitter.com', 'note.com', 'hatenablog.com'],
  /** カードに出す最大件数。超えた分は「ほか N 件」として詳細ページへ誘導する */
  maxLinks: 2,
} as const;

export type LinkOrigin = 'official' | 'unofficial' | 'unknown';

/** ストーリーカードに出す優先順。詳細ページを上、その下に再生。非公式まとめ (wiki) は閲覧URLではないので出さない */
const STORY_KIND_PRIORITY: StoryLinkKind[] = ['detail', 'play', 'official', 'magazine', 'other'];
/** シリーズカード: アーカイブ(公式) → その他 → Wiki */
const SERIES_KIND_PRIORITY: StoryLinkKind[] = ['official', 'other', 'wiki'];
/** 衣装・カード一覧: Wiki URL のみ */
const WIKI_KIND_PRIORITY: StoryLinkKind[] = ['wiki'];

const KIND_LABEL: Partial<Record<StoryLinkKind, string>> = {
  play: '最初から再生',
  detail: '詳細ページ',
  official: '公式ページ',
  magazine: '関連雑誌',
  other: 'その他ページ',
  wiki: '非公式まとめ',
};

/** シリーズカードのラベル。アーカイブURLは ORIGIN_VIEW の公式バッジで出す (別種のアーカイブバッジは使わない) */
const SERIES_KIND_LABEL: Partial<Record<StoryLinkKind, string>> = {
  official: '公式ページ',
  other: 'その他ページ',
  wiki: '非公式まとめ',
};

const DETAIL_KIND_LABEL: Record<StoryLinkKind, string> = {
  play: '最初から再生',
  detail: '詳細ページ',
  official: '公式ページ',
  magazine: '関連雑誌',
  other: 'その他ページ',
  wiki: '非公式まとめ',
};

/** ストーリー詳細: 公式 / 非公式に分ける (wiki は非公式) */
export function partitionStoryLinks(links: readonly StoryLink[]): { official: StoryLink[]; unofficial: StoryLink[] } {
  const official: StoryLink[] = [];
  const unofficial: StoryLink[] = [];
  for (const l of links) {
    if (l.kind === 'wiki' || classifyLink(l.kind, l.url) === 'unofficial') unofficial.push(l);
    else official.push(l);
  }
  return { official, unofficial };
}

/** Wiki として扱うドメイン。ピクシブ百科事典は dic.pixiv.net だけ (pixiv.net 全体は含めない) */
const WIKI_DOMAINS = ['wikiwiki.jp', 'wikipedia.org', 'fandom.com', 'wikia.com'];

export const WIKI_PAGE_LABEL = 'Wikiページ';

export function isWikiSite(url: string): boolean {
  const host = hostnameOf(url);
  if (!host) return false;
  if (host === 'dic.pixiv.net') return true;
  return WIKI_DOMAINS.some((d) => matchesDomain(host, d));
}

/** ストーリー詳細のリンク表示名。Wiki 系のリンク先は専用ラベル。非公式の再生 URL は「関連リンク」 */
export function storyDetailLinkLabel(kind: StoryLinkKind, url: string): string {
  if (isWikiSite(url)) return WIKI_PAGE_LABEL;
  if (kind === 'play' && classifyLink(kind, url) === 'unofficial') return '関連リンク';
  return DETAIL_KIND_LABEL[kind];
}

export function displayHostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

function isAsobiStoryHost(host: string): boolean {
  const h = host.toLowerCase();
  return h === 'asobistory.asobistore.jp' || h.startsWith('asobistory.');
}

function isYouTubeHost(host: string): boolean {
  const h = host.toLowerCase();
  return matchesDomain(h, 'youtube.com') || matchesDomain(h, 'youtu.be');
}

/** ストーリー詳細のリンク行に付けるホスト注記 (括弧付き) */
export function storyDetailLinkHostSuffix(kind: StoryLinkKind, url: string): string {
  const host = hostnameOf(url);
  if (!host) return '';
  if (isAsobiStoryHost(host)) return '(ASOBI STORY)';
  if (isYouTubeHost(host)) return '(YouTube)';
  if (matchesDomain(host, 'wikiwiki.jp')) return '(ユーザーWiki)';
  const origin = classifyLink(kind, url);
  if (origin === 'unofficial' || kind === 'wiki') return '(外部 非公式サイト)';
  return '(外部 公式サイト)';
}

/** ストーリー詳細: ホスト名と注記を1行で (例: asobistory.asobistore.jp (ASOBI STORY)) */
export function storyDetailLinkHostLine(kind: StoryLinkKind, url: string): string {
  const host = displayHostOf(url);
  const suffix = storyDetailLinkHostSuffix(kind, url);
  return host ? `${host} ${suffix}` : suffix;
}

export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** host が domain そのもの、または domain のサブドメインか */
export const matchesDomain = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);

export function classifyLink(kind: StoryLinkKind, url: string): LinkOrigin {
  if (kind === 'wiki') return 'unofficial';
  if (kind === 'official') return 'official';
  const host = hostnameOf(url);
  if (!host) return 'unknown';
  if (LINK_POLICY.unofficialDomains.some((d) => matchesDomain(host, d))) return 'unofficial';
  if (LINK_POLICY.officialDomains.some((d) => matchesDomain(host, d))) return 'official';
  return 'unknown';
}

export interface ViewLink {
  kind: StoryLinkKind;
  url: string;
  label: string;
  host: string;
  origin: LinkOrigin;
}

export interface PickViewLinksOptions {
  max?: number;
  priority?: readonly StoryLinkKind[];
  labels?: Partial<Record<StoryLinkKind, string>>;
  /** カード上でリンクを縦に積む (詳細ページが再生の上に来る) */
  stack?: boolean;
}

/** カードに出すリンクを優先順に最大 maxLinks 件選ぶ。hidden は選ばれなかった件数 */
export function pickViewLinks(
  links: readonly StoryLink[],
  maxOrOpts: number | PickViewLinksOptions = LINK_POLICY.maxLinks,
): { shown: ViewLink[]; hidden: number } {
  const opts: PickViewLinksOptions = typeof maxOrOpts === 'number' ? { max: maxOrOpts } : maxOrOpts;
  const max = opts.max ?? LINK_POLICY.maxLinks;
  const priority = opts.priority ?? STORY_KIND_PRIORITY;
  const labels = opts.labels ?? KIND_LABEL;
  const candidates = priority.flatMap((kind) => links.filter((l) => l.kind === kind));
  const shown = candidates.slice(0, max).map((l) => ({
    kind: l.kind,
    url: l.url,
    label: isWikiSite(l.url) ? WIKI_PAGE_LABEL : (labels[l.kind] ?? KIND_LABEL[l.kind] ?? 'リンク'),
    host: hostnameOf(l.url),
    origin: classifyLink(l.kind, l.url),
  }));
  return { shown, hidden: Math.max(0, candidates.length - shown.length) };
}

/**
 * 公式 / 非公式は、渡された SVG をそのまま表示する。パスの書き直しや画像からの変換はしない。
 * 公式か不明は渡された図形が無いので、このファイルの疑問符のまま。
 */
const ORIGIN_VIEW: Record<LinkOrigin, { badge: string; hint: string; box: string; badgeBox: string; src?: string; icon?: string }> = {
  official: {
    badge: '公式',
    hint: '公式のページ',
    box: 'border-stone-300 bg-stone-50 text-stone-800 hover:border-stone-500',
    badgeBox: 'bg-stone-600 text-white',
    src: '/icons/link-official.svg',
  },
  unofficial: {
    badge: '非公式',
    hint: '第三者が運営する非公式のページ',
    box: 'border-stone-200 bg-stone-50 text-stone-500 hover:border-stone-300',
    badgeBox: 'bg-stone-400 text-white',
    src: '/icons/link-unofficial.svg',
  },
  unknown: {
    badge: '公式か不明',
    hint: '運営者を判定できないページ',
    box: 'border-stone-300 bg-stone-50 text-stone-800 hover:border-stone-500',
    badgeBox: 'bg-stone-600 text-white',
    icon: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true" class="shrink-0"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1 15v-2h2v2h-2Zm3.1-6.2-.9.9c-.5.5-.7.9-.7 1.8h-2v-.4c0-.8.3-1.5.9-2.1l1.2-1.2a1.5 1.5 0 0 0-.4-2.4 1.7 1.7 0 0 0-2.4.9l-1.8-.8a3.7 3.7 0 0 1 6.5-.1c.5 1 .3 2.4-.4 3.4Z"/></svg>',
  },
};

function iconSrc(path: string): string {
  const raw = typeof import.meta.env?.BASE_URL === 'string' ? import.meta.env.BASE_URL : '/';
  return `${raw.replace(/\/+$/, '')}${path}`;
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * 任意の StoryLink[] からカード下部のリンク行を作る (ORIGIN_VIEW バッジ付き)。
 * リンクが無ければ空文字。detailHref は「ほか N 件」の行き先 (サイト内詳細)。
 */
export function renderViewLinkList(links: readonly StoryLink[], detailHref: string, opts?: PickViewLinksOptions): string {
  const { shown, hidden } = pickViewLinks(links, opts);
  if (shown.length === 0) return '';
  const more = hidden > 0 ? `<a href="${esc(detailHref)}" class="self-center text-[11px] text-stone-500">ほか ${hidden} 件(詳細ページ)</a>` : '';
  return linkRow(shown.map(viewLinkHtml).join('') + more, opts?.stack === true);
}

/**
 * ストーリーカード下部のリンク行。リンクが無ければ空文字。
 * 外部リンクは別タブ + rel="noopener noreferrer"。公式/非公式は文字・色・アイコンの 3 つで示す。
 * ホスト名はカード上には出さず、マウスオーバーとスクリーンリーダー用の文言で示す。
 */
export function renderViewLinks(story: StoryLinkSource, detailHref: string, wikiUrl = ''): string {
  return renderViewLinkList(buildStoryLinks(story, wikiUrl), detailHref, { stack: true });
}

/** シリーズカード下部。公式URL／アーカイブURLは公式、その他／Wiki は通常判定 */
export function renderSeriesViewLinks(
  series: { officialUrl?: string; archiveUrl?: string; otherUrl?: string; wikiUrl?: string; categories?: readonly string[] },
  detailHref: string,
): string {
  return renderViewLinkList(buildSeriesLinks(series), detailHref, {
    priority: SERIES_KIND_PRIORITY,
    labels: SERIES_KIND_LABEL,
  });
}

/** 衣装・カードなど Wiki URL だけのカード下部 */
export function renderWikiViewLinks(wikiUrl: string | undefined, detailHref: string): string {
  return renderViewLinkList(buildWikiOnlyLinks(wikiUrl), detailHref, { priority: WIKI_KIND_PRIORITY });
}

/**
 * 漫画などの「アーカイブURL」リンク行。http(s) 以外は空文字。
 * アーカイブURL列は公式リンクとみなす (ORIGIN_VIEW の公式バッジ。ドメイン判定はしない)。
 */
export function renderArchiveLink(url: string, label = 'アーカイブで読む'): string {
  if (!/^https?:\/\//i.test(url.trim())) return '';
  const trimmed = url.trim();
  const link: ViewLink = { kind: 'official', url: trimmed, label, host: hostnameOf(trimmed), origin: 'official' };
  return linkRow(viewLinkHtml(link));
}

/** 漫画カード下部の「Xの投稿へ」リンク行 (公式アカウントの漫画投稿へのリンクだけ。画像の転載はしない)。空・不正な URL は空文字 */
export function renderMangaXLink(url: string, label = 'Xの投稿へ'): string {
  if (!/^https:\/\/x\.com\/[A-Za-z0-9_]+\/status\/\d+$/.test(url.trim())) return '';
  return `<div class="border-t border-stone-100 px-4 py-2 text-[11px]" data-x-post-link><a href="${esc(url.trim())}" target="_blank" rel="noopener noreferrer" class="font-medium text-stone-700">${esc(label)}<span aria-hidden="true"> ↗</span><span class="sr-only">(X の公式アカウントのポスト・別タブで開きます)</span></a></div>`;
}

const linkRow = (inner: string, stack = false): string =>
  `<div class="${stack ? 'flex flex-col items-start gap-1.5' : 'flex flex-wrap gap-x-2 gap-y-1.5'} border-t border-stone-100 px-4 py-2.5" data-view-links>${inner}</div>`;

function viewLinkHtml(l: ViewLink): string {
  const v = ORIGIN_VIEW[l.origin];
  const mark = v.src
    ? `<img src="${esc(iconSrc(v.src))}" width="14" height="14" alt="" class="h-3.5 w-3.5 shrink-0" />`
    : v.icon;
  const hostLine = storyDetailLinkHostLine(l.kind, l.url);
  const tip = hostLine
    ? `<span aria-hidden="true" class="pointer-events-none absolute bottom-full left-0 z-30 mb-1 hidden w-max max-w-64 rounded bg-stone-900 px-2 py-1.5 text-left text-[11px] font-normal leading-snug text-white shadow group-hover/vlink:block group-focus-visible/vlink:block"><span class="block font-medium">${esc(l.label)}</span><span class="mt-0.5 block break-all text-stone-200">${esc(hostLine)}</span></span>`
    : '';
  return `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" data-origin="${l.origin}" class="group/vlink relative z-0 inline-flex max-w-full items-center gap-1.5 rounded-md border px-1.5 py-1 text-[11px] leading-none no-underline transition hover:z-30 focus-visible:z-30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-stone-500 ${v.box}">${mark}<span class="shrink-0 rounded px-1 py-0.5 font-bold ${v.badgeBox}">${v.badge}</span><span class="truncate">${esc(l.label)}</span><span aria-hidden="true">↗</span><span class="sr-only">${hostLine ? ` ${esc(hostLine)}` : ''}(別タブで開きます)</span>${tip}</a>`;
}
