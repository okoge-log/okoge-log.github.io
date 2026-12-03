/**
 * ブランドカラー (#0fbe94 基調) のデザイントークン解決。
 * siteConfig.theme.brandColor (または PUBLIC_BRAND_COLOR) から
 * WCAG AA コントラストを満たす 50〜900 の濃淡スケールを導出する。
 */

export const DEFAULT_BRAND_COLOR = '#0fbe94';

export type AccentScale = Record<50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900, string>;

/**
 * 既定ブランドカラー (#0fbe94) 用の調整済みスケール。
 * - 500: ブランド原色 (#0fbe94)。ヘッダーアクセント線・見出しバー・装飾・暗色文字(#042f26)との組み合わせに使用
 * - 600: #097f64 (白文字とのコントラスト比 4.96:1 / WCAG AA 合格)。ボタン・選択中チップ・ページネーションに使用
 * - 700: #086651 (白文字とのコントラスト比 6.93:1)。ホバー背景・本文リンクに使用
 * - 800: #075041 (白/50/100背景とのコントラスト比 8.25:1〜9.41:1)。バッジ文字・アクティブナビ・強調見出しに使用
 * - 900: #063f34 (10.4:1〜11.9:1)。バナー文字・ホバーリンクに使用
 */
export const DEFAULT_ACCENT_SCALE: AccentScale = {
  50: '#edfcf8',
  100: '#d3f8ed',
  200: '#aaf0dc',
  300: '#72e3c5',
  400: '#34cfa8',
  500: '#0fbe94',
  600: '#097f64',
  700: '#086651',
  800: '#075041',
  900: '#063f34',
};

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb | null {
  const clean = hex.trim().toLowerCase();
  const m6 = clean.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/);
  if (m6) return [parseInt(m6[1], 16), parseInt(m6[2], 16), parseInt(m6[3], 16)];
  const m3 = clean.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/);
  if (m3) return [parseInt(m3[1] + m3[1], 16), parseInt(m3[2] + m3[2], 16), parseInt(m3[3] + m3[3], 16)];
  return null;
}

const toHex = ([r, g, b]: Rgb): string =>
  `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

const mix = (a: Rgb, b: Rgb, ratio: number): Rgb => [
  a[0] + (b[0] - a[0]) * ratio,
  a[1] + (b[1] - a[1]) * ratio,
  a[2] + (b[2] - a[2]) * ratio,
];

function luminance([r, g, b]: Rgb): number {
  const [lr, lg, lb] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

const contrastVsWhite = (rgb: Rgb): number => 1.05 / (luminance(rgb) + 0.05);

function darkenToContrast(base: Rgb, targetRatio: number): string {
  const black: Rgb = [0, 0, 0];
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (contrastVsWhite(mix(base, black, mid)) >= targetRatio) hi = mid;
    else lo = mid;
  }
  return toHex(mix(base, black, hi));
}

export function buildAccentScale(brandColor: string): AccentScale {
  const normalized = brandColor.trim().toLowerCase();
  if (normalized === DEFAULT_BRAND_COLOR) return DEFAULT_ACCENT_SCALE;
  const rgb = parseHex(normalized);
  if (!rgb) return DEFAULT_ACCENT_SCALE;

  const white: Rgb = [255, 255, 255];
  return {
    50: toHex(mix(rgb, white, 0.93)),
    100: toHex(mix(rgb, white, 0.84)),
    200: toHex(mix(rgb, white, 0.66)),
    300: toHex(mix(rgb, white, 0.44)),
    400: toHex(mix(rgb, white, 0.2)),
    500: toHex(rgb),
    600: darkenToContrast(rgb, 4.7),
    700: darkenToContrast(rgb, 6.5),
    800: darkenToContrast(rgb, 8.8),
    900: darkenToContrast(rgb, 11.2),
  };
}

export interface ResolvedTheme {
  brandColor: string;
  palette: AccentScale;
  /** 既定以外のブランドカラー指定時のみ :root の CSS 変数を上書きする inline style */
  inlineStyle?: string;
}

export function resolveTheme(brandColor: string): ResolvedTheme {
  const normalized = parseHex(brandColor) ? brandColor.trim().toLowerCase() : DEFAULT_BRAND_COLOR;
  const palette = buildAccentScale(normalized);
  if (normalized === DEFAULT_BRAND_COLOR) {
    return { brandColor: DEFAULT_BRAND_COLOR, palette };
  }
  const vars = [
    `--color-brand:${palette[500]}`,
    `--brand-color:${palette[500]}`,
    ...(Object.entries(palette).map(([k, v]) => `--color-accent-${k}:${v}`)),
  ].join(';');
  return { brandColor: palette[500], palette, inlineStyle: vars };
}
