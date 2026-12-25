import preferencesJson from '../../data/preferences.json';

export const GET = () =>
  new Response(JSON.stringify(preferencesJson), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
