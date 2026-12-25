import charactersJson from '../../data/characters.json';

export const GET = () =>
  new Response(JSON.stringify(charactersJson), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
