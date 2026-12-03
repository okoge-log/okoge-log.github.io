import mangaJson from '../../data/manga.json';

export const GET = () =>
  new Response(JSON.stringify(mangaJson), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
