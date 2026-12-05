/**
 * ストーリーのカードに出す「閲覧URLリンク」の部品。選び方・公式判定・HTML 生成をここに集約する。
 * 一覧 (クライアントで HTML 文字列を組み立てる) でも、Astro のページ (set:html) でも、同じ関数で使える。
 * 依存は story-links.ts のみ (Node のテストからも読み込める)。
 *
 * 公式かどうかの判定 (上ほど優先):
 *   1. Notion のデータにあるもの: 「公式ページURL」列のリンク (kind=official) は公式、非公式まとめ (kind=wiki) は非公式。
 *   2. URL のドメイン: LINK_POLICY.unofficialDomains に当たれば非公式、officialDomains に当たれば公式。
 *   3. どちらにも当たらない (YouTube など、運営者が分からないドメイン) は「判定不能」(公式か不明)。
 * 公式として扱うドメイン・非公式として扱うドメインは、下の LINK_POLICY だけを編集すればよい。
 */
import { type StoryLink, type StoryLinkKind, type StoryLinkSource, buildStoryLinks } from './story-links.ts';

export const LINK_POLICY = {
  /** 公式として扱うドメイン (サブドメインも含む)。ここに無い公式サイトは Notion の「公式ページURL」列で公式になる */
  officialDomains: ['asobistore.jp', 'idolmaster-official.jp', 'idolmaster.jp', 'bandainamcoent.co.jp'],
  /** 非公式として扱うドメイン (サブドメインも含む)。まとめ・辞典・SNS など */
  unofficialDomains: ['wikiwiki.jp', 'pixiv.net', 'wikipedia.org', 'fandom.com', 'x.com', 'twitter.com', 'note.com', 'hatenablog.com'],
  /** カードに出す最大件数。超えた分は「ほか N 件」として詳細ページへ誘導する */
  maxLinks: 2,
} as const;

export type LinkOrigin = 'official' | 'unofficial' | 'unknown';

