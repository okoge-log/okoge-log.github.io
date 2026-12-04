import { siteConfig } from '../config/site';
import { loadClientLazy } from './data-source';
import { normalizeText } from './kana';
import { str, toArray, toTags } from './normalize';
import { normalizeXPostUrl } from './x-post';
import type { MangaAuthorEntry, MangaEntry } from './types';
import { withBase } from './url';

const rec = (r: unknown) => r as Record<string, unknown>;
const int = (v: unknown): number => {
  const n = Number(str(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** 漫画の画像は常に個人用。GAS/API・同梱JSONに画像パスが含まれていても読み込まない (publicImages は持たない) */
export function normalizeManga(raw: unknown): MangaEntry[] {
  return toArray(raw)
    .map(rec)
    .filter((r) => r && str(r.id) && str(r.name))
    .map((r, i) => ({
      id: str(r.id),
      name: str(r.name),
      media: toTags(r.media),
      tags: toTags(r.tags),
      seriesIds: toTags(r.seriesIds),
      seriesNames: toTags(r.seriesNames),
      characters: toTags(r.characters),
      mainCharacters: toTags(r.mainCharacters),
      units: toTags(r.units),
      authorIds: toTags(r.authorIds),
      authorNames: toTags(r.authorNames),
      scene: toTags(r.scene),
      relatedCharacters: toTags(r.relatedCharacters),
      text: str(r.text),
      note: str(r.note),
      archiveUrl: str(r.archiveUrl),
      xPostUrl: normalizeXPostUrl(r.xPostUrl),
      date: str(r.date),
      order: Number.isFinite(Number(r.order)) && str(r.order) !== '' ? Number(r.order) : 100000 + i,
    }));
}

export function normalizeMangaAuthors(raw: unknown): MangaAuthorEntry[] {
  return toArray(raw)
    .map(rec)
    .filter((r) => r && str(r.id) && str(r.name))
    .map((r) => ({
      id: str(r.id),
      name: str(r.name),
      reading: str(r.reading),
      tags: toTags(r.tags),
      note: str(r.note),
      characters: toTags(r.characters),
      units: toTags(r.units),
    }));
}

export interface PreparedManga extends MangaEntry {
  haystack: string;
}

export function prepareManga(entries: MangaEntry[]): PreparedManga[] {
  return entries.map((e) => ({
    ...e,
    haystack: normalizeText([e.name, e.text, e.note, ...e.seriesNames, ...e.authorNames, ...e.tags, ...e.media, ...e.scene, ...e.characters, ...e.relatedCharacters, ...e.units].join('\n')),
  }));
}

const staticUrl = (version: string): string => `${withBase('/data/manga.json')}?v=${encodeURIComponent(version)}`;

export const loadMangaClient = async (version = '') => {
  const r = await loadClientLazy(siteConfig.mangaApiUrl, normalizeManga, staticUrl(version));
  return { manga: r.items, error: r.error };
};

/** アーカイブURLを http(s) のものだけ受け入れる (相対パスなどの壊れた値は null) */
export const safeExternalUrl = (v: string): string | null => (/^https?:\/\//i.test(v) ? v : null);
