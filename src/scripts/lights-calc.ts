import { resolveImageUrl } from '../lib/image';
import { normalizeText } from '../lib/kana';
import {
  ATTRIBUTE_ORDER,
  BATTERY_ORDER,
  type BatterySummary,
  type ResolvedLightItem,
  aggregateBatteries,
  batteryLabel,
  batteryText,
  dateLabel,
  variationIconHtml,
  resolveLightItems,
  seriesShortTitle,
} from '../lib/lights';
import type { LightEntry, LightItemEntry } from '../lib/types';
import { withBase } from '../lib/url';
import { CHARACTER_CHIP_CLASS, UNIT_CHIP_CLASS, characterSearchLabel, unitSearchLabel } from '../lib/search-chip';
import type { SortRule } from '../lib/notion-sort';
import { $, chip, collator, detailOpenAttr, esc, toggleSet } from './list-ui';
import { createNotionSortPopup } from './notion-sort-popup';

interface IndexedItem extends ResolvedLightItem {
  haystack: string;
}

export interface LightsCalcController {
  getSummary: () => BatterySummary;
  subscribe: (fn: (summary: BatterySummary) => void) => () => void;
  setActive: (active: boolean) => void;
}

/** 元 Notion のライト種別（表示順）。集計一覧はこの順で見出しを分ける */
const CALC_KIND_ORDER = ['コンサートライト', 'リングライト', 'マルチカラーライト', 'バングルライト'] as const;
/** 元 Notion のタイプを昇順にしたときの並び。同じ初出の中のタイブレーク */
const CALC_TYPE_ORDER = ['ユニット', '個人', '属性', 'ブランド', 'その他'];

const SORT_KEYS = [{ id: 'date', label: '初出', type: 'date' as const }];
const DEFAULT_SORT: SortRule[] = [{ key: 'date', dir: 'desc' }];
const GROUP_KEY = 'okoge-log:lights-calc-group';
type GroupMode = 'kind' | 'event' | 'battery';

const ordered = (names: Iterable<string>, preferred: readonly string[]): string[] => {
  const set = new Set([...names].filter(Boolean));
  return [...preferred.filter((n) => set.has(n)), ...[...set].filter((n) => !preferred.includes(n)).sort(collator.compare)];
};

function clampQty(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(99, Math.floor(n)));
}

