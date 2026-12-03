import json from '../../data/albums.json';

export const GET = () =>
  new Response(JSON.stringify(json), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
