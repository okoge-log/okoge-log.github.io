import preferencesJson from '../data/preferences.json' with { type: 'json' };

export const PREFERENCE_CATEGORIES = ['好きな食べ物', '好きなもの・こと', '苦手な食べ物', '苦手なもの・こと'] as const;

export interface PreferenceEntry {
  id: string;
  characterId: string;
  character: string;
  category: string;
  name: string;
  note: string;
  status?: string;
  order: number;
  published?: boolean;
}

const rows = preferencesJson as PreferenceEntry[];

const categoryRank = (category: string): number => {
  const index = PREFERENCE_CATEGORIES.indexOf(category as (typeof PREFERENCE_CATEGORIES)[number]);
  return index >= 0 ? index : PREFERENCE_CATEGORIES.length;
};

export const comparePreferences = (a: PreferenceEntry, b: PreferenceEntry): number => {
  const cat = categoryRank(a.category) - categoryRank(b.category);
  if (cat) return cat;
  const order = (a.order ?? 0) - (b.order ?? 0);
  if (order) return order;
  return a.id.localeCompare(b.id);
};

export function preferencesFor(character: string): PreferenceEntry[] {
  return rows
    .filter((row) => row.character === character && row.published !== false && row.status !== '保留')
    .sort(comparePreferences);
}

export function preferenceText(character: string, categories: readonly string[]): string {
  return preferencesFor(character)
    .filter((row) => categories.includes(row.category))
    .map((row) => row.name)
    .join('、');
}
