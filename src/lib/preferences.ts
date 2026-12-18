import preferencesJson from '../data/preferences.json';
import type { PreferenceEntry } from './types';

export const PREFERENCE_CATEGORIES = ['好きな食べ物', '好きなもの・こと', '苦手な食べ物', '苦手なもの・こと'] as const;

const rows = preferencesJson as PreferenceEntry[];

/** 1カテゴリの表示文。項目の下に備考を置く */
export function preferenceText(character: string, category: string): string {
  return preferencesFor(character)
    .filter((row) => row.category === category)
    .map((row) => (row.note ? `${row.name}\n${row.note}` : row.name))
    .join('\n\n');
}

/** 詳細ページに出す行。保留と非公開は除き、カテゴリ順・並び順で返す */
export function preferencesFor(character: string): PreferenceEntry[] {
  const rank = (category: string) => {
    const i = PREFERENCE_CATEGORIES.indexOf(category as (typeof PREFERENCE_CATEGORIES)[number]);
    return i === -1 ? PREFERENCE_CATEGORIES.length : i;
  };
  return rows
    .filter((row) => row.character === character && row.published !== false && row.status !== '保留')
    .sort((a, b) => rank(a.category) - rank(b.category) || (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'ja'));
}
