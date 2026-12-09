/** 画像ブロックの幅。空欄・不正値は未指定（語録本文の既定幅）。戻り値は CSS の max-width 相当。 */
export function figureMaxWidth(width?: string | number | null): string | undefined {
  const n = Number(String(width ?? '').replace(/px$/i, '').trim());
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const px = Math.min(1600, Math.max(80, Math.round(n)));
  return `min(100%, ${px}px)`;
}
