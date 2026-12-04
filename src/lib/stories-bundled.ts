import { siteConfig } from '../config/site';
import seriesJson from '../data/series.json';
import storiesJson from '../data/stories.json';
import { loadFromApi } from './data-source';
import { normalizeSeries, normalizeStories, withSeriesOrder } from './stories';
import type { SeriesEntry, StoryEntry } from './types';

/**
 * ビルド時 (Astro のサーバー側) 専用。同梱の stories.json / series.json を直接読み込む。
 * クライアントのバンドルには含めないこと (一覧ページは /data/*.json を実行時に取得する)。
 */
const BUNDLED_STORIES = normalizeStories(storiesJson);
const BUNDLED_SERIES = normalizeSeries(seriesJson);
export const bundledStories = (): StoryEntry[] => BUNDLED_STORIES;
export const bundledSeries = (): SeriesEntry[] => BUNDLED_SERIES;

export const loadStoriesAtBuild = async (): Promise<StoryEntry[]> => {
  const [stories, series] = await Promise.all([
    loadFromApi(siteConfig.storiesApiUrl, normalizeStories, BUNDLED_STORIES, 'ストーリー'),
    loadSeriesAtBuild(),
  ]);
  return withSeriesOrder(stories, series);
};
export const loadSeriesAtBuild = (): Promise<SeriesEntry[]> =>
  loadFromApi(siteConfig.seriesApiUrl, normalizeSeries, BUNDLED_SERIES, 'シリーズ');
