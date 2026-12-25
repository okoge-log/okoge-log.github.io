import lightsJson from '../../data/lights.json';

export const GET = () =>
  new Response(JSON.stringify(lightsJson), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
