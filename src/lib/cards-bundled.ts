import { siteConfig } from '../config/site';
import cardsJson from '../data/cards.json';
import cardsMeta from '../data/cards.meta.json';
import { loadFromApi } from './data-source';
import { normalizeCards } from './cards';
import type { CardEntry } from './types';

/** ビルド時 (Astro サーバー側) 専用。クライアントのバンドルには含めない */
const CARDS = normalizeCards(cardsJson);
export const cardsVersion = (): string => (cardsMeta as { fetchedAt?: string }).fetchedAt ?? '';
export const loadCardsAtBuild = (): Promise<CardEntry[]> => loadFromApi(siteConfig.cardsApiUrl, normalizeCards, CARDS, 'カード');
