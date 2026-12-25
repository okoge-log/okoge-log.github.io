import seriesJson from '../../data/series.json';

export const GET = () =>
  new Response(JSON.stringify(seriesJson), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
