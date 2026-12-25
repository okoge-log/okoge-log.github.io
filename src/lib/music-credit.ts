import type { CharacterCvSpan, CharacterEntry, SongEntry, UnitEntry } from './types';

export interface SingerOptions {
  /** (CV.名前) を付ける */
  cv: boolean;
  /** ユニット全員のとき、メンバー名まで出す */
  members: boolean;
}

const STAFF_UNIT = '315プロダクション';

function cvOn(history: CharacterCvSpan[] | undefined, current: string, date: string): string {
  if (!history?.length) return current;
  if (!date) return history.find((span) => span.undated)?.cv || current;
  for (const span of history) if (span.until && date <= span.until) return span.cv;
  const froms = history.filter((span) => span.from && date >= span.from).sort((a, b) => (b.from ?? '').localeCompare(a.from ?? ''));
  return froms[0]?.cv || current;
}

/** 公式の並びの歌手表記。315 ALLSTARS の展開名は expanded */
export function singerCredit(
  song: Pick<SongEntry, 'characters' | 'date' | 'allStars' | 'artistAlias'>,
  characters: CharacterEntry[],
  units: UnitEntry[],
  opts: SingerOptions,
): { text: string; expanded?: string } {
  const byName = new Map(characters.map((c) => [c.name, c]));
  const person = (name: string): string => {
    const c = byName.get(name);
    const cv = c ? cvOn(c.cvHistory, c.cv, song.date) : '';
    return opts.cv && cv ? `${name} (CV.${cv})` : name;
  };
  const roster = (): string => {
    const cast = new Set(song.characters);
    const parts: string[] = [];
    const seen = new Set<string>();
    for (const unit of units) {
      if (unit.name === STAFF_UNIT) continue;
      const members = unit.members.filter((name) => cast.has(name));
      if (!members.length) continue;
      for (const name of members) seen.add(name);
      parts.push(members.map(person).join(', '));
    }
    const extras = song.characters.filter((name) => !seen.has(name));
    if (extras.length) parts.push(extras.map(person).join(', '));
    return parts.join(' & ');
  };

  if (song.allStars) return { text: '315 ALLSTARS', expanded: roster() };
  if (!song.characters.length) return { text: song.artistAlias || '' };

  const cast = new Set(song.characters);
  const full = units.filter(
    (unit) => unit.name !== STAFF_UNIT && unit.members.length > 0 && unit.members.every((name) => cast.has(name)),
  );
  const covered = new Set(full.flatMap((unit) => unit.members));
  const pure = full.length > 0 && song.characters.every((name) => covered.has(name));
  if (pure) {
    const title = full.map((unit) => unit.name).join(' & ');
    if (!opts.members) return { text: title };
    const inner = full.map((unit) => unit.members.map(person).join(', ')).join(' & ');
    return { text: `${title} [${inner}]` };
  }
  return { text: song.characters.map(person).join(', ') };
}
