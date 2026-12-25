import { siteConfig } from '../config/site';
import { loadClientLazy } from './data-source';
import { PALETTE } from './palette';
import { characterFaceHtml, unitMarkHtml } from './search-chip';
import { normalizeText } from './kana';
import { isPublished, str, toArray, toTags } from './normalize';
import type { LightEntry, LightItemEntry, LightVariantType } from './types';
import { withBase } from './url';

const rec = (r: unknown) => r as Record<string, unknown>;
const num = (v: unknown): number => {
  const n = Number(str(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const optNum = (v: unknown): number | null => {
  const s = str(v).replace(/,/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const bool = (v: unknown): boolean => v === true || ['true', 'yes', '1'].includes(str(v).toLowerCase());
const triBool = (v: unknown): boolean | undefined => {
  if (v === true) return true;
  if (v === false) return false;
  const s = str(v).toLowerCase();
  if (!s) return undefined;
  if (['true', 'yes', '1', '○', '要', 'あり'].includes(s)) return true;
  if (['false', 'no', '0', '×', '不要', 'なし'].includes(s)) return false;
  return undefined;
};

function sanitizeShopUrl(v: unknown): string {
  const s = str(v);
  if (!s) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}

function toBatteries(r: Record<string, unknown>): LightEntry['batteries'] {
  if (Array.isArray(r.batteries)) {
    return r.batteries
      .map((b) => ({ type: str(rec(b)?.type), count: num(rec(b)?.count) }))
      .filter((b) => b.type || b.count);
  }
  // スプレッドシート (GAS) 由来のフラットな列にも対応
  const type = str(r.batteryType ?? r['電池上書き'] ?? r['電池型番上書き']);
  return type ? [{ type, count: num(r.batteryCount ?? r['電池必要数上書き'] ?? r['必要数上書き']) }] : [];
}

export function normalizeLights(raw: unknown): LightEntry[] {
  return toArray(raw)
    .map(rec)
    .filter((r) => r && str(r.id) && str(r.name) && isPublished(r))
    .map((r) => ({
      id: str(r.id),
      name: str(r.name),
      shortName: str(r.shortName),
      kinds: toTags(r.kinds ?? r.kind),
      colorType: str(r.colorType),
      type: str(r.type),
      batteries: toBatteries(r),
      needsDriver: bool(r.needsDriver),
      hiddenInTable: bool(r.hiddenInTable),
      event: str(r.event),
      date: str(r.date),
      seriesIds: toTags(r.seriesIds),
      image: str(r.image),
      imageName: str(r.imageName),
    }));
}

const VALID_VARIANTS = new Set<LightVariantType>(['ユニット', 'アイドル', '属性', 'その他']);

function toVariantType(
  raw: unknown,
  ctx: { units: string[]; characters: string[]; attribute: string },
): LightVariantType {
  const s = str(raw);
  if (VALID_VARIANTS.has(s as LightVariantType)) return s as LightVariantType;
  if (s === '個人' || s === 'キャラ' || s === 'キャラクター') return 'アイドル';
  if (ctx.characters.length > 0) return 'アイドル';
  if (ctx.units.length > 0) return 'ユニット';
  if (ctx.attribute) return '属性';
  return 'その他';
}

/** GAS (英字キー / 日本語ヘッダー両対応)・同梱JSON から個別ライト配列を正規化 */
export function normalizeLightItems(raw: unknown): LightItemEntry[] {
  return toArray(raw)
    .map(rec)
    .map((r) => {
      if (!r || !isPublished(r)) return null;
      const id = str(r.id ?? r['ライトID'] ?? r['ライトid']);
      const seriesId = str(r.seriesId ?? r['親ID'] ?? r['親id'] ?? r['親シリーズID']);
      if (!id || !seriesId) return null;

      const units = toTags(r.units ?? r.unit ?? r['対象ユニット'] ?? r['ユニット']);
      const characters = toTags(r.characters ?? r.character ?? r['対象キャラクター'] ?? r['対象アイドル'] ?? r['キャラクター'] ?? r['アイドル']);
      const attribute = str(r.attribute ?? r['対象属性'] ?? r['属性']);
      const variantType = toVariantType(r.variantType ?? r['振り分け種別'] ?? r['振り分け'], {
        units,
        characters,
        attribute,
      });
      const colors = toTags(r.colors ?? r['カラー一覧']).filter((c) => /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c));
      const name = str(r.name ?? r['正式名'] ?? r['商品名']);
      const label = str(r.label ?? r['個別名'] ?? r['表示名']) || characters[0] || units[0] || attribute || name;
      const batteriesOverride = toBatteries(r);
      const needsDriverOverride = triBool(r.needsDriver ?? r['ドライバー上書き'] ?? r['要ドライバー上書き']);
      const order = optNum(r.order ?? r['並び順']) ?? 9999;

      const entry: LightItemEntry = {
        id,
        seriesId,
        name,
        label,
        variantType,
        units,
        characters,
        attribute,
        color: str(r.color ?? r['カラー'] ?? r['発光色']),
        ...(colors.length > 0 ? { colors } : {}),
        ...(batteriesOverride.length > 0 ? { batteries: batteriesOverride } : {}),
        ...(needsDriverOverride !== undefined ? { needsDriver: needsDriverOverride } : {}),
        order,
        shopUrl: sanitizeShopUrl(r.shopUrl ?? r['商品URL'] ?? r['商品url'] ?? r.url),
        note: str(r.note ?? r['備考']),
      };
      return entry;
    })
    .filter((x): x is LightItemEntry => x !== null);
}

/** 親DBと個別DBを合成した解決済み個別ライト (選択UI・電池集計・出力の共通単位) */
export interface ResolvedLightItem {
  id: string;
  seriesId: string;
  series: LightEntry;
  /** 表示用の個別ラベル (例: "W" / "天道 輝" / "フィジカル") */
  label: string;
  /** 正式名または親略称+個別ラベル */
  displayName: string;
  variantType: LightVariantType;
  units: string[];
  characters: string[];
  attribute: string;
  color: string;
  /** 紐づいた発光色。1色のときは color と同じ1件 */
  colors: string[];
  batteries: { type: string; count: number }[];
  hasBatteryOverride: boolean;
  needsDriver: boolean;
  hasDriverOverride: boolean;
  order: number;
  shopUrl: string;
  note: string;
  /** 個別DB未登録のため親ライト1件から自動生成した仮項目かどうか */
  isFallback: boolean;
}

export const seriesShortTitle = (s: Pick<LightEntry, 'name' | 'shortName'>): string =>
  (s.shortName || s.name).replace(/\s*\n+\s*/g, ' ').trim();

export const resolveItemBatteries = (
  item: Pick<LightItemEntry, 'batteries'>,
  series: Pick<LightEntry, 'batteries'>,
): { type: string; count: number }[] => (item.batteries && item.batteries.length > 0 ? item.batteries : series.batteries);

export const resolveItemNeedsDriver = (
  item: Pick<LightItemEntry, 'needsDriver'>,
  series: Pick<LightEntry, 'needsDriver'>,
): boolean => (item.needsDriver !== undefined ? item.needsDriver : series.needsDriver);

export function itemDisplayName(item: Pick<LightItemEntry, 'name' | 'label'>, series: Pick<LightEntry, 'name' | 'shortName'>): string {
  if (item.name) return item.name;
  const base = seriesShortTitle(series);
  return item.label && item.label !== base ? `${base} (${item.label})` : base;
}

export function itemTargetLabel(item: Pick<LightItemEntry, 'characters' | 'units' | 'attribute' | 'label'>): string {
  if (item.characters.length > 0) return item.characters.join('・');
  if (item.units.length > 0) return item.units.join('・');
  if (item.attribute) return item.attribute;
  return item.label || '-';
}

function inferFallbackVariant(series: LightEntry): LightVariantType {
  if (series.type === 'ユニット') return 'ユニット';
  if (series.type === '個人') return 'アイドル';
  return 'その他';
}

/**
 * 親シリーズ一覧と登録済み個別ライト配列を突き合わせ、全シリーズを網羅した解決済み一覧を返す。
 * 個別ライトが未登録の親シリーズは「親1件 = 仮の1項目 (isFallback: true)」に自動フォールバックする。
 */
export function resolveLightItems(seriesList: LightEntry[], items: LightItemEntry[]): ResolvedLightItem[] {
  const bySeries = new Map<string, LightItemEntry[]>();
  for (const it of items) {
    const list = bySeries.get(it.seriesId) ?? [];
    list.push(it);
    bySeries.set(it.seriesId, list);
  }

  const resolved: ResolvedLightItem[] = [];
  for (const series of seriesList) {
    const children = bySeries.get(series.id);
    if (children && children.length > 0) {
      const sorted = [...children].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id, 'ja'));
      for (const it of sorted) {
        const batteries = resolveItemBatteries(it, series);
        const needsDriver = resolveItemNeedsDriver(it, series);
        resolved.push({
          id: it.id,
          seriesId: series.id,
          series,
          label: it.label || seriesShortTitle(series),
          displayName: itemDisplayName(it, series),
          variantType: it.variantType,
          units: it.units,
          characters: it.characters,
          attribute: it.attribute,
          color: itemColorHexes(it)[0] ?? '',
          colors: itemColorHexes(it),
          batteries,
          hasBatteryOverride: Boolean(it.batteries && it.batteries.length > 0),
          needsDriver,
          hasDriverOverride: it.needsDriver !== undefined,
          order: it.order,
          shopUrl: it.shopUrl,
          note: it.note,
          isFallback: false,
        });
      }
    } else {
      const short = seriesShortTitle(series);
      resolved.push({
        id: `${series.id}:series`,
        seriesId: series.id,
        series,
        label: short,
        displayName: series.name,
        variantType: inferFallbackVariant(series),
        units: [],
        characters: [],
        attribute: '',
        color: '',
        colors: [],
        batteries: series.batteries,
        hasBatteryOverride: false,
        needsDriver: series.needsDriver,
        hasDriverOverride: false,
        order: 1,
        shopUrl: '',
        note: '',
        isFallback: true,
      });
    }
  }
  return resolved;
}

/** CSS の背景色として安全に使えるカラー値 (#rgb / #rrggbb) のみ許可 */
export const safeHexColor = (c: string): string => (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c.trim()) ? c.trim() : '');

/** 個別ライトに紐づいた色。複数は colors、1色は color */
export function itemColorHexes(item: { color?: string; colors?: string[] }): string[] {
  const many = (item.colors ?? []).map((c) => safeHexColor(c)).filter(Boolean);
  if (many.length > 0) return many;
  const one = safeHexColor(item.color ?? '');
  return one ? [one] : [];
}

const escAttr = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

function paletteNameForHex(hex: string): string {
  const key = hex.toLowerCase();
  const rank = (kind: string) => (kind === 'その他' ? 0 : kind === '天地四心伝' ? 1 : kind === 'ブランド' ? 2 : kind === '属性' ? 3 : kind === 'ユニット' ? 4 : 5);
  const hits = PALETTE.filter((entry) => entry.hex.toLowerCase() === key).sort((a, b) => rank(a.kind) - rank(b.kind) || a.order - b.order);
  return hits[0]?.name || '';
}

/** まとめたバリエーションの名前。省略ラベルではなく、入っている順の全件 */
export function variationNames(item: {
  units: string[];
  characters: string[];
  attribute?: string;
  label: string;
  colors?: string[];
  color?: string;
}): string[] {
  if (item.units.length > 1) return item.units;
  if (item.characters.length > 1) return item.characters;
  const hexes = itemColorHexes(item);
  const names = variationColorNames({ ...item, attribute: item.attribute || '' }, hexes).filter(Boolean);
  if (names.length > 1) return names;
  return [item.label || names[0] || ''].filter(Boolean);
}

function variationColorNames(
  item: { units: string[]; characters: string[]; attribute: string; label: string },
  hexes: string[],
): string[] {
  if (item.units.length > 1) return hexes.map((hex, index) => item.units[index] || paletteNameForHex(hex) || item.label);
  if (item.characters.length > 1) return hexes.map((hex, index) => item.characters[index] || paletteNameForHex(hex) || item.label);
  if (hexes.length === 1) return [item.characters[0] || item.units[0] || item.attribute || item.label];
  return hexes.map((hex) => paletteNameForHex(hex) || item.label);
}

/** 個別ライトの先頭マーク。複数色は色丸を全部並べ、ホバーで名前を出す。1色のアイドルは顔、ユニットは色丸 */
export function variationIconHtml(item: {
  variantType: string;
  characters: string[];
  units: string[];
  attribute?: string;
  label: string;
  colors?: string[];
  color?: string;
}): string {
  const hexes = item.colors?.length ? item.colors : itemColorHexes(item);
  const names = variationColorNames({ ...item, attribute: item.attribute || '' }, hexes);
  if (hexes.length > 1) return colorDotsHtml(hexes, undefined, names);
  if (item.variantType === 'アイドル') {
    const name = item.characters[0] || item.label;
    if (name) return `<span title="${escAttr(name)}">${characterFaceHtml(name)}</span>`;
  }
  if (item.variantType === 'ユニット') {
    const name = item.units[0] || item.label;
    if (name) return `<span title="${escAttr(name)}">${unitMarkHtml(name)}</span>`;
  }
  return colorDotsHtml(hexes, undefined, names);
}

export function colorDotsHtml(hexes: string[], dotClass = 'inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-stone-300', titles: string[] = []): string {
  const list = hexes
    .map((hex, index) => ({ hex: safeHexColor(hex), title: titles[index] || '' }))
    .filter((row) => row.hex);
  if (list.length === 0) return '';
  return `<span class="inline-flex max-w-full shrink-0 flex-wrap items-center gap-0.5">${list
    .map((row) => {
      const label = escAttr(row.title || '色');
      const tip = row.title
        ? `<span class="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-stone-800 px-1.5 py-0.5 text-[10px] font-medium text-white shadow-sm group-hover/swatch:block">${escAttr(row.title)}</span>`
        : '';
      return `<span class="group/swatch relative inline-flex">${tip}<span class="${dotClass}" style="background-color:${row.hex}" role="img" aria-label="${label}"></span></span>`;
    })
    .join('')}</span>`;
}

export const KIND_ORDER = ['コンサートライト', 'リングライト', 'バングルライト', 'マルチカラーライト'];
export const BATTERY_ORDER = ['LR44', 'CR2032', 'CR2016', 'CR1632', 'CR1616', 'CR1220'];
export const VARIANT_ORDER: LightVariantType[] = ['ユニット', 'アイドル', '属性', 'その他'];
export const ATTRIBUTE_ORDER = ['フィジカル', 'インテリ', 'メンタル'];

export interface SelectedLightRow {
  item: ResolvedLightItem;
  qty: number;
}

export interface BatteryBreakdownRow {
  item: ResolvedLightItem;
  qty: number;
  perUnit: number;
  subtotal: number;
}

export interface BatteryTotal {
  type: string;
  total: number;
  breakdown: BatteryBreakdownRow[];
}

export interface BatterySummary {
  /** 選択されたライトの種類数 */
  itemKinds: number;
  /** 選択されたライトの合計本数 */
  totalLights: number;
  /** 選択一覧 (シリーズ順・アイテム順) */
  selected: SelectedLightRow[];
  /** 電池型番ごとの純粋な合計必要個数と内訳 */
  batteries: BatteryTotal[];
  /** 電池情報が未登録の選択ライト */
  unknownBatteryItems: SelectedLightRow[];
  /** ドライバーが必要な選択ライト一覧 */
  driverItems: SelectedLightRow[];
}

/** 選択中ライト (id -> 本数) から純粋な必要電池数とドライバー要否を集計する */
export function aggregateBatteries(
  selection: ReadonlyMap<string, number>,
  items: readonly ResolvedLightItem[],
): BatterySummary {
  const selected: SelectedLightRow[] = [];
  const byType = new Map<string, BatteryTotal>();
  const unknownBatteryItems: SelectedLightRow[] = [];
  const driverItems: SelectedLightRow[] = [];
  let totalLights = 0;

  for (const item of items) {
    const qty = Math.max(0, Math.min(99, Math.floor(selection.get(item.id) ?? 0)));
    if (qty <= 0) continue;
    const row: SelectedLightRow = { item, qty };
    selected.push(row);
    totalLights += qty;
    if (item.needsDriver) driverItems.push(row);

    const validBats = item.batteries.filter((b) => b.type && b.count > 0);
    if (validBats.length === 0) {
      unknownBatteryItems.push(row);
      continue;
    }
    for (const b of validBats) {
      const subtotal = b.count * qty;
      let bucket = byType.get(b.type);
      if (!bucket) {
        bucket = { type: b.type, total: 0, breakdown: [] };
        byType.set(b.type, bucket);
      }
      bucket.total += subtotal;
      bucket.breakdown.push({ item, qty, perUnit: b.count, subtotal });
    }
  }

  const rank = (t: string) => {
    const i = BATTERY_ORDER.indexOf(t);
    return i < 0 ? 999 : i;
  };
  const batteries = [...byType.values()].sort((a, b) => rank(a.type) - rank(b.type) || a.type.localeCompare(b.type, 'ja'));

  return {
    itemKinds: selected.length,
    totalLights,
    selected,
    batteries,
    unknownBatteryItems,
    driverItems,
  };
}

/** 「LR44 × 3個」の形に組み立てる (元DBの数式「必要電池」を素の列から再現) */
export const batteryLabel = (b: { type: string; count: number }): string => `${b.type}${b.count ? ` × ${b.count}個` : ''}`;
export const batteryText = (l: Pick<LightEntry, 'batteries'>): string => l.batteries.map(batteryLabel).join(' + ');
export const batteryTypes = (l: Pick<LightEntry, 'batteries'>): string[] => [...new Set(l.batteries.map((b) => b.type).filter(Boolean))];

/** 初出日を「2025年7月12日」の形に */
export function dateLabel(d: string): string {
  const m = d.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[1]}年${Number(m[2])}月${Number(m[3])}日` : d;
}

export interface PreparedLight extends LightEntry {
  haystack: string;
  /** 登録済みの個別ライト数 (0 = 未登録・親単位フォールバック) */
  itemCount: number;
  /** 紐づく個別ライトの対象一覧 (キャラ/ユニット/属性フィルタ用) */
  itemUnits: string[];
  itemCharacters: string[];
  itemAttributes: string[];
}

export function prepareLights(entries: LightEntry[], items: LightItemEntry[] = []): PreparedLight[] {
  const bySeries = new Map<string, LightItemEntry[]>();
  for (const it of items) {
    const list = bySeries.get(it.seriesId) ?? [];
    list.push(it);
    bySeries.set(it.seriesId, list);
  }

  return entries.map((e) => {
    const children = bySeries.get(e.id) ?? [];
    const itemUnits = [...new Set(children.flatMap((c) => c.units))];
    const itemCharacters = [...new Set(children.flatMap((c) => c.characters))];
    const itemAttributes = [...new Set(children.map((c) => c.attribute).filter(Boolean))];
    const extraTerms = children.flatMap((c) => [c.label, c.name, ...c.units, ...c.characters, c.attribute, c.note]);

    return {
      ...e,
      itemCount: children.length,
      itemUnits,
      itemCharacters,
      itemAttributes,
      haystack: normalizeText(
        [
          e.name,
          e.shortName,
          e.event,
          e.colorType,
          e.type,
          ...e.kinds,
          ...batteryTypes(e),
          batteryText(e),
          e.needsDriver ? 'ドライバー' : '',
          ...extraTerms,
        ].join('\n'),
      ),
    };
  });
}

const staticUrl = (version: string): string => `${withBase('/data/lights.json')}?v=${encodeURIComponent(version)}`;
const staticItemsUrl = (version: string): string => `${withBase('/data/light-items.json')}?v=${encodeURIComponent(version)}`;

export const loadLightsClient = async (version = '') => {
  const r = await loadClientLazy(siteConfig.lightsApiUrl, normalizeLights, staticUrl(version));
  return { lights: r.items, error: r.error };
};

export const loadLightItemsClient = async (version = '') => {
  const r = await loadClientLazy(siteConfig.lightItemsApiUrl, normalizeLightItems, staticItemsUrl(version));
  return { items: r.items, error: r.error };
};
