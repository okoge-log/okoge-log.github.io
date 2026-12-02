import { siteConfig } from '../config/site';
import costumesJson from '../data/costumes.json';
import costumesMeta from '../data/costumes.meta.json';
import typesJson from '../data/costume-types.json';
import { normalizeCostumeTypes, normalizeCostumes } from './costumes';
import { loadFromApi } from './data-source';
import type { CostumeEntry, CostumeTypeEntry } from './types';

/** ビルド時 (Astro サーバー側) 専用。クライアントのバンドルには含めない */
const COSTUMES = normalizeCostumes(costumesJson);
const TYPES = normalizeCostumeTypes(typesJson);
export const costumesVersion = (): string => (costumesMeta as { fetchedAt?: string }).fetchedAt ?? '';
export const loadCostumesAtBuild = (): Promise<CostumeEntry[]> => loadFromApi(siteConfig.costumesApiUrl, normalizeCostumes, COSTUMES, '衣装＆立ち絵');
export const loadCostumeTypesAtBuild = (): Promise<CostumeTypeEntry[]> =>
  loadFromApi(siteConfig.costumeTypesApiUrl, normalizeCostumeTypes, TYPES, '衣装種類');
