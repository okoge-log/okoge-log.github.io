import { siteConfig } from '../config/site';
import lightItemsJson from '../data/light-items.json';
import lightItemsMeta from '../data/light-items.meta.json';
import lightsJson from '../data/lights.json';
import lightsMeta from '../data/lights.meta.json';
import { loadFromApi } from './data-source';
import { normalizeLightItems, normalizeLights } from './lights';
import type { LightEntry, LightItemEntry } from './types';

/** ビルド時 (Astro サーバー側) 専用。クライアントのバンドルには含めない */
const LIGHTS = normalizeLights(lightsJson);
const LIGHT_ITEMS = normalizeLightItems(lightItemsJson);

export const lightsVersion = (): string => (lightsMeta as { fetchedAt?: string }).fetchedAt ?? '';
export const lightItemsVersion = (): string => (lightItemsMeta as { fetchedAt?: string }).fetchedAt ?? '';

export const loadLightsAtBuild = (): Promise<LightEntry[]> =>
  loadFromApi(siteConfig.lightsApiUrl, normalizeLights, LIGHTS, '公式コンサートライト');

export const loadLightItemsAtBuild = (): Promise<LightItemEntry[]> =>
  loadFromApi(siteConfig.lightItemsApiUrl, normalizeLightItems, LIGHT_ITEMS, '個別ライト');
