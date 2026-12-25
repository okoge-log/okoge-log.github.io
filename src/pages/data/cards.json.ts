import cardsJson from '../../data/cards.json';

/** 一覧用: 詳細ページでしか使わない長い項目を除く。Wiki とツアマス識別番号2は一覧の表示・並びで使う */
const LIST_OMIT = new Set(['note', 'tourNo1', 'relatedIds', 'relatedCharacters', 'costumeName']);
const list = (cardsJson as Record<string, unknown>[]).map((c) => Object.fromEntries(Object.entries(c).filter(([k]) => !LIST_OMIT.has(k))));

export const GET = () => new Response(JSON.stringify(list), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
