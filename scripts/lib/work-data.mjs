/**
 * 作業環境の手動編集が読み書きする JSON。
 * 置き場は非公開 R2 の work-data/。GitHub の dev が手元より古いあいだも、作業環境の保存はここを正本にする。
 */
import path from 'node:path';

export const WORK_DATA_PREFIX = 'work-data/';
export const WORK_DATA_BUCKET = 'okoge-private';

export const WORK_DATA_FILES = [
  'albums.json',
  'call-table.json',
  'call-table.sample.json',
  'cards.json',
  'character-thumbnails.json',
  'characters.json',
  'colors.json',
  'costume-types.json',
  'costumes.json',
  'documents.json',
  'light-items.json',
  'lights.json',
  'manga-x-links.json',
  'manga.json',
  'manual-additions.json',
  'music-creators.json',
  'preferences.json',
  'series.json',
  'songs.json',
  'stories.json',
  'story-categories.json',
  'units.json',
];

export const workDataKey = (file) => `${WORK_DATA_PREFIX}${path.basename(file)}`;

export const fileNameOf = (file) => path.basename(String(file || ''));

const CARD_LIST_OMIT = new Set(['note', 'tourNo1', 'relatedIds', 'relatedCharacters', 'costumeName']);

export function seriesOrderOf(seriesIds, orderBySeriesId) {
  const first = seriesIds?.[0];
  if (!first) return null;
  const value = orderBySeriesId.get(first);
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function publicDataBody(name, files) {
  const data = files[name];
  if (data == null) return null;
  if (name === 'cards.json' && Array.isArray(data)) {
    return data.map((card) => Object.fromEntries(Object.entries(card).filter(([key]) => !CARD_LIST_OMIT.has(key))));
  }
  if (name === 'stories.json' && Array.isArray(data)) {
    const orderBySeriesId = new Map((files['series.json'] || []).map((series) => [series.id, series.order ?? null]));
    return data.map((story) => {
      if (story.seriesOrder !== undefined) return story;
      const seriesOrder = seriesOrderOf(story.seriesIds || [], orderBySeriesId);
      return seriesOrder === null ? story : { ...story, seriesOrder };
    });
  }
  return data;
}

export const PUBLIC_DATA_FILES = new Set([
  'albums.json',
  'call-table.json',
  'cards.json',
  'characters.json',
  'costume-types.json',
  'costumes.json',
  'documents.json',
  'light-items.json',
  'lights.json',
  'manga.json',
  'music-creators.json',
  'preferences.json',
  'series.json',
  'songs.json',
  'stories.json',
  'units.json',
]);
