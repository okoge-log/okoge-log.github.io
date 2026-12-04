import mangaJson from '../../data/manga.json';
import xLinksJson from '../../data/manga-x-links.json';
import { type MangaXLinksFile, mergeMangaXLinks } from '../../lib/manga-x-links';

export const GET = () =>
  new Response(JSON.stringify(mergeMangaXLinks(mangaJson, xLinksJson as MangaXLinksFile)), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