export function initLightsCalc(opts: {
  seriesList: LightEntry[];
  rawItems: LightItemEntry[];
  initialParams: URLSearchParams;
}): LightsCalcController {
  const { seriesList, rawItems, initialParams } = opts;
  const resolved = resolveLightItems(seriesList, rawItems);
  const items: IndexedItem[] = resolved.map((it) => ({
    ...it,
    haystack: normalizeText(
      [
        it.label,
        it.displayName,
        it.series.name,
        it.series.shortName,
        it.series.event,
        it.variantType,
        ...it.units,
        ...it.characters,
        it.attribute,
        it.note,
        ...it.series.kinds,
        ...it.batteries.map((b) => b.type),
        it.needsDriver ? 'ドライバー' : '',
      ].join('\n'),
    ),
  }));

  const itemById = new Map(items.map((it) => [it.id, it]));
  const seriesById = new Map(seriesList.map((s) => [s.id, s]));

  // ユニット・アイドル一覧は登場順 (unit/idol の order 順) を維持
  const unitOrderMap = new Map<string, number>();
  const charOrderMap = new Map<string, number>();
  const charUnitsMap = new Map<string, Set<string>>();
  for (const it of items) {
    for (const u of it.units) {
      if (!unitOrderMap.has(u)) unitOrderMap.set(u, it.variantType === 'ユニット' ? it.order : 999);
    }
    for (const c of it.characters) {
      if (!charOrderMap.has(c)) charOrderMap.set(c, it.order);
      const set = charUnitsMap.get(c) ?? new Set<string>();
      for (const u of it.units) set.add(u);
      charUnitsMap.set(c, set);
    }
  }
  const allUnits = [...unitOrderMap.keys()].sort((a, b) => (unitOrderMap.get(a) ?? 999) - (unitOrderMap.get(b) ?? 999) || collator.compare(a, b));
  const allChars = [...charOrderMap.keys()].sort((a, b) => (charOrderMap.get(a) ?? 999) - (charOrderMap.get(b) ?? 999) || collator.compare(a, b));
  const allAttrs = ordered(items.map((i) => i.attribute), ATTRIBUTE_ORDER);
  const allKinds = ordered(seriesList.flatMap((s) => s.kinds), CALC_KIND_ORDER);
  const allBatteries = ordered(items.flatMap((i) => i.batteries.map((b) => b.type)), BATTERY_ORDER);

  // ステートレスな選択状態 (localStorage は使用しない)
  const selection = new Map<string, number>();
  const selectedUnits = new Set<string>();
  const selectedBatteries = new Set<string>();
  const selectedChars = new Set<string>();
  const selectedAttrs = new Set<string>();
  const openSeries = new Set<string>();
  let focusSeriesId = '';
  let isActive = false;
  let drawerOpen = false;

  // 初期クエリパラメータの引き継ぎ (?series= / ?unit= / ?character= / ?attribute= / ?battery= / ?kind=)
  const initSeries = initialParams.get('series') ?? '';
  if (initSeries && seriesById.has(initSeries)) {
    focusSeriesId = initSeries;
    openSeries.add(initSeries);
  }
  const initUnit = initialParams.get('unit') ?? '';
  if (initUnit && unitOrderMap.has(initUnit)) selectedUnits.add(initUnit);
  const initChar = initialParams.get('character') ?? '';
  if (initChar && charOrderMap.has(initChar)) selectedChars.add(initChar);
  const initAttr = initialParams.get('attribute') ?? '';
  if (initAttr && allAttrs.includes(initAttr)) selectedAttrs.add(initAttr);

  const searchEl = $<HTMLInputElement>('lc-search');
  let sortRules: SortRule[] = DEFAULT_SORT.map((r) => ({ ...r }));
  let groupMode: GroupMode = 'event';
  try {
    const saved = localStorage.getItem(GROUP_KEY);
    if (saved === 'kind' || saved === 'event' || saved === 'battery') groupMode = saved;
  } catch {
    /* 保存が読めなくてもイベントで始める */
  }
  const unitsEl = $('lc-units');
  const charsBlockEl = $('lc-chars-block');
  const charsEl = $('lc-characters');
  const attrsEl = $('lc-attrs');
  const batteriesEl = $('lc-batteries');
  const seriesBannerEl = $('lc-series-banner');
  const clearSelBtns = document.querySelectorAll<HTMLButtonElement>('[data-clear-selection]');
  const resetFilterBtn = $<HTMLButtonElement>('lc-reset');
  const listEl = $('lc-series-list');
  const emptyEl = $('lc-empty');
  const summaryDesktopEl = $('lc-summary-desktop');
  const mobileBarEl = $('lc-mobile-bar');
  const mobileBarSummaryEl = $('lc-mobile-bar-summary');
  const mobileDrawerToggleBtn = $<HTMLButtonElement>('lc-mobile-drawer-open');
  const mobileDrawerEl = $('lc-mobile-drawer');
  const mobileDrawerPanelEl = $('lc-mobile-drawer-panel');
  const mobileDrawerBodyEl = $('lc-mobile-drawer-body');
  const mobileDrawerCloseBtn = $<HTMLButtonElement>('lc-mobile-drawer-close');
  const mobileDrawerBackdropEl = $('lc-mobile-drawer-backdrop');

  let kindFilter = initialParams.get('kind') ?? '';
  if (kindFilter && !allKinds.includes(kindFilter)) kindFilter = '';
  const initBat = initialParams.get('battery') ?? '';
  if (initBat && allBatteries.includes(initBat)) selectedBatteries.add(initBat);

  const listeners = new Set<(summary: BatterySummary) => void>();
  let currentSummary: BatterySummary = aggregateBatteries(selection, items);

  function notifySummary(): void {
    currentSummary = aggregateBatteries(selection, items);
    for (const fn of listeners) fn(currentSummary);
  }

  function setQty(id: string, nextQty: number): void {
    const q = clampQty(nextQty);
    if (q <= 0) selection.delete(id);
    else selection.set(id, q);
  }

  function filteredItems(): IndexedItem[] {
    const terms = normalizeText(searchEl.value).split(/\s+/).filter(Boolean);

    return items.filter((it) => {
      if (focusSeriesId && it.seriesId !== focusSeriesId) return false;
      if (selectedUnits.size > 0 && !it.units.some((u) => selectedUnits.has(u))) return false;
      if (selectedChars.size > 0 && !it.characters.some((c) => selectedChars.has(c))) return false;
      if (selectedAttrs.size > 0 && (!it.attribute || !selectedAttrs.has(it.attribute))) return false;
      if (selectedBatteries.size > 0 && !it.batteries.some((b) => selectedBatteries.has(b.type))) return false;
      if (kindFilter && !it.series.kinds.includes(kindFilter)) return false;
      if (terms.length > 0 && !terms.every((t) => it.haystack.includes(t))) return false;
      return true;
    });
  }

  function renderFacets(): void {
    unitsEl.innerHTML = allUnits.length > 0
      ? allUnits.map((u) => chip(`data-unit="${esc(u)}"`, unitSearchLabel(u), selectedUnits.has(u), UNIT_CHIP_CLASS)).join('')
      : '<span class="text-xs text-stone-400">個別ライトDBにユニット登録がありません</span>';

    const visibleChars = selectedUnits.size > 0
      ? allChars.filter((c) => selectedChars.has(c) || [...(charUnitsMap.get(c) ?? [])].some((u) => selectedUnits.has(u)))
      : allChars;
    charsBlockEl.classList.toggle('hidden', allChars.length === 0);
    charsEl.innerHTML = visibleChars.map((c) => chip(`data-char="${esc(c)}"`, characterSearchLabel(c), selectedChars.has(c), CHARACTER_CHIP_CLASS)).join('');

    attrsEl.innerHTML = allAttrs.length > 0
      ? allAttrs.map((a) => chip(`data-attr="${esc(a)}"`, esc(a), selectedAttrs.has(a))).join('')
      : '<span class="text-xs text-stone-400">なし</span>';
    batteriesEl.innerHTML = allBatteries.length > 0
      ? allBatteries.map((b) => chip(`data-battery="${esc(b)}"`, esc(b), selectedBatteries.has(b))).join('')
      : '<span class="text-xs text-stone-400">なし</span>';

    if (focusSeriesId && seriesById.has(focusSeriesId)) {
      const s = seriesById.get(focusSeriesId)!;
      seriesBannerEl.innerHTML = `<span>シリーズ指定中: <strong>${esc(s.name)}</strong></span><button type="button" data-clear-focus-series class="ml-auto rounded border border-accent-300 bg-white px-2 py-0.5 text-xs font-medium text-accent-800 hover:bg-accent-100">全シリーズを表示</button>`;
      seriesBannerEl.classList.remove('hidden');
      seriesBannerEl.classList.add('flex');
    } else {
      seriesBannerEl.classList.add('hidden');
      seriesBannerEl.classList.remove('flex');
      seriesBannerEl.innerHTML = '';
    }
  }

  const placeholder = withBase('/images/placeholder.svg');

  function renderItemCard(it: IndexedItem, layout: 'bundle' | 'compact' | 'full'): string {
    const qty = selection.get(it.id) ?? 0;
    const isSel = qty > 0;
    const mark = variationIconHtml(it);
    const metaParts: string[] = [];
    if (layout === 'full' && it.variantType === 'アイドル' && it.units.length > 0) metaParts.push(it.units.join('・'));
    if (layout === 'full' && it.attribute && it.label !== it.attribute) metaParts.push(it.attribute);
    if (it.isFallback) metaParts.push('個別未登録・親ライト単位');
    const overrideNote = it.hasBatteryOverride
      ? `個別仕様: ${it.batteries.map(batteryLabel).join(' + ') || '-'}`
      : '';
    const tight = layout !== 'full';
    const stepBtn = `flex ${tight ? 'h-5 w-5 text-[11px]' : 'h-7 w-7 text-sm'} items-center justify-center rounded border border-stone-300 bg-white font-bold text-stone-700 hover:border-accent-400 hover:bg-accent-50 disabled:opacity-40`;
    const name = layout === 'bundle'
      ? ''
      : `<span class="min-w-0" title="${esc(it.label)}"><span class="block ${tight ? 'text-[11px] leading-tight' : 'text-sm leading-snug'} font-bold text-stone-900">${esc(it.label)}</span>${metaParts.length > 0 ? `<span class="mt-0.5 block text-[11px] text-stone-500">${esc(metaParts.join(' / '))}</span>` : ''}</span>`;

    return `<li class="flex flex-col justify-between ${tight ? 'gap-1 rounded-md p-1.5' : 'gap-1.5 rounded-lg p-2'} border transition ${
      isSel
        ? 'border-accent-500 bg-accent-50/70 ring-1 ring-accent-200'
        : 'border-stone-200 bg-white hover:border-accent-300'
    }" data-item-card="${esc(it.id)}">
  <div class="flex items-center justify-between ${tight ? 'gap-1' : 'gap-2'}">
    <button type="button" data-toggle-item="${esc(it.id)}" class="flex min-w-0 flex-1 items-center ${tight ? 'gap-1' : 'gap-2'} text-left no-underline" aria-label="${esc(it.label)}">
      ${mark}
      ${name}
    </button>
    ${layout === 'full' ? `<span class="shrink-0 rounded-full border border-stone-200 bg-stone-50 px-1.5 py-0.5 text-[10px] text-stone-600">${esc(it.variantType)}</span>` : ''}
    ${tight ? `<div class="inline-flex shrink-0 items-center gap-0.5" role="group" aria-label="${esc(it.label)}の本数">
      <button type="button" data-step="${esc(it.id)}" data-delta="-1" class="${stepBtn}" ${qty <= 0 ? 'disabled' : ''} aria-label="${esc(it.label)}を1本減らす">−</button>
      <input type="number" min="0" max="99" inputmode="numeric" value="${qty}" data-qty-input="${esc(it.id)}" aria-label="${esc(it.label)}の本数" class="${tight ? 'h-5 w-7 text-[11px]' : 'h-7 w-11 text-sm'} rounded border border-stone-300 bg-white text-center font-bold text-stone-900 focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-200" />
      <button type="button" data-step="${esc(it.id)}" data-delta="1" class="${stepBtn}" ${qty >= 99 ? 'disabled' : ''} aria-label="${esc(it.label)}を1本増やす">+</button>
    </div>` : ''}
  </div>
  ${overrideNote ? `<p class="text-[11px] text-amber-800">${esc(overrideNote)}</p>` : ''}
  ${layout === 'full' && it.note ? `<p class="text-[11px] text-stone-500">${esc(it.note)}</p>` : ''}
  ${layout === 'full' ? `<div class="flex items-center justify-between gap-2 border-t border-stone-100 pt-2">
    <span class="text-[11px] text-stone-500">${esc(it.batteries.map(batteryLabel).join(' + ') || '電池不明')}</span>
    <div class="inline-flex items-center gap-1" role="group" aria-label="${esc(it.label)}の本数">
      <button type="button" data-step="${esc(it.id)}" data-delta="-1" class="${stepBtn}" ${qty <= 0 ? 'disabled' : ''} aria-label="${esc(it.label)}を1本減らす">−</button>
      <input type="number" min="0" max="99" inputmode="numeric" value="${qty}" data-qty-input="${esc(it.id)}" aria-label="${esc(it.label)}の本数" class="h-7 w-11 rounded border border-stone-300 bg-white text-center text-sm font-bold text-stone-900 focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-200" />
      <button type="button" data-step="${esc(it.id)}" data-delta="1" class="${stepBtn}" ${qty >= 99 ? 'disabled' : ''} aria-label="${esc(it.label)}を1本増やす">+</button>
    </div>
  </div>` : ''}
</li>`;
  }

  function renderSeriesList(matched: IndexedItem[]): void {
    // 親シリーズ順にグルーピング
    const bySeries = new Map<string, IndexedItem[]>();
    for (const it of matched) {
      const list = bySeries.get(it.seriesId) ?? [];
      list.push(it);
      bySeries.set(it.seriesId, list);
    }

    for (const button of clearSelBtns) button.disabled = currentSummary.totalLights === 0;

    if (matched.length === 0) {
      listEl.innerHTML = '';
      emptyEl.classList.remove('hidden');
      return;
    }
    emptyEl.classList.add('hidden');

    const autoExpandAll = selectedUnits.size > 0 || selectedChars.size > 0 || selectedAttrs.size > 0 || selectedBatteries.size > 0 || searchEl.value.trim() !== '';
    const dateRule = sortRules.find((r) => r.key === 'date');
    const newestFirst = !dateRule || dateRule.dir === 'desc';
    const seriesEntries = [...bySeries.entries()].sort(([, a], [, b]) => compareSeries(a[0].series, b[0].series, newestFirst));
    const html: string[] = [];
    const batteryHeading = (s: LightEntry) => {
      const types = [...new Set(s.batteries.map((b) => b.type).filter(Boolean))];
      return types.join(' + ') || '電池不明';
    };
    const groupLabel = (s: LightEntry) =>
      groupMode === 'event' ? s.event || 'イベントなし' : groupMode === 'battery' ? batteryHeading(s) : s.kinds[0] || '種別なし';
    const present = new Set(seriesEntries.map(([, group]) => groupLabel(group[0].series)));
    const preferred = groupMode === 'battery' ? BATTERY_ORDER : CALC_KIND_ORDER;
    const groupOrder = groupMode === 'event'
      ? seriesEntries.map(([, group]) => groupLabel(group[0].series)).filter((label, i, all) => all.indexOf(label) === i)
      : [...preferred.filter((label) => present.has(label)), ...[...present].filter((label) => !(preferred as readonly string[]).includes(label))];

    for (const heading of groupOrder) {
      const inKind = seriesEntries.filter(([, group]) => groupLabel(group[0].series) === heading);
      if (inKind.length === 0) continue;
      const debut = groupMode === 'event'
        ? inKind.map(([, group]) => group[0].series.date).filter(Boolean).sort()[0] || ''
        : '';
      html.push(`<section class="space-y-2">
  <h2 class="px-0.5 text-sm font-bold text-stone-800">${esc(heading)}</h2>
  ${debut ? `<p class="-mt-1 px-0.5 text-xs text-stone-500">初出：${esc(dateLabel(debut))}</p>` : ''}
  <div class="grid items-start gap-2 sm:grid-cols-2">`);
      for (const [seriesId, group] of inKind) {
      const s = group[0].series;
      const isFallbackSeries = group.every((g) => g.isFallback);
      const selectedInSeries = group.reduce((sum, g) => sum + (selection.get(g.id) ?? 0), 0);
      const isOpen = autoExpandAll || openSeries.has(seriesId) || selectedInSeries > 0;
      const img = s.image ? resolveImageUrl(s.image) : '';
      const thumb = img
        ? `<img src="${esc(img)}" alt="" width="44" height="44" loading="lazy" decoding="async" data-img-fallback class="h-11 w-11 shrink-0 rounded-lg bg-stone-100 object-contain" />`
        : `<img src="${esc(placeholder)}" alt="" width="44" height="44" class="h-11 w-11 shrink-0 rounded-lg bg-stone-100 object-contain p-2 opacity-40" />`;

      html.push(`<details class="card overflow-hidden" data-series-accordion="${esc(seriesId)}" ${isOpen ? 'open' : ''}>
  <summary class="flex cursor-pointer list-none items-center gap-3 px-3.5 py-3 transition hover:bg-accent-50/40">
    ${thumb}
    <div class="min-w-0 flex-1">
      <p class="text-sm font-bold leading-snug text-stone-900">${esc(seriesShortTitle(s))}</p>
      <div class="mt-1 flex flex-wrap items-center gap-1.5">
        ${s.type ? `<span class="rounded-full border border-stone-200 bg-white px-2 py-0.5 text-[10px] text-stone-700">${esc(s.type)}</span>` : ''}
        ${isFallbackSeries
          ? '<span class="rounded-full border border-stone-200 bg-stone-100 px-2 py-0.5 text-[10px] text-stone-600">個別未登録・親単位</span>'
          : `<span class="rounded-full border border-accent-200 bg-accent-50 px-2 py-0.5 text-[10px] font-medium text-accent-800">${group.length}種</span>`}
        ${selectedInSeries > 0 ? `<span class="rounded-full bg-accent-600 px-2 py-0.5 text-[10px] font-bold text-white">選択中 ${selectedInSeries}本</span>` : ''}
      </div>
      <p class="mt-0.5 text-xs text-stone-600">
        <span>電池: <strong class="font-semibold text-stone-800">${esc(batteryText(s) || '-')}</strong></span>
      </p>
    </div>
    <svg class="h-5 w-5 shrink-0 text-stone-500" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M5 7.5 10 12.5 15 7.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </summary>
  <div class="border-t border-stone-200 bg-stone-50/60 p-3">
    <div class="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
      <a href="${esc(withBase(`/lights/${encodeURIComponent(s.id)}/`))}" ${detailOpenAttr(s.name)} class="font-medium">詳細ページを見る &rarr;</a>
      <span class="flex flex-wrap items-center gap-1">
        <button type="button" data-series-add="${esc(seriesId)}" class="btn-outline !px-2.5 !py-1 !text-xs">全部選ぶ（+1）</button>
        <button type="button" data-series-clear="${esc(seriesId)}" class="btn-outline !px-2.5 !py-1 !text-xs" ${selectedInSeries > 0 ? '' : 'disabled'}>全選択クリア</button>
      </span>
    </div>
    <ul class="${group.length > 1 && group.every((item) => item.colors.length <= 1) ? 'grid grid-cols-2 gap-1' : 'grid grid-cols-1 gap-1.5'}">
      ${group.map((item) => renderItemCard(item, group.length === 1 && item.colors.length > 1 ? 'bundle' : group.length > 1 && item.colors.length <= 1 ? 'compact' : 'full')).join('')}
    </ul>
  </div>
</details>`);
      }
      html.push('</div></section>');
    }

    listEl.innerHTML = html.join('');
  }

  function compareSeries(a: LightEntry, b: LightEntry, newestFirst: boolean): number {
    const da = a.date || '';
    const db = b.date || '';
    if (da !== db) {
      if (!da) return 1;
      if (!db) return -1;
      return newestFirst ? db.localeCompare(da) : da.localeCompare(db);
    }
    const ta = CALC_TYPE_ORDER.indexOf(a.type);
    const tb = CALC_TYPE_ORDER.indexOf(b.type);
    return (ta < 0 ? 999 : ta) - (tb < 0 ? 999 : tb) || collator.compare(a.name, b.name);
  }

  function renderSummaryHtml(summary: BatterySummary, scope: 'desktop' | 'drawer'): string {
    const emptyState = `<div class="rounded-lg border border-dashed border-stone-300 bg-stone-50 p-4 text-center text-xs leading-relaxed text-stone-500">
  左の一覧から持ち出すライトの本数を選ぶと、必要な電池の型番と合計個数をここに集計します。
</div>`;

    const driverAlert = summary.driverItems.length > 0
      ? `<div class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900" role="status">
  <p class="font-bold">※ 電池交換にドライバーが必要です (${summary.driverItems.length}種)</p>
  <ul class="mt-1 list-disc space-y-0.5 pl-4 text-amber-800">
    ${summary.driverItems.map((r) => `<li>${esc(r.item.displayName)} (${r.qty}本)</li>`).join('')}
  </ul>
</div>`
      : '';

    const batteryRows = summary.batteries.length > 0
      ? `<ul class="space-y-2">
  ${summary.batteries.map((b) => `<li class="rounded-lg border border-stone-200 bg-white">
    <details>
      <summary class="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5">
        <span class="font-bold text-stone-900">${esc(b.type)}</span>
        <span class="flex items-center gap-2">
          <span class="text-lg font-bold text-accent-800">${b.total}<span class="ml-0.5 text-xs font-normal text-stone-600">個</span></span>
          <span class="text-[11px] text-stone-400">内訳▾</span>
        </span>
      </summary>
      <ul class="space-y-1 border-t border-stone-100 bg-stone-50/70 px-3 py-2 text-xs text-stone-700">
        ${b.breakdown.map((row) => `<li class="flex items-baseline justify-between gap-2">
          <span class="min-w-0 truncate">${esc(row.item.displayName)}</span>
          <span class="shrink-0 tabular-nums text-stone-600">${row.perUnit}個 × ${row.qty}本 = <strong class="text-stone-900">${row.subtotal}個</strong></span>
        </li>`).join('')}
      </ul>
    </details>
  </li>`).join('')}
</ul>`
      : '';

    const unknownNotice = summary.unknownBatteryItems.length > 0
      ? `<p class="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-600">電池情報が未登録のライトが ${summary.unknownBatteryItems.length} 種含まれています（集計には含まれません）。</p>`
      : '';

    const selectedList = summary.selected.length > 0
      ? `<details class="rounded-lg border border-stone-200 bg-white" ${summary.selected.length <= 8 ? 'open' : ''}>
  <summary class="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-xs font-bold text-stone-700">
    <span>選択中のライト (${summary.itemKinds}種 / ${summary.totalLights}本)</span>
    <span class="text-stone-400">▾</span>
  </summary>
  <ul class="max-h-60 divide-y divide-stone-100 overflow-y-auto border-t border-stone-100 text-xs">
    ${summary.selected.map((row) => {
      const mark = variationIconHtml(row.item);
      return `<li class="flex items-center justify-between gap-2 px-3 py-2">
        <span class="flex min-w-0 items-center gap-1.5">
          ${mark}
          <span class="truncate text-stone-800">${esc(row.item.displayName)}</span>
        </span>
        <span class="flex shrink-0 items-center gap-1">
          <button type="button" data-step="${esc(row.item.id)}" data-delta="-1" class="flex h-6 w-6 items-center justify-center rounded border border-stone-300 bg-white font-bold text-stone-700 hover:border-accent-400" aria-label="${esc(row.item.displayName)}を減らす">−</button>
          <span class="w-6 text-center font-bold tabular-nums">${row.qty}</span>
          <button type="button" data-step="${esc(row.item.id)}" data-delta="1" class="flex h-6 w-6 items-center justify-center rounded border border-stone-300 bg-white font-bold text-stone-700 hover:border-accent-400" aria-label="${esc(row.item.displayName)}を増やす">+</button>
          <button type="button" data-remove-item="${esc(row.item.id)}" class="ml-0.5 rounded px-1.5 py-0.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="${esc(row.item.displayName)}を削除">×</button>
        </span>
      </li>`;
    }).join('')}
  </ul>
</details>`
      : '';

    return `<div class="space-y-3">
  <div class="flex items-center justify-between gap-2 border-b border-stone-200 pb-2.5">
    <div>
      <h2 class="text-base font-bold text-stone-900">必要な電池の集計</h2>
      <p class="text-xs text-stone-500">選択中: <strong class="text-accent-800">${summary.itemKinds}種</strong> / 合計 <strong class="text-accent-800">${summary.totalLights}本</strong></p>
    </div>
  </div>
  ${summary.totalLights === 0 ? emptyState : `${batteryRows}${unknownNotice}${driverAlert}${selectedList}`}
  <div data-export-slot="${scope}"></div>
</div>`;
  }

  function renderSummary(): void {
    currentSummary = aggregateBatteries(selection, items);
    summaryDesktopEl.innerHTML = renderSummaryHtml(currentSummary, 'desktop');
    mobileDrawerBodyEl.innerHTML = renderSummaryHtml(currentSummary, 'drawer');
    notifySummary();

    mobileDrawerToggleBtn.disabled = currentSummary.totalLights === 0;
    if (currentSummary.totalLights === 0) {
      mobileBarSummaryEl.innerHTML = '<span class="text-xs text-stone-500">ライトを選ぶと必要電池を集計します</span>';
    } else {
      const topBats = currentSummary.batteries
        .slice(0, 3)
        .map((b) => `<span class="rounded bg-accent-50 px-1.5 py-0.5 text-xs font-bold text-accent-800">${esc(b.type)} ×${b.total}</span>`)
        .join('');
      const more = currentSummary.batteries.length > 3 ? `<span class="text-[11px] text-stone-500">他${currentSummary.batteries.length - 3}種</span>` : '';
      mobileBarSummaryEl.innerHTML = `<div class="flex flex-wrap items-center gap-1.5">
        <span class="text-xs font-bold text-stone-900">${currentSummary.totalLights}本</span>
        ${topBats}${more}
      </div>`;
    }
    mobileBarEl.classList.toggle('hidden', !isActive);
  }

  const filterSummaryEl = $('lc-summary');

  function renderFilterSummary(): void {
    const parts: string[] = [];
    const q = searchEl.value.trim();
    if (q) parts.push(`キーワード: ${esc(q)}`);
    if (selectedChars.size) parts.push(`個人: ${[...selectedChars].map(esc).join('、')}`);
    if (selectedUnits.size) parts.push(`ユニット: ${[...selectedUnits].map(esc).join('、')}`);
    if (selectedAttrs.size) parts.push(`属性: ${[...selectedAttrs].map(esc).join('、')}`);
    if (selectedBatteries.size) parts.push(`電池: ${[...selectedBatteries].map(esc).join('、')}`);
    if (kindFilter) parts.push(`ライト種別: ${esc(kindFilter)}`);
    filterSummaryEl.innerHTML = parts.length
      ? parts.map((x) => `<span class="chip max-w-full !cursor-default whitespace-normal !py-0.5 hover:!border-stone-300 hover:!bg-white hover:!text-stone-600">${x}</span>`).join('')
      : '<span class="text-xs text-stone-500">絞り込み条件なし</span>';
  }

  let lastMatched: IndexedItem[] = [];
  function render(): void {
    renderFilterSummary();
    renderFacets();
    renderSummary();
    lastMatched = filteredItems();
    renderSeriesList(lastMatched);
  }

  let drawerHideTimer = 0;
  function setDrawerOpen(open: boolean): void {
    drawerOpen = open;
    mobileDrawerToggleBtn.setAttribute('aria-expanded', String(open));
    window.clearTimeout(drawerHideTimer);
    if (open) {
      mobileDrawerEl.classList.remove('invisible', 'pointer-events-none');
      mobileDrawerEl.setAttribute('aria-hidden', 'false');
      document.body.classList.add('overflow-hidden');
      requestAnimationFrame(() => {
        if (!drawerOpen) return;
        mobileDrawerBackdropEl.classList.add('opacity-100');
        mobileDrawerBackdropEl.classList.remove('opacity-0');
        mobileDrawerPanelEl.classList.remove('translate-y-full');
      });
      return;
    }
    mobileDrawerBackdropEl.classList.remove('opacity-100');
    mobileDrawerBackdropEl.classList.add('opacity-0');
    mobileDrawerPanelEl.classList.add('translate-y-full');
    document.body.classList.remove('overflow-hidden');
    drawerHideTimer = window.setTimeout(() => {
      if (drawerOpen) return;
      mobileDrawerEl.classList.add('invisible', 'pointer-events-none');
      mobileDrawerEl.setAttribute('aria-hidden', 'true');
    }, 320);
  }

  // イベントハンドラ
  searchEl.addEventListener('input', render);
  createNotionSortPopup({
    button: $<HTMLButtonElement>('lc-sort-btn'),
    anchor: $('lc-sort-wrap'),
    keys: SORT_KEYS,
    defaultRules: DEFAULT_SORT,
    onChange: (rules) => {
      sortRules = rules;
      render();
    },
  });
  const groupEl = $('lc-group');
  const syncGroupButtons = () => {
    for (const button of groupEl.querySelectorAll<HTMLButtonElement>('[data-light-group]')) {
      button.setAttribute('aria-pressed', String(button.dataset.lightGroup === groupMode));
    }
  };
  syncGroupButtons();
  groupEl.addEventListener('click', (e) => {
    const button = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-light-group]');
    const next = button?.dataset.lightGroup;
    if (next !== 'kind' && next !== 'event' && next !== 'battery') return;
    groupMode = next;
    try {
      localStorage.setItem(GROUP_KEY, next);
    } catch {
      /* 保存できなくても、この画面では切り替える */
    }
    syncGroupButtons();
    render();
  });

  unitsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-unit]');
    if (!btn) return;
    toggleSet(selectedUnits, btn.dataset.unit ?? '');
    render();
  });
  charsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-char]');
    if (!btn) return;
    toggleSet(selectedChars, btn.dataset.char ?? '');
    render();
  });
  attrsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-attr]');
    if (!btn) return;
    toggleSet(selectedAttrs, btn.dataset.attr ?? '');
    render();
  });
  batteriesEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-battery]');
    if (!btn) return;
    toggleSet(selectedBatteries, btn.dataset.battery ?? '');
    render();
  });
  seriesBannerEl.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('[data-clear-focus-series]')) {
      focusSeriesId = '';
      render();
    }
  });

  for (const button of clearSelBtns) {
    button.addEventListener('click', () => {
      selection.clear();
      render();
    });
  }

  resetFilterBtn.addEventListener('click', () => {
    searchEl.value = '';
    kindFilter = '';
    selectedBatteries.clear();
    selectedUnits.clear();
    selectedChars.clear();
    selectedAttrs.clear();
    focusSeriesId = '';
    render();
  });

  // アコーディオン開閉状態の保持 + アイテム操作委譲
  listEl.addEventListener('toggle', (e) => {
    const details = e.target as HTMLDetailsElement;
    const sid = details.dataset?.seriesAccordion;
    if (!sid) return;
    if (details.open) openSeries.add(sid);
    else openSeries.delete(sid);
  }, true);

  function handleActionClick(e: Event): void {
    const target = e.target as HTMLElement;
    const stepBtn = target.closest<HTMLButtonElement>('[data-step]');
    if (stepBtn) {
      const id = stepBtn.dataset.step ?? '';
      const delta = Number(stepBtn.dataset.delta ?? 0);
      if (itemById.has(id)) {
        setQty(id, (selection.get(id) ?? 0) + delta);
        render();
      }
      return;
    }
    const toggleBtn = target.closest<HTMLButtonElement>('[data-toggle-item]');
    if (toggleBtn) {
      const id = toggleBtn.dataset.toggleItem ?? '';
      if (itemById.has(id)) {
        const cur = selection.get(id) ?? 0;
        setQty(id, cur > 0 ? 0 : 1);
        render();
      }
      return;
    }
    const removeBtn = target.closest<HTMLButtonElement>('[data-remove-item]');
    if (removeBtn) {
      selection.delete(removeBtn.dataset.removeItem ?? '');
      render();
      return;
    }
    const seriesAddBtn = target.closest<HTMLButtonElement>('[data-series-add]');
    if (seriesAddBtn) {
      const details = seriesAddBtn.closest('details');
      for (const card of details?.querySelectorAll<HTMLElement>('[data-item-card]') ?? []) {
        const id = card.dataset.itemCard ?? '';
        if (itemById.has(id)) setQty(id, (selection.get(id) ?? 0) + 1);
      }
      render();
      return;
    }
    const seriesClearBtn = target.closest<HTMLButtonElement>('[data-series-clear]');
    if (seriesClearBtn) {
      const sid = seriesClearBtn.dataset.seriesClear ?? '';
      for (const it of items) {
        if (it.seriesId === sid) selection.delete(it.id);
      }
      render();
      return;
    }
  }

  listEl.addEventListener('click', handleActionClick);
  summaryDesktopEl.addEventListener('click', handleActionClick);
  mobileDrawerBodyEl.addEventListener('click', handleActionClick);

  listEl.addEventListener('change', (e) => {
    const input = (e.target as HTMLElement).closest<HTMLInputElement>('[data-qty-input]');
    if (!input) return;
    const id = input.dataset.qtyInput ?? '';
    if (!itemById.has(id)) return;
    setQty(id, Number(input.value));
    render();
  });

  mobileDrawerToggleBtn.addEventListener('click', () => setDrawerOpen(!drawerOpen));
  mobileDrawerCloseBtn.addEventListener('click', () => setDrawerOpen(false));
  mobileDrawerBackdropEl.addEventListener('click', () => setDrawerOpen(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawerOpen) setDrawerOpen(false);
  });

  render();

  return {
    getSummary: () => currentSummary,
    subscribe: (fn) => {
      listeners.add(fn);
      fn(currentSummary);
      return () => listeners.delete(fn);
    },
    setActive: (active) => {
      isActive = active;
      mobileBarEl.classList.toggle('hidden', !active);
      if (!active && drawerOpen) setDrawerOpen(false);
    },
  };
}
