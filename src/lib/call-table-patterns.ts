/**
 * 呼称データの Notion 複数選択プロパティ (呼称パターン・敬称パターン・一人称パターン) の選択肢と、タグの色。
 * 値は選択肢の名前そのもの。色は Notion の選択肢色 (notion-colors.ts の名前) で持ち、ここに無い値 (新しく増えた選択肢など) は gray にする。
 */

export type PatternKind = 'call' | 'honorific' | 'firstPerson';

/** 呼称パターンがこの値のとき、その呼称は一人称 (自分自身の呼び方) として扱う */
export const FIRST_PERSON_CALL_PATTERN = '一人称';

export const PATTERN_COLORS: Record<PatternKind, Record<string, string>> = {
  call: {
    名前: 'brown',
    名字: 'pink',
    肩書: 'yellow',
    代名詞: 'brown',
    フルネーム呼び: 'orange',
    ゲヘナ: 'gray',
    特殊: 'green',
    一人称: 'gray',
  },
  honorific: {
    敬称なし: 'gray',
    くん: 'blue',
    さん: 'green',
    ちゃん: 'pink',
    っち: 'orange',
    先生: 'purple',
    先輩: 'yellow',
    様: 'red',
    ミスター: 'brown',
    'アニさん・アネさん': 'orange',
    その他: 'gray',
  },
  firstPerson: {
    オレ: 'blue',
    ボク: 'green',
    ワタシ: 'pink',
    アタシ: 'red',
    ワタクシ: 'purple',
    ワシ: 'brown',
    ワガハイ: 'purple',
    '名前・名字': 'yellow',
    自分: 'orange',
    我: 'red',
    肩書: 'yellow',
    その他: 'gray',
  },
};

export const patternColor = (kind: PatternKind, value: string): string =>
  Object.prototype.hasOwnProperty.call(PATTERN_COLORS[kind], value) ? PATTERN_COLORS[kind][value] : 'gray';

/** データ上の表記と、選択肢の正式名が違うもの */
const PATTERN_ALIASES: Record<PatternKind, Record<string, string>> = {
  call: { フルネーム: 'フルネーム呼び' },
  honorific: {},
  firstPerson: {},
};

/** 編集画面の候補。定義済みの選択肢に、データにある値を足して並べる */
export const patternChoiceList = (kind: PatternKind, used: string[] = []): string[] =>
  sortPatterns(kind, [...new Set([...Object.keys(PATTERN_COLORS[kind]), ...used.map((value) => value.trim()).filter(Boolean)])]);

/** 選択肢の並び。定義済みは Notion の並び、それ以外は後ろに五十音順 */
export const sortPatterns = (kind: PatternKind, values: string[]): string[] => {
  const rank = new Map(Object.keys(PATTERN_COLORS[kind]).map((name, i) => [name, i]));
  const indexOf = (value: string): number => rank.get(PATTERN_ALIASES[kind][value] ?? value) ?? 1000;
  return [...values].sort((a, b) => indexOf(a) - indexOf(b) || a.localeCompare(b, 'ja'));
};

export interface PatternChip {
  text: string;
  /** Notion の選択肢色の名前 */
  color: string;
}

export const patternChips = (kind: PatternKind, values: string[]): PatternChip[] =>
  values.map((text) => ({ text, color: patternColor(kind, text) }));

/** Notion の複数選択は "a,b" の形で渡ってくるため、カンマ区切りを個別の値に分けて扱う (重複は除く) */
export const splitPatterns = (v: string | undefined): string[] => [
  ...new Set((v ?? '').split(/[,、，]/).map((t) => t.trim()).filter(Boolean)),
];

/**
 * 敬称の表示用。セルには分類用の「〜さん」と具体的な「さん」が両方入っていることがあり、
 * 同じ敬称の繰り返しに見える。具体的な方があれば「〜」付きの方は出さない。
 */
export const visibleHonorifics = (values: string[]): string[] => {
  const set = new Set(values);
  return values.filter((value) => !value.startsWith('〜') || !set.has(value.slice(1)));
};

/** 一人称の呼称か: 自分自身への呼称、または呼称パターンに「一人称」を含むもの */
export const isFirstPersonName = (o: { isSelf?: boolean; callPatterns: string[] }): boolean =>
  Boolean(o.isSelf) || o.callPatterns.includes(FIRST_PERSON_CALL_PATTERN);

/** ポップアップへ渡す表示用の情報 (data 属性に JSON で持たせる) */
export interface CallNameInfo {
  firstPerson: boolean;
  call: string[];
  honorific: string[];
  firstPersonPatterns: string[];
}

export const encodeCallNameInfo = (info: CallNameInfo): string => JSON.stringify(info);

const stringList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : []);

export function decodeCallNameInfo(json: string | undefined): CallNameInfo {
  try {
    const o = JSON.parse(json ?? '') as Record<string, unknown>;
    return {
      firstPerson: o.firstPerson === true,
      call: stringList(o.call),
      honorific: stringList(o.honorific),
      firstPersonPatterns: stringList(o.firstPersonPatterns),
    };
  } catch {
    return { firstPerson: false, call: [], honorific: [], firstPersonPatterns: [] };
  }
}
