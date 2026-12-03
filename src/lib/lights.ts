import { siteConfig } from '../config/site';
import { loadClientLazy } from './data-source';
import { normalizeText } from './kana';
import { str, toArray, toTags } from './normalize';
import type { LightEntry } from './types';
import { withBase } from './url';

const rec = (r: unknown) => r as Record<string, unknown>;
const num = (v: unknown): number => {
  const n = Number(str(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const bool = (v: unknown): boolean => v === true || ['true', 'yes', '1'].includes(str(v).toLowerCase());

function toBatteries(r: Record<string, unknown>): LightEntry['batteries'] {
  if (Array.isArray(r.batteries)) {
    return r.batteries
      .map((b) => ({ type: str(rec(b)?.type), count: num(rec(b)?.count) }))
      .filter((b) => b.type || b.count);
  }
  // スプレッドシート (GAS) 由来のフラットな列にも対応
  const type = str(r.batteryType);
  return type ? [{ type, count: num(r.batteryCount) }] : [];
}

export function normalizeLights(raw: unknown): LightEntry[] {
  return toArray(raw)
    .map(rec)
    .filter((r) => r && str(r.id) && str(r.name))
    .map((r) => ({
      id: str(r.id),
      name: str(r.name),
      shortName: str(r.shortName),
      kinds: toTags(r.kinds ?? r.kind),
      colorType: str(r.colorType),
      type: str(r.type),
      batteries: toBatteries(r),
      needsDriver: bool(r.needsDriver),
      hiddenInTable: bool(r.hiddenInTable),
      event: str(r.event),
      date: str(r.date),
      image: str(r.image),
      imageName: str(r.imageName),
    }));
}

/** 「LR44 × 3個」の形に組み立てる (元DBの数式「必要電池」を素の列から再現) */
export const batteryLabel = (b: { type: string; count: number }): string => `${b.type}${b.count ? ` × ${b.count}個` : ''}`;
export const batteryText = (l: Pick<LightEntry, 'batteries'>): string => l.batteries.map(batteryLabel).join(' + ');
export const batteryTypes = (l: Pick<LightEntry, 'batteries'>): string[] => [...new Set(l.batteries.map((b) => b.type).filter(Boolean))];

/** 初出日を「2025年7月12日」の形に */
export function dateLabel(d: string): string {
  const m = d.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[1]}年${Number(m[2])}月${Number(m[3])}日` : d;
}

export interface PreparedLight extends LightEntry {
  haystack: string;
}

export function prepareLights(entries: LightEntry[]): PreparedLight[] {
  return entries.map((e) => ({
    ...e,
    haystack: normalizeText([e.name, e.shortName, e.event, e.colorType, e.type, ...e.kinds, ...batteryTypes(e), batteryText(e), e.needsDriver ? 'ドライバー' : ''].join('\n')),
  }));
}

const staticUrl = (version: string): string => `${withBase('/data/lights.json')}?v=${encodeURIComponent(version)}`;

export const loadLightsClient = async (version = '') => {
  const r = await loadClientLazy(siteConfig.lightsApiUrl, normalizeLights, staticUrl(version));
  return { lights: r.items, error: r.error };
};
