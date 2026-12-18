import { siteConfig } from '../config/site';
import { loadClientLazy } from './data-source';
import { normalizeText } from './kana';
import type { CostumeSortable } from './costume-sort';
import { isPublished, str, toArray, toTags } from './normalize';
import type { CostumeEntry, CostumeTypeEntry } from './types';
import { withBase } from './url';

const rec = (r: unknown) => r as Record<string, unknown>;
const bool = (v: unknown): boolean => v === true || ['true', 'yes', '1', '○'].includes(str(v).toLowerCase());
const optNum = (v: unknown): number | null => {
  const text = str(v).replace(/,/g, '');
  const n = Number(text);
  return text !== '' && Number.isFinite(n) ? n : null;
};
const int = (v: unknown): number => {
  const n = Number(str(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/**
 * 公開用画像のパスだけを受け入れる。GAS API・同梱JSONに個人用画像のパスが紛れ込んでも読み捨てる
 * (個人用画像のパスは src/data/private/ の索引からのみ解決する)。
 */
const publicPaths = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, p] of Object.entries((rec(v) ?? {}) as Record<string, unknown>)) {
    const path = str(p);
    if (path && !/^private\//i.test(path)) out[k] = path;
  }
  return out;
};

export function normalizeCostumes(raw: unknown): CostumeEntry[] {
  return toArray(raw)
    .map(rec)
    .filter((r) => r && str(r.id) && str(r.name) && isPublished(r))
    .map((r, i) => ({
      id: str(r.id),
      name: str(r.name),
      typeId: str(r.typeId),
      character: str(r.character),
      relatedCharacters: toTags(r.relatedCharacters),
      units: toTags(r.units),
      seriesIds: toTags(r.seriesIds),
      seriesNames: toTags(r.seriesNames),
      cardIds: toTags(r.cardIds),
      media: toTags(r.media),
      kinds: toTags(r.kinds),
      variant: str(r.variant),
      storyOnly: bool(r.storyOnly),
      role: str(r.role),
      photoName: str(r.photoName),
      note: str(r.note),
      imageCredit: str(r.imageCredit),
      wikiUrl: str(r.wikiUrl),
      order: Number.isFinite(Number(r.order)) && r.order !== undefined ? Number(r.order) : i,
      sortOrder: optNum(r.order),
      date: str(r.date),
      publicImages: publicPaths(r.publicImages),
    }));
}

export function normalizeCostumeTypes(raw: unknown): CostumeTypeEntry[] {
  return toArray(raw)
    .map(rec)
    .filter((r) => r && str(r.id) && str(r.name) && isPublished(r))
    .map((r, i) => ({
      id: str(r.id),
      name: str(r.name),
      summary: str(r.summary),
      description: str(r.description),
      note: str(r.note),
      media: toTags(r.media),
      tags: toTags(r.tags),
      gameLimited: bool(r.gameLimited),
      seriesIds: toTags(r.seriesIds),
      seriesNames: toTags(r.seriesNames),
      relatedTypeIds: toTags(r.relatedTypeIds),
      characters: toTags(r.characters),
      wikiUrl: str(r.wikiUrl),
      order: Number.isFinite(Number(r.order)) && r.order !== undefined ? Number(r.order) : 9999 + i,
      sortOrder: optNum(r.order),
      date: str(r.date),
      publicImages: publicPaths(r.publicImages),
    }));
}

export interface PreparedCostume extends CostumeEntry, CostumeSortable {
  haystack: string;
  year: string;
  typeName: string;
  tags: string[];
  /** order(衣装) = 衣装種類の order (空なら null) */
  typeOrder: number | null;
}

export function prepareCostumes(entries: CostumeEntry[], types: CostumeTypeEntry[]): PreparedCostume[] {
  const typeById = new Map(types.map((t) => [t.id, t]));
  return entries.map((e) => {
    const type = typeById.get(e.typeId);
    return {
      ...e,
      year: e.date.slice(0, 4),
      typeName: type?.name ?? '',
      tags: type?.tags ?? [],
      typeOrder: type?.sortOrder ?? null,
      haystack: normalizeText(
        [e.name, e.photoName, e.character, ...e.relatedCharacters, e.role, type?.name ?? '', ...(type?.tags ?? []), ...e.kinds, ...e.media, ...e.units, ...e.seriesNames, e.note].join('\n'),
      ),
    };
  });
}

export interface PreparedCostumeType extends CostumeTypeEntry {
  haystack: string;
  year: string;
}

export function prepareCostumeTypes(entries: CostumeTypeEntry[]): PreparedCostumeType[] {
  return entries.map((e) => ({
    ...e,
    year: e.date.slice(0, 4),
    haystack: normalizeText([e.name, e.summary, e.description, e.note, ...e.tags, ...e.media, ...e.characters, ...e.seriesNames].join('\n')),
  }));
}

export const KIND_ORDER = ['立ち絵', 'SDキャラ', '表情集'];

const staticUrl = (name: string, version: string): string => `${withBase(`/data/${name}.json`)}?v=${encodeURIComponent(version)}`;

export const loadCostumesClient = async (version = '') => {
  const r = await loadClientLazy(siteConfig.costumesApiUrl, normalizeCostumes, staticUrl('costumes', version));
  return { costumes: r.items, error: r.error };
};
export const loadCostumeTypesClient = async (version = '') => {
  const r = await loadClientLazy(siteConfig.costumeTypesApiUrl, normalizeCostumeTypes, staticUrl('costume-types', version));
  return { types: r.items, error: r.error };
};
