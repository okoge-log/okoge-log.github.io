/**
 * ストーリー検索ページの小さな純粋関数 (並び順・カード表示用の文字列・検索対象・開き方)。
 * 依存は kana.ts のみで、Node のテストからも読み込める。
 */
import { normalizeText } from './kana.ts';

/** 有償/無償の並び (ここに無い値は後ろに五十音順) */
export const PAID_ORDER = ['無償', '有償', 'Extra', 'アソビストアプレミアム会員'];

export function sortPaidTypes(values: readonly string[]): string[] {
  const rank = (v: string): number => {
    const i = PAID_ORDER.indexOf(v);
    return i >= 0 ? i : PAID_ORDER.length;
  };
  return [...values].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'ja'));
}

/** あらすじをカード用に整える。改行は保ち、行末の空白と3行以上続く空行だけ詰める */
export function cardSynopsis(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 関連ページのストーリー名を「（関連：名前、名前...）」に省略する。無ければ空文字 */
export function relatedLabel(names: readonly string[], max = 2): string {
  const list = [...new Set(names.filter(Boolean))];
  if (list.length === 0) return '';
  const shown = list.slice(0, max).join('、');
  return `（関連：${shown}${list.length > max ? '...' : ''}）`;
}

export interface SeriesWords {
  name: string;
  altNames: readonly string[];
}

/** 関連シリーズ名と、そのシリーズの検索用補足ワード (別名・読みなど) */
export function seriesSearchWords(seriesIds: readonly string[], seriesById: ReadonlyMap<string, SeriesWords>): string[] {
  return seriesIds.flatMap((id) => {
    const s = seriesById.get(id);
    return s ? [s.name, ...s.altNames] : [];
  });
}

/** キーワード検索の対象文字列。半角カナは normalizeText (NFKC) で全角になり、かなの種類も揃う */
export const searchText = (parts: readonly string[]): string => normalizeText(parts.join('\n'));

export type YesNo = 'yes' | 'no';
export const YES_NO_OPTIONS: { value: YesNo; label: string }[] = [
  { value: 'yes', label: 'あり' },
  { value: 'no', label: 'なし' },
];
export const matchYesNo = (has: boolean, v: string): boolean => (v === 'yes' ? has : v === 'no' ? !has : true);

/** アーカイブ収録: アーカイブ側の識別IDがあり、収録なしの印が付いていない */
export const hasArchive = (s: { sourceId: string; archiveMissing: boolean }): boolean => !!s.sourceId && !s.archiveMissing;
export const hasStill = (s: { stillCount: number | null }): boolean => (s.stillCount ?? 0) > 0;

/** データカードの開き方 */
export type OpenMode = 'popup' | 'window' | 'same';
export const OPEN_MODES: { value: OpenMode; label: string }[] = [
  { value: 'popup', label: 'ポップアップ' },
  { value: 'window', label: '別ウィンドウ' },
  { value: 'same', label: '同じ画面' },
];

export const isOpenMode = (v: unknown): v is OpenMode => OPEN_MODES.some((m) => m.value === v);

/** PC (広い画面かつマウス等) はポップアップ、スマートフォンは同じ画面を標準にする。保存済みの選択があればそれを優先 */
export function resolveOpenMode(saved: string | null | undefined, isDesktop: boolean): OpenMode {
  if (isOpenMode(saved)) return saved;
  return isDesktop ? 'popup' : 'same';
}
