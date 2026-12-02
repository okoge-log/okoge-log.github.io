import { siteConfig } from '../config/site';
import seriesJson from '../data/series.json';
import storiesJson from '../data/stories.json';
import storiesMeta from '../data/stories.meta.json';
import { loadClient, loadFromApi } from './data-source';
import { normalizeText } from './kana';
import { str, toArray, toTags } from './normalize';
import { type StoryLink, type StoryLinkKind, buildStoryLinks } from './story-links';
import type { SeriesEntry, StoryEntry, StoryMeta } from './types';

const num = (v: unknown): number | null => {
  const text = str(v);
  if (!text) return null;
  const n = Number(text.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};
const bool = (v: unknown): boolean => v === true || ['true', 'yes', '1', '○'].includes(str(v).toLowerCase());
const rec = (r: unknown) => r as Record<string, unknown>;

export function normalizeStories(raw: unknown): StoryEntry[] {
  return toArray(raw)
    .map(rec)
    .filter((r) => r && str(r.id) && str(r.name))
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
      relatedIds: toTags(r.relatedIds),
      sourceId: str(r.sourceId),
      videoId: str(r.videoId),
      videoStart: num(r.videoStart),
      officialUrl: str(r.officialUrl),
      otherUrl: str(r.otherUrl),
      magazineId: str(r.magazineId),
    }));
}

export function normalizeSeries(raw: unknown): SeriesEntry[] {
  return toArray(raw)
    .map(rec)
    .filter((r) => r && str(r.id) && str(r.name))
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
        wikiUrl: str(r.wikiUrl),
        archiveUrl: str(r.archiveUrl),
        otherUrl: str(r.otherUrl),
        text: str(r.text),
        note: str(r.note),
        altNames: toTags(r.altNames),
        portalId: str(r.portalId),
        isSerial: bool(r.isSerial),
        order: num(r.order) ?? i,
        refs: { cards: toTags(refs.cards), costumes: toTags(refs.costumes), manga: toTags(refs.manga) },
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

const BUNDLED_STORIES = normalizeStories(storiesJson);
const BUNDLED_SERIES = normalizeSeries(seriesJson);
export const bundledStories = (): StoryEntry[] => BUNDLED_STORIES;
export const bundledSeries = (): SeriesEntry[] => BUNDLED_SERIES;

export function loadStoryMeta(): StoryMeta {
  const m = storiesMeta as { fetchedAt?: string; counts?: { stories?: number; series?: number }; categories?: StoryMeta['categories'] };
  return {
    fetchedAt: m.fetchedAt,
    counts: { stories: m.counts?.stories ?? BUNDLED_STORIES.length, series: m.counts?.series ?? BUNDLED_SERIES.length },
    categories: m.categories ?? [],
  };
}

export const loadStoriesAtBuild = (): Promise<StoryEntry[]> =>
  loadFromApi(siteConfig.storiesApiUrl, normalizeStories, BUNDLED_STORIES, 'ストーリー');
export const loadSeriesAtBuild = (): Promise<SeriesEntry[]> =>
  loadFromApi(siteConfig.seriesApiUrl, normalizeSeries, BUNDLED_SERIES, 'シリーズ');

export const loadStoriesClient = async () => {
  const r = await loadClient(siteConfig.storiesApiUrl, normalizeStories, BUNDLED_STORIES);
  return { stories: r.items, error: r.error };
};
export const loadSeriesClient = async () => {
  const r = await loadClient(siteConfig.seriesApiUrl, normalizeSeries, BUNDLED_SERIES);
  return { series: r.items, error: r.error };
};

export const MEDIA_ORDER = ['モバエム', 'エムステ', 'サイスタ', 'ポータル'];
export const mediaLabel = (media: string): string => media || '媒体不明';

export const LINK_LABELS: Record<StoryLinkKind, { label: string; note: string; thirdParty: boolean }> = {
  official: { label: '公式ページ', note: '公式サイト', thirdParty: true },
  detail: { label: 'アーカイブ詳細', note: 'アソビストア アーカイブ(公式)', thirdParty: true },
  play: { label: '再生・閲覧', note: 'アーカイブ/YouTube などの外部サービス', thirdParty: true },
  magazine: { label: '関連雑誌', note: 'アソビストア アーカイブ(公式)', thirdParty: true },
  other: { label: 'その他ページ', note: '外部サイト', thirdParty: true },
  wiki: { label: '非公式まとめ', note: '非公式のまとめサイト (第三者)', thirdParty: true },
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
