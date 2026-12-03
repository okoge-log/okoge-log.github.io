import { siteConfig } from '../config/site';
import { loadClientLazy } from './data-source';
import { normalizeText } from './kana';
import { str, toArray, toTags } from './normalize';
import type { CardEntry } from './types';
import { withBase } from './url';

const rec = (r: unknown) => r as Record<string, unknown>;
const int = (v: unknown): number => {
  const n = Number(str(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** レアリティの並び (低 → 高) */
export const RARITY_ORDER = ['N', 'N+', 'R', 'R+', 'SR', 'SR+', 'SSR', 'SSR+', 'EX', 'CP'] as const;
export const rarityRank = (r: string): number => {
  const i = RARITY_ORDER.indexOf(r as (typeof RARITY_ORDER)[number]);
  return i < 0 ? -1 : i;
};

/** カード画像は常に個人用。GAS/API・同梱JSONに画像パスが含まれていても読み込まない (publicImages は持たない) */
export function normalizeCards(raw: unknown): CardEntry[] {
  return toArray(raw)
    .map(rec)
    .filter((r) => r && str(r.id) && str(r.name))
    .map((r, i) => ({
      id: str(r.id),
      name: str(r.name),
      rarity: str(r.rarity),
      media: str(r.media),
      seriesIds: toTags(r.seriesIds),
      seriesNames: toTags(r.seriesNames),
      characters: toTags(r.characters),
      mainCharacters: toTags(r.mainCharacters),
      units: toTags(r.units),
      relatedCharacters: toTags(r.relatedCharacters),
      costumeTypeIds: toTags(r.costumeTypeIds),
      costumeIds: toTags(r.costumeIds),
      relatedIds: toTags(r.relatedIds),
      costumeName: str(r.costumeName),
      role: str(r.role),
      playScene: r.playScene === true || str(r.playScene) === 'true',
      tourType: str(r.tourType),
      tourNo1: str(r.tourNo1),
      tourNo2: str(r.tourNo2),
      text: str(r.text),
      note: str(r.note),
      wikiUrl: str(r.wikiUrl),
      date: str(r.date),
      order: Number.isFinite(Number(r.order)) && str(r.order) !== '' ? Number(r.order) : 100000 + i,
      imageCount: int(r.imageCount),
    }));
}

export interface PreparedCard extends CardEntry {
  haystack: string;
}

export function prepareCards(entries: CardEntry[]): PreparedCard[] {
  return entries.map((e) => ({
    ...e,
    haystack: normalizeText([e.name, e.text, e.rarity, e.media, e.role, e.costumeName, ...e.seriesNames, ...e.characters, ...e.relatedCharacters, ...e.units].join('\n')),
  }));
}

const staticUrl = (version: string): string => `${withBase('/data/cards.json')}?v=${encodeURIComponent(version)}`;

export const loadCardsClient = async (version = '') => {
  const r = await loadClientLazy(siteConfig.cardsApiUrl, normalizeCards, staticUrl(version));
  return { cards: r.items, error: r.error };
};
