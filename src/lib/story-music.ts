/** ストーリー・シリーズが持つ楽曲 id / アルバム id を、相手側の詳細から引く */

export interface MusicOwner {
  id: string;
  name: string;
  date?: string;
  songIds?: string[];
  albumIds?: string[];
}

export function groupByMusicId<T extends MusicOwner>(rows: readonly T[], field: 'songIds' | 'albumIds'): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    for (const id of row[field] ?? []) {
      const list = map.get(id);
      if (list) list.push(row);
      else map.set(id, [row]);
    }
  }
  return map;
}
