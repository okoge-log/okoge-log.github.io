import { patternChips, type PatternChip, type PatternKind } from './call-table-patterns.ts';
import { zodiacOf } from './character-fields.ts';
import type { CallTableCharacter, CharacterEntry } from './types.ts';

/** ポップアップに出す 1 行 (ラベルと値)。値は常にテキストとして描画する (HTML にしない) */
export interface DetailRow {
  label: string;
  value: string;
  /** 備考のように URL をリンクにしたい値 */
  linked?: boolean;
  /** パターンのように、選択肢を色付きのチップで表示する値 (value は文字だけにしたときの表記) */
  chips?: PatternChip[];
}

const chipRow = (label: string, kind: PatternKind, values: string[]): DetailRow => ({
  label,
  value: values.join(' / '),
  chips: patternChips(kind, values),
});

/**
 * 呼称名ポップアップの内容 (あるものだけ。優先度は出さない)。
 * - 一人称の呼称: 一人称パターンだけ (呼称パターン・敬称パターン・備考は出さない)
 * - それ以外: 呼称パターン・敬称パターン・備考 (一人称パターンは出さない)
 */
export function callNameDetailRows(o: {
  callPatterns: string[];
  honorificPatterns: string[];
  firstPerson?: boolean;
  firstPersonPatterns?: string[];
  note?: string;
}): DetailRow[] {
  if (o.firstPerson) {
    const fp = o.firstPersonPatterns ?? [];
    return fp.length > 0 ? [chipRow('一人称パターン', 'firstPerson', fp)] : [];
  }
  const rows: DetailRow[] = [];
  if (o.callPatterns.length > 0) rows.push(chipRow('呼称パターン', 'call', o.callPatterns));
  if (o.honorificPatterns.length > 0) rows.push(chipRow('敬称パターン', 'honorific', o.honorificPatterns));
  const note = o.note?.trim() ?? '';
  if (note) rows.push({ label: '備考', value: note, linked: true });
  return rows;
}

/** 名前の照合キー。空白 (全角含む) の違いを無視する */
export const profileKey = (name: string): string => name.replace(/[\s\u3000]+/g, '');

export function profileIndex(chars: CharacterEntry[]): Map<string, CharacterEntry> {
  const map = new Map<string, CharacterEntry>();
  for (const c of chars) {
    const key = profileKey(c.name);
    if (key && !map.has(key)) map.set(key, c);
  }
  return map;
}

const birthdayOf = (c: CharacterEntry): string => {
  if (!c.birthMonth) return '';
  const day = c.birthDay ? `${c.birthMonth}月${c.birthDay}日` : `${c.birthMonth}月`;
  const sign = zodiacOf(c);
  return sign ? `${day} (${sign})` : day;
};

const joinNonEmpty = (parts: (string | undefined)[], sep: string): string => parts.filter(Boolean).join(sep);

/**
 * キャラクターのプロフィール行。呼称表のマスタ (ブランド・ユニット・年齢) と、キャラクターDB (詳細ページと同じデータ) を合わせ、
 * 実際に値がある項目だけを返す。キャラクターDB に無いキャラでも、マスタ側の項目だけで返せる。
 */
export function characterProfileRows(o: {
  meta?: Pick<CallTableCharacter, 'age' | 'ageLabel'>;
  brandNames: string[];
  unitNames: string[];
  profile?: CharacterEntry;
}): DetailRow[] {
  const p = o.profile;
  const age = p?.age ?? o.meta?.age ?? null;
  const ageText = age !== null ? `${age}歳` : (o.meta?.ageLabel ?? '');
  const units = o.unitNames.length > 0 ? o.unitNames : (p?.units ?? []);
  const candidates: DetailRow[] = [
    { label: 'ブランド', value: o.brandNames.join('、') },
    { label: 'ユニット', value: units.join('、') },
    { label: 'CV', value: p ? joinNonEmpty([p.cv, p.cv2], ' / ') : '' },
    { label: '年齢', value: ageText },
    { label: '誕生日', value: p ? birthdayOf(p) : '' },
    { label: '身長', value: p?.height != null ? `${p.height}cm` : '' },
    { label: '血液型', value: p?.bloodType ? `${p.bloodType}型` : '' },
    { label: '出身地', value: p?.birthplace ?? '' },
    { label: '趣味', value: p?.hobby ?? '' },
    { label: '特技', value: p?.skill ?? '' },
  ];
  return candidates.filter((r) => r.value);
}
