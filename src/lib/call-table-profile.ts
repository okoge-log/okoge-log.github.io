import { patternChips, sortPatterns, visibleHonorifics, type PatternChip, type PatternKind } from './call-table-patterns.ts';
import { preferenceText } from './preferences.ts';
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

/** 呼称名の下に出す関係。一人称は「キャラ名 （一人称）」、それ以外は「呼ぶ側 → 呼ばれる側」 */
export const callRelationLabel = (o: { firstPerson?: boolean; from: string; to: string }): string => {
  const from = o.from.trim();
  if (o.firstPerson) return from ? `${from} （一人称）` : '';
  const to = o.to.trim();
  return from && to ? `${from} → ${to}` : '';
};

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
  const calls = sortPatterns('call', o.callPatterns);
  if (calls.length > 0) rows.push(chipRow('呼称パターン', 'call', calls));
  const honorifics = sortPatterns('honorific', visibleHonorifics(o.honorificPatterns));
  if (honorifics.length > 0) rows.push(chipRow('敬称パターン', 'honorific', honorifics));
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
  return c.zodiac ? `${day} (${c.zodiac})` : day;
};

const joinNonEmpty = (parts: (string | undefined)[], sep: string): string => parts.filter(Boolean).join(sep);

/**
 * キャラクターのプロフィール行。呼称表のマスタ (ブランド・ユニット・年齢) と、キャラクターDB (詳細ページと同じデータ) を合わせ、
 * 実際に値がある項目だけを返す。キャラクターDB に無いキャラでも、マスタ側の項目だけで返せる。
 */
const cellText = (value: unknown): string => (value === null || value === undefined ? '' : String(value).trim());

const withUnit = (value: unknown, unit: string): string => {
  const text = cellText(value);
  if (!text) return '';
  return /[^\d.]/.test(text) ? text : `${text}${unit}`;
};

const bloodLabel = (value: unknown): string => {
  const text = cellText(value);
  if (!text) return '';
  return text.endsWith('型') ? text : `${text}型`;
};

const sheetBirthday = (meta?: Pick<CallTableCharacter, 'birthMonth' | 'birthDay' | 'zodiacLabel'>, profile?: CharacterEntry): string => {
  const month = cellText(meta?.birthMonth);
  const day = cellText(meta?.birthDay);
  const date = month && day ? `${month}月${day}日` : month ? `${month}月` : day ? `${day}日` : '';
  if (!date) return profile ? birthdayOf(profile) : '';
  const sign = cellText(meta?.zodiacLabel) || profile?.zodiac || '';
  return sign ? `${date} (${sign})` : date;
};

const sheetSizes = (meta?: Pick<CallTableCharacter, 'bust' | 'hip' | 'waist' | 'bustLabel' | 'waistLabel' | 'hipLabel'>): string => {
  const parts = [
    cellText(meta?.bustLabel) || (cellText(meta?.bust) ? `B${cellText(meta?.bust)}` : ''),
    cellText(meta?.hipLabel) || (cellText(meta?.hip) ? `H${cellText(meta?.hip)}` : ''),
    cellText(meta?.waistLabel) || (cellText(meta?.waist) ? `W${cellText(meta?.waist)}` : ''),
  ].filter(Boolean);
  return parts.join(' / ');
};

export function characterProfileRows(o: {
  meta?: CallTableCharacter;
  brandNames: string[];
  unitNames: string[];
  relatedNames?: string[];
  profile?: CharacterEntry;
}): DetailRow[] {
  const p = o.profile;
  const meta = o.meta;
  const age = p?.age ?? meta?.age ?? null;
  const ageText = age !== null ? `${age}歳` : (meta?.ageLabel ?? '');
  const units = o.unitNames.length > 0 ? o.unitNames : (p?.units ?? []);
  const weight = cellText(meta?.weightLabel) || withUnit(meta?.weight, 'kg') || (p?.weight != null ? `${p.weight}kg` : '');
  const candidates: DetailRow[] = [
    { label: 'ブランド', value: o.brandNames.join('、') },
    { label: 'ユニット', value: units.join('、') },
    { label: 'ローマ字表記', value: cellText(meta?.romaji) || p?.romaji || '' },
    { label: 'CV', value: cellText(meta?.cv) || (p ? joinNonEmpty([p.cv, p.cv2], ' / ') : '') },
    { label: '関連キャラクター', value: (o.relatedNames ?? []).join('、') },
    { label: '年齢', value: ageText },
    { label: '属性', value: cellText(meta?.attribute) || p?.attribute || '' },
    { label: '誕生日', value: sheetBirthday(meta, p) },
    { label: '身長', value: withUnit(meta?.height, 'cm') || (p?.height != null ? `${p.height}cm` : '') },
    { label: '体重', value: weight },
    { label: 'スリーサイズ', value: sheetSizes(meta) || p?.bwh || '' },
    { label: '血液型', value: bloodLabel(meta?.bloodType) || bloodLabel(p?.bloodType) },
    { label: '利き手', value: cellText(meta?.handedness) || p?.handedness || '' },
    { label: '出身地', value: cellText(meta?.birthplace) || p?.birthplace || '' },
    { label: '趣味', value: cellText(meta?.hobby) || p?.hobby || '' },
    { label: '特技', value: cellText(meta?.skill) || p?.skill || '' },
    { label: '好きなもの', value: preferenceText(meta?.name || p?.name || '', ['好きな食べ物', '好きなもの・こと']) || cellText(meta?.likes) || p?.likes || '' },
    { label: '苦手なもの', value: preferenceText(meta?.name || p?.name || '', ['苦手な食べ物', '苦手なもの・こと']) || p?.dislikes || '' },
    { label: '所属', value: cellText(meta?.affiliation) },
    { label: '所属（その他）', value: cellText(meta?.otherAffiliation) || p?.otherAffiliation || '' },
    { label: '学年', value: meta?.grade != null ? String(meta.grade) : '' },
    { label: '備考', value: meta?.note?.trim() ?? '', linked: true },
    { label: '公式紹介ページ', value: cellText(meta?.officialUrl), linked: true },
  ];
  return candidates.filter((r) => r.value);
}
