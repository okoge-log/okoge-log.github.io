import { siteConfig } from '../config/site';
import authorsJson from '../data/manga-authors.json';
import mangaJson from '../data/manga.json';
import xLinksJson from '../data/manga-x-links.json';
import mangaMeta from '../data/manga.meta.json';
import { loadFromApi } from './data-source';
import { normalizeManga, normalizeMangaAuthors } from './manga';
import { type MangaXLinksFile, mergeMangaXLinks } from './manga-x-links';
import type { MangaAuthorEntry, MangaEntry } from './types';

/** ビルド時 (Astro サーバー側) 専用。クライアントのバンドルには含めない */
const withXLinks = (raw: unknown) => normalizeManga(mergeMangaXLinks(raw, xLinksJson as MangaXLinksFile));
const MANGA = withXLinks(mangaJson);
const AUTHORS = normalizeMangaAuthors(authorsJson);
export const mangaVersion = (): string =>
  [(mangaMeta as { fetchedAt?: string }).fetchedAt, (xLinksJson as MangaXLinksFile).updatedAt].filter(Boolean).join('+');
export const loadMangaAtBuild = (): Promise<MangaEntry[]> => loadFromApi(siteConfig.mangaApiUrl, withXLinks, MANGA, '漫画');
export const loadMangaAuthorsAtBuild = (): Promise<MangaAuthorEntry[]> =>
  loadFromApi(siteConfig.mangaAuthorsApiUrl, normalizeMangaAuthors, AUTHORS, '漫画作者');
