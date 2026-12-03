import json from '../../data/music-creators.json';

export const GET = () =>
  new Response(JSON.stringify(json), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