/** カードに出す優先順 (閲覧に直結するものが先頭)。非公式まとめ (wiki) は閲覧URLではないので出さない */
const KIND_PRIORITY: StoryLinkKind[] = ['play', 'detail', 'official', 'magazine', 'other'];
const KIND_LABEL: Partial<Record<StoryLinkKind, string>> = {
  play: '最初から再生',
  detail: '詳細ページ',
  official: '公式ページ',
  magazine: '関連雑誌',
  other: 'その他ページ',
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

/** ストーリー詳細のリンク表示名。非公式の再生 URL は「関連リンク」 */
export function storyDetailLinkLabel(kind: StoryLinkKind, url: string): string {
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

/** カードに出すリンクを優先順に最大 maxLinks 件選ぶ。hidden は選ばれなかった件数 */
export function pickViewLinks(links: readonly StoryLink[], max: number = LINK_POLICY.maxLinks): { shown: ViewLink[]; hidden: number } {
  const candidates = KIND_PRIORITY.flatMap((kind) => links.filter((l) => l.kind === kind));
  const shown = candidates.slice(0, max).map((l) => ({
    kind: l.kind,
    url: l.url,
    label: KIND_LABEL[l.kind] ?? 'リンク',
    host: hostnameOf(l.url),
    origin: classifyLink(l.kind, l.url),
  }));
  return { shown, hidden: Math.max(0, candidates.length - shown.length) };
}

const ORIGIN_VIEW: Record<LinkOrigin, { badge: string; hint: string; box: string; badgeBox: string; icon: string }> = {
  official: {
    badge: '公式',
    hint: '公式のページ',
    // 一覧で目立たないようサイト chrome と同じ stone の無彩色（emerald 等の彩度色は使わない）
    box: 'border-stone-300 bg-stone-50 text-stone-800 hover:border-stone-500',
    badgeBox: 'bg-stone-600 text-white',
    icon: '<path d="M12 2.5 4.5 5.6v5.7c0 4.6 3.1 8.6 7.5 10.2 4.4-1.6 7.5-5.6 7.5-10.2V5.6L12 2.5Zm-1.2 13.3-3.3-3.3 1.4-1.4 1.9 1.9 4.4-4.4 1.4 1.4-5.8 5.8Z"/>',
  },
  unofficial: {
    badge: '非公式',
    hint: '第三者が運営する非公式のページ',
    box: 'border-slate-300 bg-slate-50 text-slate-700 hover:border-slate-400',
    badgeBox: 'bg-slate-500 text-white',
    icon: '<path d="M12 3.2 1.8 20.8h20.4L12 3.2Zm-1 6.6h2v5.4h-2V9.8Zm0 6.8h2v2h-2v-2Z"/>',
  },
  unknown: {
    badge: '公式か不明',
    hint: '運営者を判定できないページ',
    box: 'border-stone-300 bg-stone-50 text-stone-800 hover:border-stone-500',
    badgeBox: 'bg-stone-600 text-white',
    icon: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1 15v-2h2v2h-2Zm3.1-6.2-.9.9c-.5.5-.7.9-.7 1.8h-2v-.4c0-.8.3-1.5.9-2.1l1.2-1.2a1.5 1.5 0 0 0-.4-2.4 1.7 1.7 0 0 0-2.4.9l-1.8-.8a3.7 3.7 0 0 1 6.5-.1c.5 1 .3 2.4-.4 3.4Z"/>',
  },
};

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * カード下部のリンク行 (HTML 文字列)。リンクが無ければ空文字 (何も出さない)。
 * 外部リンクは別タブ + rel="noopener noreferrer"。公式/非公式は文字・色・アイコンの 3 つで示す。
 * detailHref はカードが指す詳細ページ (「ほか N 件」の行き先)。
 */
export function renderViewLinks(story: StoryLinkSource, detailHref: string, wikiUrl = ''): string {
  const { shown, hidden } = pickViewLinks(buildStoryLinks(story, wikiUrl));
  if (shown.length === 0) return '';
  const more = hidden > 0 ? `<a href="${esc(detailHref)}" class="self-center text-[11px] text-stone-500">ほか ${hidden} 件(詳細ページ)</a>` : '';
  return linkRow(shown.map(viewLinkHtml).join('') + more);
}

/** 漫画カード下部の「アーカイブで読む」リンク行。http(s) 以外の URL は出さない (空文字) */
export function renderArchiveLink(url: string, label = 'アーカイブで読む'): string {
  if (!/^https?:\/\//i.test(url.trim())) return '';
  const link: ViewLink = { kind: 'detail', url: url.trim(), label, host: hostnameOf(url.trim()), origin: classifyLink('detail', url.trim()) };
  return linkRow(viewLinkHtml(link));
}

/** 漫画カード下部の「Xの投稿へ」リンク行 (公式アカウントの漫画投稿へのリンクだけ。画像の転載はしない)。空・不正な URL は空文字 */
export function renderMangaXLink(url: string, label = 'Xの投稿へ'): string {
  if (!/^https:\/\/x\.com\/[A-Za-z0-9_]+\/status\/\d+$/.test(url.trim())) return '';
  return `<div class="border-t border-stone-100 px-4 py-2 text-[11px]" data-x-post-link><a href="${esc(url.trim())}" target="_blank" rel="noopener noreferrer" class="font-medium text-stone-700">${esc(label)}<span aria-hidden="true"> ↗</span><span class="sr-only">(X の公式アカウントのポスト・別タブで開きます)</span></a></div>`;
}

const linkRow = (inner: string): string => `<div class="flex flex-wrap gap-x-2 gap-y-1.5 border-t border-stone-100 px-4 py-2.5" data-view-links>${inner}</div>`;

function viewLinkHtml(l: ViewLink): string {
  const v = ORIGIN_VIEW[l.origin];
  return `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" data-origin="${l.origin}" title="${esc(`${v.hint}: ${l.host}`)}" class="inline-flex max-w-full items-center gap-1.5 rounded-md border px-1.5 py-1 text-[11px] leading-none no-underline transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-stone-500 ${v.box}"><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true" class="shrink-0">${v.icon}</svg><span class="rounded px-1 py-0.5 font-bold ${v.badgeBox}">${v.badge}</span><span class="truncate">${esc(l.label)}</span><span class="hidden truncate text-[10px] opacity-70 sm:inline">${esc(l.host)}</span><span aria-hidden="true">↗</span><span class="sr-only">(別タブで開きます)</span></a>`;
}
