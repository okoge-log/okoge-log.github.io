import { siteConfig } from '../config/site';
import { type PreparedLight, batteryText, batteryTypes, dateLabel, loadLightsClient, prepareLights } from '../lib/lights';
import { resolveImageUrl } from '../lib/image';
import { withBase } from '../lib/url';
import { createListPage } from './list-page';
import { $, collator, esc } from './list-ui';

const KIND_ORDER = ['コンサートライト', 'リングライト', 'バングルライト', 'マルチカラーライト'];
const BATTERY_ORDER = ['LR44', 'CR2032', 'CR2016', 'CR1632', 'CR1616', 'CR1220'];

export async function initLights(): Promise<void> {
  const version = $('l-config').dataset.version ?? '';
  const { lights: entries, error } = await loadLightsClient(version);
  if (error) {
    const el = $('l-error');
    el.textContent = error;
    el.classList.remove('hidden');
  }
  const lights = prepareLights(entries);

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
      <span class="mt-1 flex flex-wrap items-center gap-1">${l.kinds.map(chip).join('')}${l.colorType ? chip(l.colorType) : ''}${l.type ? chip(`タイプ: ${l.type}`) : ''}</span>
      <span class="mt-1 block text-sm text-stone-800"><span class="text-[11px] text-stone-500">電池 </span>${esc(batteryText(l) || '-')}${l.needsDriver ? ' <span class="text-[11px] text-amber-700">※要ドライバー</span>' : ''}</span>
      ${l.date || l.event ? `<span class="mt-0.5 block truncate text-[11px] text-stone-500">${esc([l.date ? dateLabel(l.date) : '', l.event].filter(Boolean).join(' ・ '))}</span>` : ''}
    </span>
  </a>
</li>`;
  };

  createListPage<PreparedLight>({
    items: lights,
    pageSize: Number($('l-config').dataset.pageSize) || siteConfig.lightsPageSize,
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
    hidden: [],
    countEl: $('l-count'),
    countLabel: (m, t, info) => (m === t ? `全 ${t} 件${info}` : `${m} 件ヒット(全 ${t} 件)${info}`),
    gridEl: $('l-grid'),
    emptyEl: $('l-empty'),
    pagerEl: $('l-pagination'),
    copyEl: $<HTMLButtonElement>('l-copy'),
    resetEl: $('l-reset'),
  });
}
