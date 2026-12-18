import { siteConfig } from '../config/site';
import storyCategories from '../data/story-categories.json';
import { loadClientLazy } from './data-source';
import { normalizeText } from './kana';
import { isPublished, str, toArray, toTags } from './normalize';
import { MEDIA_ORDER, seriesOrderOf } from './story-sort';
import { type StoryLink, type StoryLinkKind, buildStoryLinks } from './story-links';
import type { SeriesEntry, StoryEntry, StoryMeta } from './types';
import { withBase } from './url';
import { normalizeXPostUrl } from './x-post';

const num = (v: unknown): number | null => {
  const text = str(v);
  if (!text) return null;
  const n = Number(text.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};
const bool = (v: unknown): boolean => v === true || ['true', 'yes', '1', '○'].includes(str(v).toLowerCase());
const rec = (r: unknown) => r as Record<string, unknown>;

/** 公開用画像のパスだけを受け入れる。private/ から始まるパスは読み捨てる */
function publicImagePaths(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, p] of Object.entries((rec(v) ?? {}) as Record<string, unknown>)) {
    const path = str(p);
    if (path && !/^private\//i.test(path)) out[k] = path;
  }
  return out;
}

export function normalizeStories(raw: unknown): StoryEntry[] {
  return toArray(raw)
    .map(rec)
    .filter((r) => r && str(r.id) && str(r.name) && isPublished(r))
    .map((r, i) => ({
      id: str(r.id),
      name: str(r.name),
      date: str(r.date),
      media: str(r.media),
      categories: toTags(r.categories),
      seriesIds: toTags(r.seriesIds),
      characters: toTags(r.characters),
      pickupCharacters: toTags(r.pickupCharacters),
      units: toTags(r.units),
      paidTypes: toTags(r.paidTypes),
      tags: toTags(r.tags),
      synopsis: str(r.synopsis),
      note: str(r.note),
      altNames: toTags(r.altNames),
      episodeNo: num(r.episodeNo),
      episodeCount: num(r.episodeCount),
      episodeLabel: str(r.episodeLabel),
      stillCount: num(r.stillCount),
      hasVoice: bool(r.hasVoice),
      voiceMissing: bool(r.voiceMissing),
      isEpisode: bool(r.isEpisode),
      isMulti: bool(r.isMulti),
      timelineHidden: bool(r.timelineHidden),
      timelineOnly: bool(r.timelineOnly),
      archiveMissing: bool(r.archiveMissing),
      order: num(r.order) ?? i,
      orderValue: num(r.order),
      seriesOrder: num(r.seriesOrder),
      relatedIds: toTags(r.relatedIds),
      songIds: toTags(r.songIds),
      albumIds: toTags(r.albumIds),
      sourceId: str(r.sourceId),
      videoId: str(r.videoId),
      videoStart: num(r.videoStart),
      officialUrl: str(r.officialUrl),
      otherUrl: str(r.otherUrl),
      xPostUrl: normalizeXPostUrl(r.xPostUrl),
      magazineId: str(r.magazineId),
    }));
}

/** seriesOrder が無いストーリー(同梱JSON・GAS APIが未対応のとき)に、シリーズの order から order(シリーズ) を補う */
export function withSeriesOrder(stories: StoryEntry[], series: SeriesEntry[]): StoryEntry[] {
  const orderById = new Map(series.map((s) => [s.id, s.orderValue]));
  return stories.map((s) => (s.seriesOrder === null ? { ...s, seriesOrder: seriesOrderOf(s.seriesIds, orderById) } : s));
}

export function normalizeSeries(raw: unknown): SeriesEntry[] {
  return toArray(raw)
    .map(rec)
    .filter((r) => r && str(r.id) && str(r.name) && isPublished(r))
    .map((r, i) => {
      const refs = (rec(r.refs) ?? {}) as Record<string, unknown>;
      return {
        id: str(r.id),
        name: str(r.name),
        date: str(r.date),
        media: toTags(r.media),
        categories: toTags(r.categories),
        characters: toTags(r.characters),
        units: toTags(r.units),
        storyIds: toTags(r.storyIds),
        relatedIds: toTags(r.relatedIds),
        songIds: toTags(r.songIds),
        albumIds: toTags(r.albumIds),
        wikiUrl: str(r.wikiUrl),
        archiveUrl: str(r.archiveUrl),
        otherUrl: str(r.otherUrl),
        text: str(r.text),
        note: str(r.note),
        altNames: toTags(r.altNames),
        portalId: str(r.portalId),
        isSerial: bool(r.isSerial),
        order: num(r.order) ?? i,
        orderValue: num(r.order),
        refs: { cards: toTags(refs.cards), costumes: toTags(refs.costumes), manga: toTags(refs.manga) },
        publicImages: publicImagePaths(r.publicImages),
      };
    });
}

