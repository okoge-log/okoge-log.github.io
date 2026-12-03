import { resolveImageUrl } from '../lib/image';
import { normalizeText } from '../lib/kana';
import {
  ATTRIBUTE_ORDER,
  BATTERY_ORDER,
  type BatterySummary,
  KIND_ORDER,
  type ResolvedLightItem,
  VARIANT_ORDER,
  aggregateBatteries,
  batteryLabel,
  batteryText,
  batteryTypes,
  dateLabel,
  resolveLightItems,
  safeHexColor,
  seriesShortTitle,
} from '../lib/lights';
import type { LightEntry, LightItemEntry, LightVariantType } from '../lib/types';
import { withBase } from '../lib/url';
import { $, chip, collator, esc, toggleSet } from './list-ui';

interface IndexedItem extends ResolvedLightItem {
  haystack: string;
}

export interface LightsCalcController {
  getSummary: () => BatterySummary;
  subscribe: (fn: (summary: BatterySummary) => void) => () => void;
  setActive: (active: boolean) => void;
}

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
  const allKinds = ordered(seriesList.flatMap((s) => s.kinds), KIND_ORDER);
  const allBatteries = ordered(items.flatMap((i) => i.batteries.map((b) => b.type)), BATTERY_ORDER);

  // ステートレスな選択状態 (localStorage は使用しない)
  const selection = new Map<string, number>();
  const selectedVariants = new Set<LightVariantType>();
  const selectedUnits = new Set<string>();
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

  // 初期表示で個別登録済みシリーズを展開しておく (すぐ選べる UX)
  if (openSeries.size === 0) {
    for (const it of items) {
      if (!it.isFallback) openSeries.add(it.seriesId);
    }
  }

  const searchEl = $<HTMLInputElement>('lc-search');
  const kindEl = $<HTMLSelectElement>('lc-kind');
  const batteryEl = $<HTMLSelectElement>('lc-battery');
  const selectedOnlyEl = $<HTMLInputElement>('lc-selected-only');
  const registeredOnlyEl = $<HTMLInputElement>('lc-registered-only');
  const listedOnlyEl = $<HTMLInputElement>('lc-listed-only');
  const variantsEl = $('lc-variants');
  const unitsEl = $('lc-units');
  const charsWrapEl = $('lc-chars-wrap');
  const charsCountEl = $('lc-chars-count');
  const charsEl = $('lc-chars');
  const attrsEl = $('lc-attrs');
  const seriesBannerEl = $('lc-series-banner');
  const countEl = $('lc-count');
  const addVisibleBtn = $<HTMLButtonElement>('lc-add-visible');
  const clearSelBtn = $<HTMLButtonElement>('lc-clear-selection');
  const resetFilterBtn = $<HTMLButtonElement>('lc-reset-filters');
  const listEl = $('lc-series-list');
  const emptyEl = $('lc-empty');
  const summaryDesktopEl = $('lc-summary-desktop');
  const mobileBarEl = $('lc-mobile-bar');
  const mobileBarSummaryEl = $('lc-mobile-bar-summary');
  const mobileDrawerToggleBtn = $<HTMLButtonElement>('lc-mobile-drawer-open');
  const mobileDrawerEl = $('lc-mobile-drawer');
  const mobileDrawerBodyEl = $('lc-mobile-drawer-body');
  const mobileDrawerCloseBtn = $<HTMLButtonElement>('lc-mobile-drawer-close');
  const mobileDrawerBackdropEl = $('lc-mobile-drawer-backdrop');

  // select 選択肢を埋める
  kindEl.innerHTML = `<option value="">すべて</option>${allKinds.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('')}`;
  batteryEl.innerHTML = `<option value="">すべて</option>${allBatteries.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('')}`;
  const initKind = initialParams.get('kind') ?? '';
  if (initKind && allKinds.includes(initKind)) kindEl.value = initKind;
  const initBat = initialParams.get('battery') ?? '';
  if (initBat && allBatteries.includes(initBat)) batteryEl.value = initBat;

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
    const kindVal = kindEl.value;
    const batVal = batteryEl.value;
    const selectedOnly = selectedOnlyEl.checked;
    const registeredOnly = registeredOnlyEl.checked;
    const listedOnly = listedOnlyEl.checked;

    return items.filter((it) => {
      if (focusSeriesId && it.seriesId !== focusSeriesId) return false;
      if (selectedOnly && (selection.get(it.id) ?? 0) <= 0) return false;
      if (registeredOnly && it.isFallback) return false;
      if (listedOnly && it.series.hiddenInTable) return false;
      if (selectedVariants.size > 0 && !selectedVariants.has(it.variantType)) return false;
      if (selectedUnits.size > 0 && !it.units.some((u) => selectedUnits.has(u))) return false;
      if (selectedChars.size > 0 && !it.characters.some((c) => selectedChars.has(c))) return false;
      if (selectedAttrs.size > 0 && (!it.attribute || !selectedAttrs.has(it.attribute))) return false;
      if (kindVal && !it.series.kinds.includes(kindVal)) return false;
      if (batVal && !it.batteries.some((b) => b.type === batVal)) return false;
      if (terms.length > 0 && !terms.every((t) => it.haystack.includes(t))) return false;
      return true;
    });
  }

  function renderFacets(): void {
    variantsEl.innerHTML = VARIANT_ORDER.map((v) => chip(`data-variant="${esc(v)}"`, esc(v), selectedVariants.has(v))).join('');
    unitsEl.innerHTML = allUnits.length > 0
      ? allUnits.map((u) => chip(`data-unit="${esc(u)}"`, esc(u), selectedUnits.has(u))).join('')
      : '<span class="text-xs text-stone-400">個別ライトDBにユニット登録がありません</span>';

    // ユニット絞り込み中は、該当ユニット所属アイドル (+ すでに選択中のアイドル) に絞って探しやすくする
    const visibleChars = selectedUnits.size > 0
      ? allChars.filter((c) => selectedChars.has(c) || [...(charUnitsMap.get(c) ?? [])].some((u) => selectedUnits.has(u)))
      : allChars;
    charsWrapEl.classList.toggle('hidden', allChars.length === 0);
    charsCountEl.textContent = selectedChars.size > 0 ? `(${selectedChars.size}名選択中)` : `(${visibleChars.length}名)`;
    charsEl.innerHTML = visibleChars.map((c) => chip(`data-char="${esc(c)}"`, esc(c), selectedChars.has(c))).join('');

    attrsEl.innerHTML = allAttrs.length > 0
      ? allAttrs.map((a) => chip(`data-attr="${esc(a)}"`, esc(a), selectedAttrs.has(a))).join('')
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

  function renderItemCard(it: IndexedItem): string {
    const qty = selection.get(it.id) ?? 0;
    const isSel = qty > 0;
    const hex = safeHexColor(it.color);
    const metaParts: string[] = [];
    if (it.variantType === 'アイドル' && it.units.length > 0) metaParts.push(it.units.join('・'));
    if (it.attribute && it.label !== it.attribute) metaParts.push(it.attribute);
    if (it.isFallback) metaParts.push('個別未登録・親ライト単位');
    const overrideNote = it.hasBatteryOverride || it.hasDriverOverride
      ? `個別仕様: ${it.batteries.map(batteryLabel).join(' + ') || '-'}${it.needsDriver ? ' ※要ドライバー' : ''}`
      : '';

    return `<li class="flex flex-col justify-between gap-2 rounded-lg border p-2.5 transition ${
      isSel
        ? 'border-accent-500 bg-accent-50/70 ring-1 ring-accent-200'
        : 'border-stone-200 bg-white hover:border-accent-300'
    }" data-item-card="${esc(it.id)}">
  <div class="flex items-start justify-between gap-2">
    <button type="button" data-toggle-item="${esc(it.id)}" class="flex min-w-0 flex-1 items-start gap-2 text-left no-underline" title="クリックで 0本 / 1本 を切替">
      ${hex ? `<span class="mt-1 inline-block h-3 w-3 shrink-0 rounded-full border border-stone-300" style="background-color:${hex}" aria-hidden="true"></span>` : ''}
      <span class="min-w-0">
        <span class="block text-sm font-bold leading-snug text-stone-900">${esc(it.label)}</span>
        ${metaParts.length > 0 ? `<span class="mt-0.5 block text-[11px] text-stone-500">${esc(metaParts.join(' / '))}</span>` : ''}
      </span>
    </button>
    <span class="shrink-0 rounded-full border border-stone-200 bg-stone-50 px-1.5 py-0.5 text-[10px] text-stone-600">${esc(it.variantType)}</span>
  </div>
  ${overrideNote ? `<p class="text-[11px] text-amber-800">${esc(overrideNote)}</p>` : ''}
  ${it.note ? `<p class="text-[11px] text-stone-500">${esc(it.note)}</p>` : ''}
  <div class="flex items-center justify-between gap-2 border-t border-stone-100 pt-2">
    <span class="text-[11px] text-stone-500">${esc(it.batteries.map(batteryLabel).join(' + ') || '電池不明')}</span>
    <div class="inline-flex items-center gap-1" role="group" aria-label="${esc(it.label)}の本数">
      <button type="button" data-step="${esc(it.id)}" data-delta="-1" class="flex h-7 w-7 items-center justify-center rounded border border-stone-300 bg-white text-sm font-bold text-stone-700 hover:border-accent-400 hover:bg-accent-50 disabled:opacity-40" ${qty <= 0 ? 'disabled' : ''} aria-label="${esc(it.label)}を1本減らす">−</button>
      <input type="number" min="0" max="99" inputmode="numeric" value="${qty}" data-qty-input="${esc(it.id)}" aria-label="${esc(it.label)}の本数" class="h-7 w-11 rounded border border-stone-300 bg-white text-center text-sm font-bold text-stone-900 focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-200" />
      <button type="button" data-step="${esc(it.id)}" data-delta="1" class="flex h-7 w-7 items-center justify-center rounded border border-stone-300 bg-white text-sm font-bold text-stone-700 hover:border-accent-400 hover:bg-accent-50 disabled:opacity-40" ${qty >= 99 ? 'disabled' : ''} aria-label="${esc(it.label)}を1本増やす">+</button>
    </div>
  </div>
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

    const seriesCount = bySeries.size;
    countEl.textContent = `${matched.length} 項目表示中 (${seriesCount} シリーズ / 選択中 ${currentSummary.itemKinds}種・計 ${currentSummary.totalLights}本)`;
    addVisibleBtn.disabled = matched.length === 0;
    clearSelBtn.disabled = currentSummary.totalLights === 0;

    if (matched.length === 0) {
      listEl.innerHTML = '';
      emptyEl.classList.remove('hidden');
      return;
    }
    emptyEl.classList.add('hidden');

    const autoExpandAll = seriesCount <= 3 || selectedUnits.size > 0 || selectedChars.size > 0 || selectedAttrs.size > 0 || searchEl.value.trim() !== '' || selectedOnlyEl.checked;
    const html: string[] = [];

    for (const [seriesId, group] of bySeries) {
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
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="text-sm font-bold leading-snug text-stone-900">${esc(seriesShortTitle(s))}</span>
        ${isFallbackSeries
          ? '<span class="rounded-full border border-stone-200 bg-stone-100 px-2 py-0.5 text-[10px] text-stone-600">個別未登録・親単位</span>'
          : `<span class="rounded-full border border-accent-200 bg-accent-50 px-2 py-0.5 text-[10px] font-medium text-accent-800">${group.length}種</span>`}
        ${selectedInSeries > 0 ? `<span class="rounded-full bg-accent-600 px-2 py-0.5 text-[10px] font-bold text-white">選択中 ${selectedInSeries}本</span>` : ''}
      </div>
      <p class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-stone-600">
        <span>電池: <strong class="font-semibold text-stone-800">${esc(batteryText(s) || '-')}</strong></span>
        ${s.needsDriver ? '<span class="text-amber-700">※要ドライバー</span>' : ''}
        ${s.date ? `<span class="text-stone-400">${esc(dateLabel(s.date))}</span>` : ''}
      </p>
    </div>
    <span class="shrink-0 text-xs text-stone-400" aria-hidden="true">▾</span>
  </summary>
  <div class="border-t border-stone-200 bg-stone-50/60 p-3">
    <div class="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
      <a href="${esc(withBase(`/lights/${encodeURIComponent(s.id)}/`))}" class="font-medium">詳細ページを見る &rarr;</a>
      <div class="flex flex-wrap items-center gap-1.5">
        <button type="button" data-series-add="${esc(seriesId)}" class="btn-outline !px-2.5 !py-1 !text-xs">表示中をすべて +1本</button>
        ${selectedInSeries > 0 ? `<button type="button" data-series-clear="${esc(seriesId)}" class="btn-outline !px-2.5 !py-1 !text-xs">このシリーズをクリア</button>` : ''}
      </div>
    </div>
    <ul class="grid grid-cols-1 gap-2 sm:grid-cols-2">
      ${group.map(renderItemCard).join('')}
    </ul>
  </div>
</details>`);
    }

    listEl.innerHTML = html.join('');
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
      const hex = safeHexColor(row.item.color);
      return `<li class="flex items-center justify-between gap-2 px-3 py-2">
        <span class="flex min-w-0 items-center gap-1.5">
          ${hex ? `<span class="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-stone-300" style="background-color:${hex}"></span>` : ''}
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
    ${summary.totalLights > 0 ? '<button type="button" data-clear-all class="btn-outline !px-2.5 !py-1 !text-xs">すべてクリア</button>' : ''}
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

    if (currentSummary.totalLights === 0) {
      mobileBarSummaryEl.innerHTML = '<span class="text-xs text-stone-500">ライトを選ぶと必要電池を集計します</span>';
    } else {
      const topBats = currentSummary.batteries
        .slice(0, 3)
        .map((b) => `<span class="rounded bg-accent-50 px-1.5 py-0.5 text-xs font-bold text-accent-800">${esc(b.type)} ×${b.total}</span>`)
        .join('');
      const more = currentSummary.batteries.length > 3 ? `<span class="text-[11px] text-stone-500">他${currentSummary.batteries.length - 3}種</span>` : '';
      const drv = currentSummary.driverItems.length > 0 ? '<span class="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">要ドライバー</span>' : '';
      mobileBarSummaryEl.innerHTML = `<div class="flex flex-wrap items-center gap-1.5">
        <span class="text-xs font-bold text-stone-900">${currentSummary.totalLights}本</span>
        ${topBats}${more}${drv}
      </div>`;
    }
    mobileBarEl.classList.toggle('hidden', !isActive);
  }

  let lastMatched: IndexedItem[] = [];
  function render(): void {
    renderFacets();
    renderSummary();
    lastMatched = filteredItems();
    renderSeriesList(lastMatched);
  }

  function setDrawerOpen(open: boolean): void {
    drawerOpen = open;
    mobileDrawerEl.classList.toggle('hidden', !open);
    mobileDrawerToggleBtn.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('overflow-hidden', open);
  }

  // イベントハンドラ
  searchEl.addEventListener('input', render);
  kindEl.addEventListener('change', render);
  batteryEl.addEventListener('change', render);
  selectedOnlyEl.addEventListener('change', render);
  registeredOnlyEl.addEventListener('change', render);
  listedOnlyEl.addEventListener('change', render);

  variantsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-variant]');
    if (!btn) return;
    toggleSet(selectedVariants, btn.dataset.variant as LightVariantType);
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
  seriesBannerEl.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('[data-clear-focus-series]')) {
      focusSeriesId = '';
      render();
    }
  });

  addVisibleBtn.addEventListener('click', () => {
    for (const it of lastMatched) {
      setQty(it.id, (selection.get(it.id) ?? 0) + 1);
    }
    render();
  });

  clearSelBtn.addEventListener('click', () => {
    selection.clear();
    render();
  });

  resetFilterBtn.addEventListener('click', () => {
    searchEl.value = '';
    kindEl.value = '';
    batteryEl.value = '';
    selectedOnlyEl.checked = false;
    registeredOnlyEl.checked = false;
    listedOnlyEl.checked = false;
    selectedVariants.clear();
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
      const sid = seriesAddBtn.dataset.seriesAdd ?? '';
      for (const it of lastMatched) {
        if (it.seriesId === sid) setQty(it.id, (selection.get(it.id) ?? 0) + 1);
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
    if (target.closest('[data-clear-all]')) {
      selection.clear();
      render();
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
