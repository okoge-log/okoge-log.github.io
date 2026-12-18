import seriesJson from '../../data/series.json';
import storiesJson from '../../data/stories.json';
import { isPublished } from '../../lib/normalize';
import { seriesOrderOf } from '../../lib/story-sort';

const orderBySeriesId = new Map((seriesJson as { id: string; order?: number }[]).filter(isPublished).map((s) => [s.id, s.order ?? null]));

/** 一覧ページが実行時に取得する静的JSON (dist/data/stories.json)。初期HTML・JSには埋め込まない。order(シリーズ) はここで補う */
const body = (storiesJson as { seriesIds?: string[]; seriesOrder?: number }[]).filter(isPublished).map((s) => {
  if (s.seriesOrder !== undefined) return s;
  const seriesOrder = seriesOrderOf(s.seriesIds ?? [], orderBySeriesId);
  return seriesOrder === null ? s : { ...s, seriesOrder };
});

export const GET = () => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