export interface PreparedStory extends StoryEntry {
  haystack: string;
  year: string;
  /** 一覧用の主カテゴリ */
  category: string;
}

export interface PreparedSeries extends SeriesEntry {
  haystack: string;
  year: string;
  storyCount: number;
}

const yearOf = (date: string): string => date.slice(0, 4);

export function prepareStories(entries: StoryEntry[]): PreparedStory[] {
  return entries.map((e) => ({
    ...e,
    year: yearOf(e.date),
    category: e.categories[0] ?? '',
    haystack: normalizeText(
      [e.name, ...e.altNames, e.synopsis, e.note, e.media, ...e.categories, ...e.characters, ...e.units, ...e.tags, e.episodeLabel].join('\n'),
    ),
  }));
}

export function prepareSeries(entries: SeriesEntry[]): PreparedSeries[] {
  return entries.map((e) => ({
    ...e,
    year: yearOf(e.date),
    storyCount: e.storyIds.length,
    haystack: normalizeText([e.name, ...e.altNames, e.text, e.note, ...e.media, ...e.categories, ...e.characters, ...e.units].join('\n')),
  }));
}

export function loadStoryMeta(): StoryMeta {
  const m = storyCategories as { fetchedAt?: string; categories?: StoryMeta['categories'] };
  return { fetchedAt: m.fetchedAt, categories: m.categories ?? [] };
}

/** 静的JSON (ビルド時に dist/data/ へ出力) の取得先。fetchedAt を付けて更新時にキャッシュを切り替える */
const staticUrl = (name: string): string => `${withBase(`/data/${name}.json`)}?v=${encodeURIComponent(loadStoryMeta().fetchedAt ?? '')}`;

/** 一覧ページ用。初期HTMLに全データを埋め込まず、必要になった時点で取得する */
export const loadStoriesClient = async () => {
  const r = await loadClientLazy(siteConfig.storiesApiUrl, normalizeStories, staticUrl('stories'));
  return { stories: r.items, error: r.error };
};
export const loadSeriesClient = async () => {
  const r = await loadClientLazy(siteConfig.seriesApiUrl, normalizeSeries, staticUrl('series'));
  return { series: r.items, error: r.error };
};

export { MEDIA_ORDER };
/** 表示用ラベル。媒体が未指定のときは空文字 (一覧・詳細で「媒体不明」は出さない) */
export const mediaLabel = (media: string): string => media.trim();

export const hasStoryMedia = (media: string): boolean => Boolean(media.trim());

/** 外部リンクの注意書き (ストーリー詳細・シリーズ詳細で共通) */
export const EXTERNAL_LINK_NOTICE =
  '外部サイトへ移動します。リンク先は第三者が運営しているため、内容が変わったり、終了したりして、見られなくなることがあります。';
export const EXTERNAL_RIGHTS_NOTICE = '動画・画像・本文などの権利は、それぞれの権利者のものです。';

export const LINK_LABELS: Record<StoryLinkKind, { label: string; note: string; thirdParty: boolean }> = {
  official: { label: '公式ページ', note: '公式サイト', thirdParty: true },
  detail: { label: '詳細ページ', note: 'ASOBI STORY', thirdParty: true },
  play: { label: '最初から再生', note: '外部リンク', thirdParty: true },
  magazine: { label: '関連雑誌', note: 'ASOBI STORY', thirdParty: true },
  other: { label: 'その他ページ', note: '外部サイト', thirdParty: true },
  wiki: { label: '非公式まとめ', note: 'ユーザーWiki', thirdParty: true },
};

/** シリーズ1つ目の Wiki URL を補ってリンクを組み立てる (元DBの数式と同じ規則) */
export function linksOf(story: StoryEntry, seriesById: Map<string, SeriesEntry>): StoryLink[] {
  const wiki = seriesById.get(story.seriesIds[0] ?? '')?.wikiUrl ?? '';
  return buildStoryLinks(story, wiki);
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export const formatDate = (date: string): string => {
  const m = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[1]}年${Number(m[2])}月${Number(m[3])}日` : date;
};

/** 同じシリーズのストーリー (自分を除く) */
export function siblingsOf(story: StoryEntry, series: SeriesEntry[], storyById: Map<string, StoryEntry>): StoryEntry[] {
  const ids = new Set<string>();
  for (const s of series) if (story.seriesIds.includes(s.id)) for (const id of s.storyIds) ids.add(id);
  ids.delete(story.id);
  return [...ids].map((id) => storyById.get(id)).filter((s): s is StoryEntry => !!s);
}
