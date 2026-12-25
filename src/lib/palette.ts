import colorsJson from '../data/colors.json' with { type: 'json' };
import { categoryClass } from './notion-colors.ts';

/** カラー対応表。ユニット・ブランド・個人カラー・属性などの色の正本 */
export interface ColorEntry {
  id: string;
  name: string;
  /** ユニット / 個人 / 属性 / ブランド / 天地四心伝 / その他 */
  kind: string;
  hex: string;
  order: number;
}

const HEX = /^#([0-9a-fA-F]{6})$/;

export const PALETTE: ColorEntry[] = (colorsJson as ColorEntry[]).filter(
  (c) => c && c.name && c.kind && HEX.test(c.hex ?? ''),
);

const byName = new Map(PALETTE.map((c) => [c.name, c]));

/** 呼称表側のブランド名が対応表の短い名前と違うときの引き先 */
const BRAND_ALIAS: Record<string, string> = {
  シンデレラガールズ: 'シンデレラ',
  ミリオンライブ: 'ミリオン',
  'ミリオンライブ！': 'ミリオン',
  'アイドルマスター SideM': 'SideM',
  アイドルマスターSideM: 'SideM',
};

export function paletteEntry(name: string): ColorEntry | undefined {
  const key = name.trim();
  if (!key) return undefined;
  return byName.get(key) ?? byName.get(BRAND_ALIAS[key] ?? '');
}

export function paletteHex(name: string): string {
  return paletteEntry(name)?.hex ?? '';
}

/** 個人カラー（種別「個人」）だけを返す。キャラクター名がキー */
export function personalColor(name: string): string {
  const hit = paletteEntry(name);
  return hit?.kind === '個人' ? hit.hex : '';
}

/** ユニットカラー（種別「ユニット」）だけを返す */
export function unitPaletteColor(name: string): string {
  const hit = paletteEntry(name);
  return hit?.kind === 'ユニット' ? hit.hex : '';
}

const channel = (v: number): number => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** #rrggbb の相対輝度。解釈できないときは null */
function hexLuminance(hex: string): number | null {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = channel((n >> 16) & 255);
  const g = channel((n >> 8) & 255);
  const b = channel(n & 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrastRatio = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** 背景色の上に載せる文字色。白と墨のコントラストが大きい方 */
export function foregroundOn(hex: string): string {
  const L = hexLuminance(hex);
  if (L === null) return '#1c1917';
  const ink = hexLuminance('#1c1917') ?? 0.012;
  return contrastRatio(L, 1) >= contrastRatio(L, ink) ? '#ffffff' : '#1c1917';
}

/**
 * 色ドット用。対応表の名前を優先し、無ければ #rrggbb、それも無ければ Notion の色名クラスに戻す。
 */
export function swatch(name: string, notionFallback = ''): { className: string; style: string } {
  const fromPalette = paletteHex(name);
  const fallbackHex = HEX.test(notionFallback.trim()) ? notionFallback.trim().toLowerCase() : '';
  const hex = fromPalette || fallbackHex;
  if (hex) return { className: 'border-black/15', style: `background-color:${hex}` };
  return { className: categoryClass(notionFallback), style: '' };
}

/** クライアント描画用の色ドット。名前はカラー対応表を優先する */
export function colorDotHtml(name: string, notionFallback = '', sizeClass = 'inline-block h-3 w-3 shrink-0 rounded-full border'): string {
  const dot = swatch(name, notionFallback);
  const style = dot.style ? ` style="${dot.style}"` : '';
  return `<span aria-hidden="true" class="${sizeClass} ${dot.className}"${style}></span>`;
}
