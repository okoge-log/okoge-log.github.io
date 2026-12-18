import cardsJson from '../../data/cards.json';
import { isPublished } from '../../lib/normalize';

/** 一覧用: 詳細ページでしか使わない長い項目 (Wiki URL・備考・識別番号・関連ID) を除いて配信し、転送量を抑える */
const LIST_OMIT = new Set(['wikiUrl', 'note', 'tourNo1', 'tourNo2', 'relatedIds', 'relatedCharacters', 'costumeName']);
const list = (cardsJson as Record<string, unknown>[]).filter(isPublished).map((c) => Object.fromEntries(Object.entries(c).filter(([k]) => !LIST_OMIT.has(k))));

export const GET = () => new Response(JSON.stringify(list), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
