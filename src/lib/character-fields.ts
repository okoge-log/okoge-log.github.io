import { formatBirthday } from './characters';
import type { CharacterEntry } from './types';

/**
 * キャラクター詳細のデータカード。
 * プロフィールは次の行に分ける（値がある項目だけ）:
 *   年齢・血液型 / 身長・体重・靴のサイズ / スリーサイズ / 誕生日・星座 / 利き手・出身地
 * 趣味・特技は行を分け、座右の銘は単独。星座は誕生日から計算し、月日が無いときだけ保存値を使う。
 * 呼称・好き＆苦手・その他は非公式が混ざるため、このカードには入れない。
 */

export interface FieldRow {
  label: string;
  value: string;
  /** リンク記法 ([文字](URL)) を含みうる値 (richText で描画する) */
  rich?: boolean;
  /** value が組み立て済みの HTML */
  html?: boolean;
  /** 氏名のように、行の値を見出しとして大きく出す */
  emphasis?: boolean;
  /** 値の先頭に置く色ドット (#rrggbb) */
  mark?: string;
}

const withUnit = (v: number | null, unit: string) => (v === null ? '' : `${v}${unit}`);
const join = (parts: (string | number | null | undefined)[], sep: string) => parts.filter((p) => p !== null && p !== undefined && p !== '').join(sep);

export const cvText = (c: CharacterEntry): string => join([c.cv, c.cv2], ' / ');
export const ageText = (c: CharacterEntry): string => withUnit(c.age, '歳');
export const bloodText = (c: CharacterEntry): string => {
  const v = c.bloodType.trim();
  if (!v) return '';
  return v.endsWith('型') ? v : `${v}型`;
};
export const birthdayText = (c: CharacterEntry): string => formatBirthday(c);

/** 月日がこの日以降ならその星座。1月19日までは山羊座 */
const ZODIAC_STARTS: readonly [month: number, day: number, sign: string][] = [
  [1, 20, '水瓶座'],
  [2, 19, '魚座'],
  [3, 21, '牡羊座'],
  [4, 20, '牡牛座'],
  [5, 21, '双子座'],
  [6, 22, '蟹座'],
  [7, 23, '獅子座'],
  [8, 23, '乙女座'],
  [9, 23, '天秤座'],
  [10, 24, '蠍座'],
  [11, 23, '射手座'],
  [12, 22, '山羊座'],
];

export function zodiacFromDate(month: number, day: number): string {
  let sign = '山羊座';
  const key = month * 100 + day;
  for (const [m, d, next] of ZODIAC_STARTS) {
    if (key >= m * 100 + d) sign = next;
  }
  return sign;
}

/** 誕生日が揃っていれば計算し、月日が欠けているときだけ保存値を返す */
export function zodiacOf(c: Pick<CharacterEntry, 'birthMonth' | 'birthDay' | 'zodiac'>): string {
  if (c.birthMonth && c.birthDay) return zodiacFromDate(c.birthMonth, c.birthDay);
  return c.zodiac;
}

/** 「3月3日生(17歳) 魚座」 */
export const birthdayLine = (c: CharacterEntry): string => {
  const birthday = birthdayText(c);
  return join([birthday ? `${birthday}生` : '', ageText(c) ? `(${ageText(c)})` : '', zodiacOf(c)], ' ');
};
export const bodyText = (c: CharacterEntry): string =>
  join([c.height !== null ? `身長 ${c.height}cm` : '', c.weight !== null ? `体重 ${c.weight}kg` : ''], ' / ');

const rows = (list: FieldRow[]): FieldRow[] => list.filter((r) => r.value);

const line = (cells: FieldRow[]): FieldRow[] => cells.filter((r) => r.value);

/** 詳細ページのプロフィール。空の行は返さない。靴のサイズとスリーサイズは値があるときだけ */
export const profileLines = (c: CharacterEntry): FieldRow[][] =>
  [
    line([
      { label: '年齢', value: ageText(c) },
      { label: '血液型', value: bloodText(c) },
    ]),
    line([
      { label: '身長', value: withUnit(c.height, 'cm') },
      { label: '体重', value: withUnit(c.weight, 'kg') },
      { label: '靴のサイズ', value: withUnit(c.shoeSize, 'cm') },
    ]),
    line([{ label: 'スリーサイズ', value: c.bwh }]),
    line([
      { label: '誕生日', value: birthdayText(c) },
      { label: '星座', value: zodiacOf(c) },
    ]),
    line([
      { label: '利き手', value: c.handedness },
      { label: '出身地', value: c.birthplace },
    ]),
  ].filter((cells) => cells.length > 0);

export const hobbyRows = (c: CharacterEntry): FieldRow[] =>
  rows([
    { label: '趣味', value: c.hobby },
    { label: '特技', value: c.skill },
  ]);

export const preferenceRows = (c: CharacterEntry): FieldRow[] =>
  rows([
    { label: '好きな食べ物', value: c.likesFood },
    { label: '好きなこと・もの', value: c.likes },
    { label: '苦手な食べ物', value: c.dislikesFood },
    { label: '苦手なこと・もの', value: c.dislikes },
  ]);

/** Notion のギャラリーカードには出ないが、サイトで保持している項目 */
export const extraRows = (c: CharacterEntry): FieldRow[] =>
  rows([{ label: 'その他の個人情報', value: c.otherPersonal, rich: true }]);

export const callRows = (c: CharacterEntry): FieldRow[] =>
  rows([
    { label: '一人称', value: c.firstPerson },
    { label: 'Pの呼び方', value: c.producerCallName },
    { label: '呼び方のパターン', value: c.callPattern, rich: true },
    { label: '敬語・口調のパターン', value: c.honorificPattern, rich: true },
  ]);
