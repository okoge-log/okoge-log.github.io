import { siteConfig } from '../config/site';
import lightsJson from '../data/lights.json';
import lightsMeta from '../data/lights.meta.json';
import { loadFromApi } from './data-source';
import { normalizeLights } from './lights';
import type { LightEntry } from './types';

/** ビルド時 (Astro サーバー側) 専用。クライアントのバンドルには含めない */
const LIGHTS = normalizeLights(lightsJson);
export const lightsVersion = (): string => (lightsMeta as { fetchedAt?: string }).fetchedAt ?? '';
export const loadLightsAtBuild = (): Promise<LightEntry[]> => loadFromApi(siteConfig.lightsApiUrl, normalizeLights, LIGHTS, 'ライト');
