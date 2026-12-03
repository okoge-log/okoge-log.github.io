import { siteConfig } from '../config/site';
import {
  BATTERY_ORDER,
  KIND_ORDER,
  type PreparedLight,
  batteryText,
  batteryTypes,
  dateLabel,
  loadLightItemsClient,
  loadLightsClient,
  prepareLights,
} from '../lib/lights';
import { resolveImageUrl } from '../lib/image';
import { withBase } from '../lib/url';
import { initLightsCalc } from './lights-calc';
import { initLightsExport } from './lights-export';
import { createListPage } from './list-page';
import { $, collator, esc } from './list-ui';

export async function initLights(): Promise<void> {
  const cfg = $('l-config');
  const version = cfg.dataset.version ?? '';
  const itemsVersion = cfg.dataset.itemsVersion ?? '';
  const initialParams = new URLSearchParams(location.search);

  const [seriesRes, itemsRes] = await Promise.all([
    loadLightsClient(version),
    loadLightItemsClient(itemsVersion),
  ]);
  const errors = [seriesRes.error, itemsRes.error].filter(Boolean);
  if (errors.length > 0) {
    const el = $('l-error');
    el.textContent = errors.join(' / ');
    el.classList.remove('hidden');
  }
  const lights = prepareLights(seriesRes.lights, itemsRes.items);

  const ordered = (names: Set<string>, preferred: string[]) => [
    ...preferred.filter((n) => names.has(n)),
    ...[...names].filter((n) => !preferred.includes(n)).sort(collator.compare),
  ];
  const kinds = ordered(new Set(lights.flatMap((l) => l.kinds)), KIND_ORDER);
  const batteries = ordered(new Set(lights.flatMap(batteryTypes)), BATTERY_ORDER);
  const colors = ordered(new Set(lights.map((l) => l.colorType).filter(Boolean)), ['単色', 'マルチカラー']);
  const types = ordered(new Set(lights.map((l) => l.type).filter(Boolean)), ['ユニット', '個人', 'その他']);
  const rank = (list: string[], v: string) => {
    const i = list.indexOf(v);
    return i < 0 ? 999 : i;
  };
  const firstBattery = (l: PreparedLight) => batteryTypes(l)[0] ?? '';
  const firstKind = (l: PreparedLight) => l.kinds[0] ?? '';
  const byDateDesc = (a: PreparedLight, b: PreparedLight) => (b.date || '').localeCompare(a.date || '');
  const placeholder = withBase('/images/placeholder.svg');

  const chip = (t: string) => `<span class="inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] leading-none text-stone-700">${esc(t)}</span>`;
  const countChip = (n: number) => `<span class="inline-flex items-center rounded-full border border-accent-200 bg-accent-50 px-2 py-0.5 text-[10px] font-medium leading-none text-accent-800">個別 ${n}種</span>`;
  const itemHtml = (l: PreparedLight): string => {
    const img = l.image ? resolveImageUrl(l.image) : '';
    const thumb = img
      ? `<img src="${esc(img)}" alt="" width="64" height="64" loading="lazy" decoding="async" data-img-fallback class="h-16 w-16 shrink-0 rounded-lg bg-stone-100 object-contain" />`
      : `<img src="${esc(placeholder)}" alt="" width="64" height="64" class="h-16 w-16 shrink-0 rounded-lg bg-stone-100 object-contain p-3 opacity-40" />`;
    return `<li>
  <a href="${esc(withBase(`/lights/${encodeURIComponent(l.id)}/`))}" class="card flex h-full items-start gap-3 p-3 no-underline transition hover:border-accent-300 hover:shadow">
    ${thumb}
    <span class="min-w-0">
      <span class="block text-sm font-bold leading-snug text-stone-900">${esc(l.name)}</span>
      <span class="mt-1 flex flex-wrap items-center gap-1">${l.kinds.map(chip).join('')}${l.colorType ? chip(l.colorType) : ''}${l.type ? chip(`タイプ: ${l.type}`) : ''}${l.itemCount > 0 ? countChip(l.itemCount) : ''}</span>
      <span class="mt-1 block text-sm text-stone-800"><span class="text-[11px] text-stone-500">電池 </span>${esc(batteryText(l) || '-')}${l.needsDriver ? ' <span class="text-[11px] text-amber-700">※要ドライバー</span>' : ''}</span>
      ${l.date || l.event ? `<span class="mt-0.5 block truncate text-[11px] text-stone-500">${esc([l.date ? dateLabel(l.date) : '', l.event].filter(Boolean).join(' ・ '))}</span>` : ''}
    </span>
  </a>
</li>`;
  };

  createListPage<PreparedLight>({
    items: lights,
    pageSize: Number(cfg.dataset.pageSize) || siteConfig.lightsPageSize,
    haystack: (l) => l.haystack,
    renderItem: itemHtml,
    groupOf: (l, sort) => (sort === 'battery' ? firstBattery(l) || '電池の指定なし' : sort === 'kind' ? firstKind(l) || '種別の指定なし' : undefined),
    searchEl: $<HTMLInputElement>('l-search'),
    sortEl: $<HTMLSelectElement>('l-sort'),
    sorts: [
      { value: 'battery', compare: (a, b) => rank(BATTERY_ORDER, firstBattery(a)) - rank(BATTERY_ORDER, firstBattery(b)) || collator.compare(firstBattery(a), firstBattery(b)) || byDateDesc(a, b) || collator.compare(a.name, b.name) },
      { value: 'kind', compare: (a, b) => rank(KIND_ORDER, firstKind(a)) - rank(KIND_ORDER, firstKind(b)) || byDateDesc(a, b) || rank(types, a.type) - rank(types, b.type) || collator.compare(a.name, b.name) },
      { value: 'new', compare: (a, b) => byDateDesc(a, b) || collator.compare(a.name, b.name) },
      { value: 'old', compare: (a, b) => (a.date || '9999').localeCompare(b.date || '9999') || collator.compare(a.name, b.name) },
      { value: 'name', compare: (a, b) => collator.compare(a.name, b.name) },
    ],
    selects: [
      { param: 'kind', el: $<HTMLSelectElement>('l-kind'), options: kinds.map((v) => ({ value: v, label: v })), test: (l, v) => l.kinds.includes(v) },
      { param: 'battery', el: $<HTMLSelectElement>('l-battery'), options: batteries.map((v) => ({ value: v, label: v })), test: (l, v) => batteryTypes(l).includes(v) },
      { param: 'color', el: $<HTMLSelectElement>('l-color'), options: colors.map((v) => ({ value: v, label: v })), test: (l, v) => l.colorType === v },
      { param: 'type', el: $<HTMLSelectElement>('l-type'), options: types.map((v) => ({ value: v, label: v })), test: (l, v) => l.type === v },
    ],
    toggles: [
      { param: 'driver', el: $<HTMLInputElement>('l-driver'), test: (l) => l.needsDriver },
      { param: 'listed', el: $<HTMLInputElement>('l-listed'), test: (l) => !l.hiddenInTable },
    ],
    facets: [],
    hidden: [
      { param: 'character', test: (l, v) => l.itemCharacters.includes(v), describe: (v) => `キャラクター: <strong>${esc(v)}</strong> の個別ライトがあるシリーズ` },
      { param: 'unit', test: (l, v) => l.itemUnits.includes(v), describe: (v) => `ユニット: <strong>${esc(v)}</strong> の個別ライトがあるシリーズ` },
      { param: 'attribute', test: (l, v) => l.itemAttributes.includes(v), describe: (v) => `属性: <strong>${esc(v)}</strong> の個別ライトがあるシリーズ` },
    ],
    bannerEl: $('l-banner'),
    countEl: $('l-count'),
    countLabel: (m, t, info) => (m === t ? `全 ${t} 件${info}` : `${m} 件ヒット(全 ${t} 件)${info}`),
    gridEl: $('l-grid'),
    emptyEl: $('l-empty'),
    pagerEl: $('l-pagination'),
    copyEl: $<HTMLButtonElement>('l-copy'),
    resetEl: $<HTMLButtonElement>('l-reset'),
  });

  // モード2: ライト選択・電池集計 + 持ち物リスト出力 (CSV / PNG / 印刷)
  const calc = initLightsCalc({
    seriesList: seriesRes.lights,
    rawItems: itemsRes.items,
    initialParams,
  });
  initLightsExport(calc);

  const tabList = $<HTMLButtonElement>('l-tab-list');
  const tabCalc = $<HTMLButtonElement>('l-tab-calc');
  const panelList = $('l-panel-list');
  const panelCalc = $('l-panel-calc');

  function setMode(mode: 'list' | 'calc', syncUrl: boolean): void {
    const isCalc = mode === 'calc';
    tabList.setAttribute('aria-selected', String(!isCalc));
    tabCalc.setAttribute('aria-selected', String(isCalc));
    panelList.classList.toggle('hidden', isCalc);
    panelCalc.classList.toggle('hidden', !isCalc);
    calc.setActive(isCalc);

    if (syncUrl) {
      const p = new URLSearchParams(location.search);
      if (isCalc) p.set('mode', 'calc');
      else {
        p.delete('mode');
        p.delete('series');
      }
      const qs = p.toString();
      history.replaceState(null, '', qs ? `${location.pathname}?${qs}` : location.pathname);
    }
  }

  tabList.addEventListener('click', () => setMode('list', true));
  tabCalc.addEventListener('click', () => setMode('calc', true));

  // createListPage が初期URLを書き換える後に初期モードを反映
  const initMode = initialParams.get('mode') === 'calc' ? 'calc' : 'list';
  const initSeries = initialParams.get('series') ?? '';
  setMode(initMode, initMode === 'calc');
  if (initMode === 'calc' && initSeries) {
    const p = new URLSearchParams(location.search);
    p.set('series', initSeries);
    history.replaceState(null, '', `${location.pathname}?${p.toString()}`);
  }
}
