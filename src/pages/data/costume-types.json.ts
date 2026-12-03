import typesJson from '../../data/costume-types.json';

export const GET = () =>
  new Response(JSON.stringify(typesJson), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
