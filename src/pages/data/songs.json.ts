import json from '../../data/songs.json';

export const GET = () =>
  new Response(JSON.stringify(json), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
