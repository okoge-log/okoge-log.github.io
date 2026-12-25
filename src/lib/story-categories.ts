/**
 * ストーリーのカテゴリを「大カテゴリ」と「詳細カテゴリ」に分ける定義 (並び順・親子・色)。
 * 依存を持たないので、ブラウザ・Astro・Node のテストのどこからでも読み込める。
 *
 * - 大カテゴリ: 検索ページで最初に見えるカテゴリ。ストーリーの詳細カテゴリから親をたどって決まる。
 * - 詳細カテゴリ: 「カテゴリ(詳細)」の絞り込みに出す表示名。元データのカテゴリ名 (raw) から表示名へ読み替える。
 * - 色: 大カテゴリごとに決め、詳細カテゴリは親の色の明るさだけを少しずらして近い色にする。
 */

export const MAJOR_CATEGORIES = [
  { name: 'ポータル', color: '#78716c' },
  { name: 'サイスタ', color: '#16a34a' },
  { name: 'モバエム', color: '#2563eb' },
  { name: 'エムステ', color: '#ec4899' },
  { name: '1コマ', color: '#a16a3a' },
  { name: '雑誌', color: '#7c4a21' },
  { name: 'ストーリー', color: '#ca8a04' },
  { name: 'ガシャ＆キャンペーン', color: '#6b7280' },
  { name: 'リアルイベント', color: '#7c3aed' },
  { name: 'MV', color: '#57534e' },
  { name: 'Other', color: '#a855f7' },
] as const;

export type MajorCategory = (typeof MAJOR_CATEGORIES)[number]['name'];

interface DetailDef {
  label: string;
  major: MajorCategory;
  /** 親の色に白 (正) / 黒 (負) をこの割合だけ混ぜる */
  shade: number;
  /** 元データのカテゴリ名 (表示名と違うものだけ) */
  raw?: string[];
}

/** 詳細カテゴリの並び順 */
export const DETAIL_CATEGORIES: readonly DetailDef[] = [
  { label: 'CONNECT WITH STAGE !', major: 'ポータル', shade: 0, raw: ['CONNECT WITH STAGE！'] },
  { label: 'CONNECT WITH MUSIC !', major: 'ポータル', shade: 0.2, raw: ['CONNECT WITH MUSIC！'] },
  { label: 'CONNECT WITH OTHERS !', major: 'ポータル', shade: -0.2, raw: ['CONNECT WITH OTHERS！'] },
  { label: 'アイドルたちの1コマ', major: '1コマ', shade: 0 },
  { label: 'モバエムイベント', major: 'モバエム', shade: 0, raw: ['イベントアルバム'] },
  { label: 'SideMemories', major: 'モバエム', shade: 0.2 },
  { label: '315 DRAMA ON ST@GE', major: 'モバエム', shade: -0.2 },
  { label: '雑誌', major: '雑誌', shade: 0 },
  { label: '日常での１コマ', major: '1コマ', shade: 0.2, raw: ['日常での1コマ'] },
  { label: 'サイスタ・メインストーリー', major: 'サイスタ', shade: 0 },
  { label: 'サイスタ・イベントストーリー', major: 'サイスタ', shade: 0.15 },
  { label: 'サイスタ・アイドルエピソード', major: 'サイスタ', shade: 0.3 },
  { label: 'サイスタ・エピソードゼロ', major: 'サイスタ', shade: -0.15 },
  { label: 'サイスタ・エクストラストーリー', major: 'サイスタ', shade: -0.3 },
  { label: 'エムステ・イベント', major: 'エムステ', shade: 0, raw: ['エムステ・イベントストーリー'] },
  { label: 'ガシャ＆キャンペーン', major: 'ガシャ＆キャンペーン', shade: 0, raw: ['サイスタ・ガシャ＆キャンペーン', 'モバエム・キャンペーン', 'エムステ・キャンペーン'] },
  { label: 'リアルイベント', major: 'リアルイベント', shade: 0 },
  { label: 'MV', major: 'MV', shade: 0 },
  { label: 'Other', major: 'Other', shade: 0 },
  { label: 'その他ストーリー', major: 'ストーリー', shade: 0, raw: ['Other（その他ストーリー）'] },
];

const MAJOR_COLOR = new Map<string, string>(MAJOR_CATEGORIES.map((m) => [m.name, m.color]));
const DETAIL_BY_LABEL = new Map<string, DetailDef>(DETAIL_CATEGORIES.map((d) => [d.label, d]));
const LABEL_BY_RAW = new Map<string, string>(DETAIL_CATEGORIES.flatMap((d) => (d.raw ?? []).map((r) => [r, d.label] as const)));

export const majorNames: string[] = MAJOR_CATEGORIES.map((m) => m.name);
export const detailLabels: string[] = DETAIL_CATEGORIES.map((d) => d.label);

/** シリーズ側の半角「1」を、ストーリーと同じ全角「１」に揃える */
export const canonicalCategoryName = (name: string): string => (name === '日常での1コマ' ? '日常での１コマ' : name);

/** 元データのカテゴリ名 → 詳細カテゴリの表示名 (未知の名前はそのまま) */
export const detailLabelOf = (raw: string): string => LABEL_BY_RAW.get(raw) ?? raw;

/** 詳細カテゴリ → 親の大カテゴリ (未知の名前は Other) */
export const majorOfDetail = (label: string): MajorCategory => DETAIL_BY_LABEL.get(label)?.major ?? 'Other';

const uniq = (list: string[]): string[] => [...new Set(list)];

/** ストーリーの詳細カテゴリ (表示名) */
export const detailsOf = (categories: readonly string[]): string[] => uniq(categories.map(detailLabelOf).filter(Boolean));

/** ストーリーの大カテゴリ。カテゴリが無ければ空 */
export const majorsOf = (categories: readonly string[]): string[] => uniq(detailsOf(categories).map(majorOfDetail));

export const majorColor = (name: string): string => MAJOR_COLOR.get(name) ?? '';

/** #rrggbb に white (amount>0) / black (amount<0) を |amount| の割合で混ぜる */
export function shadeHex(hex: string, amount: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m || amount === 0) return hex;
  const target = amount > 0 ? 255 : 0;
  const t = Math.min(1, Math.abs(amount));
  const n = Number.parseInt(m[1], 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (target - v) * t));
  return `#${ch.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** 詳細カテゴリ (表示名でも元データの名前でも可) の色。未知は Other の色 */
export function detailColor(name: string): string {
  const d = DETAIL_BY_LABEL.get(detailLabelOf(name));
  if (!d) return majorColor('Other');
  return shadeHex(majorColor(d.major), d.shade);
}
