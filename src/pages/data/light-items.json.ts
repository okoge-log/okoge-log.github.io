import lightItemsJson from '../../data/light-items.json';

export const GET = () =>
  new Response(JSON.stringify(lightItemsJson), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
