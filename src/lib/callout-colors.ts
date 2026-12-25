/** Notion のコールアウト色。枠と背景は別々に指定できる。 */
export const CALLOUT_COLOR_OPTIONS = [
  { value: 'gray', label: 'グレー' },
  { value: 'brown', label: 'ブラウン' },
  { value: 'orange', label: 'オレンジ' },
  { value: 'yellow', label: 'イエロー' },
  { value: 'green', label: 'グリーン' },
  { value: 'blue', label: 'ブルー' },
  { value: 'purple', label: 'パープル' },
  { value: 'pink', label: 'ピンク' },
  { value: 'red', label: 'レッド' },
  { value: 'default', label: 'なし' },
] as const;

const PALETTE: Record<string, { bg: string; border: string }> = {
  gray: { bg: '#f1f1ef', border: '#e3e2e0' },
  brown: { bg: '#f4eeee', border: '#e8d9d0' },
  orange: { bg: '#fbecdd', border: '#f5d0b5' },
  yellow: { bg: '#fbf3db', border: '#f0e2b6' },
  green: { bg: '#edf3ec', border: '#d3e4d1' },
  teal: { bg: '#edf3ec', border: '#d3e4d1' },
  blue: { bg: '#e7f3f8', border: '#c9e4ef' },
  purple: { bg: '#f6f3f9', border: '#e4dced' },
  pink: { bg: '#faf1f5', border: '#f3d5e3' },
  red: { bg: '#fdebec', border: '#f6d0ce' },
  default: { bg: 'transparent', border: '#e7e5e4' },
};

export function calloutStyle(background?: string, border?: string): string | undefined {
  const bg = background ? PALETTE[background] : undefined;
  const edge = border ? PALETTE[border] : bg;
  if (!bg && !edge) return undefined;
  const parts: string[] = [];
  if (bg) parts.push(`background-color:${bg.bg}`);
  if (edge) parts.push(`border-color:${edge.border}`);
  return parts.join(';');
}
