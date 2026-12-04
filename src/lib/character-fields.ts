import { formatBirthday } from './characters';
import type { CharacterEntry } from './types';

/**
 * キャラクターの表示項目と並び順。
 * 基準は Notion「キャラクターDB」の公開ビュー「プロフィール一覧」(ギャラリー) のカードに表示される
 * 「基本プロフィール（表示用）」数式の並び:
 *   よみがな → 自己紹介台詞 → コピー → CV(+CV2) → No → 属性 → 誕生日(年齢)・星座 → 身長/体重 → 靴のサイズ → BWH
 *   → 利き手・血液型 → 出身地 → 315プロ以外の所属先 → 趣味・特技・座右の銘 → 一人称・Pの呼び方
 *   → 好きな食べ物・好きなこと・もの → 苦手な食べ物・苦手なこと・もの → ユニットリーダー
 * ユニットはこの数式には出てこないが、属性より先に「ユニット」ラベル付きで表示する。
 */

export interface FieldRow {
  label: string;
  value: string;
  /** リンク記法 ([文字](URL)) を含みうる値 (richText で描画する) */
  rich?: boolean;
}

const withUnit = (v: number | null, unit: string) => (v === null ? '' : `${v}${unit}`);
const join = (parts: (string | number | null | undefined)[], sep: string) => parts.filter((p) => p !== null && p !== undefined && p !== '').join(sep);

export const cvText = (c: CharacterEntry): string => join([c.cv, c.cv2], ' / ');
export const ageText = (c: CharacterEntry): string => withUnit(c.age, '歳');
export const bloodText = (c: CharacterEntry): string => (c.bloodType ? `${c.bloodType}型` : '');
export const birthdayText = (c: CharacterEntry): string => formatBirthday(c);
/** 「3月3日生(17歳) 魚座」 */
export const birthdayLine = (c: CharacterEntry): string => {
  const birthday = birthdayText(c);
  return join([birthday ? `${birthday}生` : '', ageText(c) ? `(${ageText(c)})` : '', c.zodiac], ' ');
};
export const bodyText = (c: CharacterEntry): string =>
  join([c.height !== null ? `身長 ${c.height}cm` : '', c.weight !== null ? `体重 ${c.weight}kg` : ''], ' / ');

const rows = (list: FieldRow[]): FieldRow[] => list.filter((r) => r.value);

/** 詳細ページ「プロフィール」: CV 以降、出身地・315プロ以外の所属先まで */
export const profileRows = (c: CharacterEntry): FieldRow[] =>
  rows([
    { label: 'CV', value: cvText(c), rich: true },
    { label: 'No', value: c.hasIdolNo && c.no !== null ? String(c.no) : '' },
    { label: '誕生日', value: birthdayText(c) },
    { label: '年齢', value: ageText(c) },
    { label: '星座', value: c.zodiac },
    { label: '身長', value: withUnit(c.height, 'cm') },
    { label: '体重', value: withUnit(c.weight, 'kg') },
    { label: '靴のサイズ', value: withUnit(c.shoeSize, 'cm') },
    { label: 'スリーサイズ', value: c.bwh },
    { label: '利き手', value: c.handedness },
    { label: '血液型', value: bloodText(c) },
    { label: '出身地', value: c.birthplace },
    { label: '315プロ以外の所属先', value: c.otherAffiliation, rich: true },
  ]);

export const hobbyRows = (c: CharacterEntry): FieldRow[] =>
  rows([
    { label: '趣味', value: c.hobby },
    { label: '特技', value: c.skill },
    { label: '座右の銘', value: c.motto },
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
  rows([
    { label: '学歴・職業', value: c.education, rich: true },
    { label: '資格', value: c.licenses },
    { label: '話せる言語', value: c.languages },
    { label: 'その他の個人情報', value: c.otherPersonal, rich: true },
  ]);

export const callRows = (c: CharacterEntry): FieldRow[] =>
  rows([
    { label: '一人称', value: c.firstPerson },
    { label: 'Pの呼び方', value: c.producerCallName },
    { label: '呼び方のパターン', value: c.callPattern, rich: true },
    { label: '敬語・口調のパターン', value: c.honorificPattern, rich: true },
  ]);
