import { siteConfig } from '../config/site';
import { loadClientLazy } from './data-source';
import { normalizeText } from './kana';
import { str, toArray, toTags } from './normalize';
import type { DocumentEntry } from './types';
import { withBase } from './url';

const rec = (r: unknown) => r as Record<string, unknown>;
const optNum = (v: unknown): number | null => {
  const text = str(v).replace(/,/g, '');
  const n = Number(text);
  return text !== '' && Number.isFinite(n) ? n : null;
};
const int = (v: unknown): number => {
  const n = Number(str(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** 公開用画像のパスだけを受け入れる (個人用のパスは GAS/API・同梱JSONから読み捨てる) */
const publicPaths = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, p] of Object.entries((rec(v) ?? {}) as Record<string, unknown>)) {
    const path = str(p);
    if (path && !/^private\//i.test(path)) out[k] = path;
  }
  return out;
};

export function normalizeDocuments(raw: unknown): DocumentEntry[] {
  return toArray(raw)
    .map(rec)
    .filter((r) => r && str(r.id) && str(r.name))
    .map((r, i) => ({
      id: str(r.id),
      name: str(r.name),
      category: str(r.category),
      seriesIds: toTags(r.seriesIds),
      tags: toTags(r.tags),
      media: toTags(r.media),
      characters: toTags(r.characters),
      units: toTags(r.units),
      relatedCharacters: toTags(r.relatedCharacters),
      costumeName: str(r.costumeName),
      text: str(r.text),
      note: str(r.note),
      url: str(r.url),
      imageCredit: str(r.imageCredit),
      order: Number.isFinite(Number(r.order)) && r.order !== undefined && str(r.order) !== '' ? Number(r.order) : 9999 + i,
      sortOrder: optNum(r.order),
      date: str(r.date),
      publicImages: publicPaths(r.publicImages),
    }))
    .filter((doc) => {
      if (!doc.name.trim()) return false;
      return Boolean(
        doc.category ||
          doc.costumeName ||
          doc.text ||
          doc.note ||
          doc.url ||
          doc.imageCredit ||
          doc.date ||
          doc.tags.length ||
          doc.media.length ||
          doc.characters.length ||
          doc.units.length ||
          doc.relatedCharacters.length ||
          doc.seriesIds.length ||
          Object.keys(doc.publicImages).length,
      );
    });
}

export interface PreparedDocument extends DocumentEntry {
  haystack: string;
}

export function prepareDocuments(entries: DocumentEntry[]): PreparedDocument[] {
  return entries.map((e) => ({
    ...e,
    haystack: normalizeText([e.name, e.category, e.text, e.note, e.costumeName, ...e.tags, ...e.media, ...e.characters, ...e.relatedCharacters, ...e.units].join('\n')),
  }));
}

const staticUrl = (version: string): string => `${withBase('/data/documents.json')}?v=${encodeURIComponent(version)}`;

export const loadDocumentsClient = async (version = '') => {
  const r = await loadClientLazy(siteConfig.documentsApiUrl, normalizeDocuments, staticUrl(version));
  return { documents: r.items, error: r.error };
};
