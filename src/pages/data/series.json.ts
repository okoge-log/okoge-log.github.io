import seriesJson from '../../data/series.json';
import { isPublished } from '../../lib/normalize';

export const GET = () =>
  new Response(JSON.stringify((seriesJson as unknown[]).filter(isPublished)), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
