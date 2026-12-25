/**
 * ストーリーのリンクを素の値から組み立てる。
 * Notion の数式「詳細URL」「エピソード再生URL」「非公式まとめURL」「一覧表示リンク」と同じ規則を再現したもの
 * (数式の結果そのものは取り込まず、識別ID・動画ID・URL列などの素の値から表示側で生成する)。
 */
export interface StoryLinkSource {
  categories: string[];
  sourceId: string;
  archiveMissing: boolean;
  officialUrl: string;
  otherUrl: string;
  videoId: string;
  videoStart: number | null;
  episodeNo: number | null;
  magazineId: string;
}

export type StoryLinkKind = 'official' | 'detail' | 'play' | 'magazine' | 'other' | 'wiki';
export interface StoryLink {
  kind: StoryLinkKind;
  url: string;
}

const ASOBISTORY = 'https://asobistory.asobistore.jp';
const DETAIL_PATH: Record<string, string> = {
  'CONNECT WITH STAGE！': 'connectwithstage',
  'CONNECT WITH MUSIC！': 'connectwithmusic',
  'CONNECT WITH OTHERS！': 'connectwithothers',
  イベントアルバム: 'eventalbum',
  雑誌: 'comic',
  SideMemories: 'sidememories',
  '315 DRAMA ON ST@GE': 'dramaonstage',
};
const NO_DETAIL = new Set(['アイドルたちの1コマ', '日常での１コマ']);
const NO_ARCHIVE = new Set(['リアルイベント', 'Other']);

export function buildStoryLinks(s: StoryLinkSource, wikiUrl = ''): StoryLink[] {
  const first = s.categories[0] ?? '';
  const archived = !s.archiveMissing && !NO_ARCHIVE.has(first);
  const links: StoryLink[] = [];
  const add = (kind: StoryLinkKind, url: string) => {
    if (url && /^https?:\/\//i.test(url) && !links.some((l) => l.url === url)) links.push({ kind, url });
  };
  add('official', s.officialUrl);

  let detail = '';
  if (s.archiveMissing) detail = '';
  else if (s.categories.join('') === 'Other') detail = s.otherUrl;
  else if (!s.sourceId || NO_DETAIL.has(s.categories.join('')) || s.videoId) detail = '';
  else if (DETAIL_PATH[s.categories.join('')]) detail = `${ASOBISTORY}/${DETAIL_PATH[s.categories.join('')]}/detail/${s.sourceId}/`;
  add('detail', detail);

  let play = '';
  if (s.sourceId && archived) {
    const ep = 101 + (s.episodeNo ?? 0);
    if (first === 'SideMemories' || first === '315 DRAMA ON ST@GE' || first === '日常での１コマ')
      play = `${ASOBISTORY}/adventure/entrance/${s.sourceId}/${ep}`;
    else if (/^CONNECT WITH (STAGE|MUSIC|OTHERS)！$/.test(first)) play = `${ASOBISTORY}/episode/entrance/${s.sourceId}/1`;
    else if (first === 'アイドルたちの1コマ') play = `${ASOBISTORY}/episode/entrance/${s.sourceId}`;
  } else if (s.videoId) {
    play = `https://www.youtube.com/watch?v=${s.videoId}${s.videoStart !== null && s.videoStart >= 0 ? `&t=${s.videoStart}` : ''}`;
  } else if (s.otherUrl) play = s.otherUrl;
  add('play', play);

  if (s.magazineId) add('magazine', `${ASOBISTORY}/comic/detail/${s.magazineId}/`);
  add('other', s.otherUrl);
  if (!s.otherUrl) add('wiki', wikiUrl);
  return links;
}

export const SERIES_REAL_EVENT = 'リアルイベント';

export function isRealEventSeries(categories: readonly string[] | undefined): boolean {
  return (categories ?? []).includes(SERIES_REAL_EVENT);
}

/** シリーズの閲覧URL。リアルイベントは公式URL、それ以外はアーカイブURL。未移行のリアルイベントはアーカイブURLを公式として読む */
export function seriesPageUrl(s: { officialUrl?: string; archiveUrl?: string; categories?: readonly string[] }): string {
  const official = (s.officialUrl ?? '').trim();
  if (/^https?:\/\//i.test(official)) return official;
  return (s.archiveUrl ?? '').trim();
}

/** シリーズの外部リンク。公式URL／アーカイブURLは公式扱い (kind=official)。その他 → Wiki の順。portalId は対象外 */
export function buildSeriesLinks(s: {
  officialUrl?: string;
  archiveUrl?: string;
  otherUrl?: string;
  wikiUrl?: string;
  categories?: readonly string[];
}): StoryLink[] {
  const links: StoryLink[] = [];
  const add = (kind: StoryLinkKind, raw: string | undefined) => {
    const url = (raw ?? '').trim();
    if (url && /^https?:\/\//i.test(url) && !links.some((l) => l.url === url)) links.push({ kind, url });
  };
  add('official', seriesPageUrl(s));
  add('other', s.otherUrl);
  add('wiki', s.wikiUrl);
  return links;
}

/** 衣装・カードなど Wiki URL だけのエントリ用 */
export function buildWikiOnlyLinks(wikiUrl: string | undefined): StoryLink[] {
  const url = (wikiUrl ?? '').trim();
  return url && /^https?:\/\//i.test(url) ? [{ kind: 'wiki', url }] : [];
}

