/** 詳細ページの開き方。一覧の選択はブラウザに保存し、各データベースで共有する。 */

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
