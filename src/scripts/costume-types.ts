import { siteConfig } from '../config/site';
import { loadCharactersClient } from '../lib/characters';
import { type PreparedCostumeType, loadCostumeTypesClient, loadCostumesClient, prepareCostumeTypes } from '../lib/costumes';
import { renderWikiViewLinks } from '../lib/story-view-link';
import { thumbnailByName } from '../lib/thumbnail';
import { withBase } from '../lib/url';
import { $, collator, esc, progressiveOptions } from './list-ui';
import { createListPage } from './list-page';

export async function initCostumeTypes(): Promise<void> {
  const version = $('t-config').dataset.version ?? '';
  const [{ types: entries, error: tErr }, { costumes, error: cErr }, { characters }] = await Promise.all([
    loadCostumeTypesClient(version),
    loadCostumesClient(version),
    loadCharactersClient(),
  ]);
  const error = tErr || cErr;
  if (error) {
    const el = $('t-error');
    el.textContent = error;
    el.classList.remove('hidden');
  }
  const types = prepareCostumeTypes(entries);
  const countByType = new Map<string, number>();
  for (const c of costumes) countByType.set(c.typeId, (countByType.get(c.typeId) ?? 0) + 1);

  const flat = (get: (t: PreparedCostumeType) => string[]) => new Set(types.flatMap(get));
  const order = (names: Set<string>, preferred: string[]) => [
    ...preferred.filter((n) => names.has(n)),
    ...[...names].filter((n) => !preferred.includes(n)).sort(collator.compare),
  ];
  const tags = order(flat((t) => t.tags), []);
  const medias = order(flat((t) => t.media), ['モバエム', 'エムステ', 'サイスタ', 'ポプマス', 'ポータル']);
  const charNames = order(flat((t) => t.characters), characters.map((c) => c.name));
  const years = [...new Set(types.map((t) => t.year).filter(Boolean))].sort().reverse();
  const charIcon = (n: string) => {
    const src = thumbnailByName(n);
    return src ? `<img src="${esc(src)}" alt="" width="20" height="20" loading="lazy" class="mr-1 h-5 w-5 rounded-full bg-white object-cover" />` : '';
  };

  const cardHtml = (t: PreparedCostumeType): string => {
    const n = countByType.get(t.id) ?? 0;
    const badges = [...t.tags, ...(t.gameLimited ? ['ゲーム限定'] : [])]
      .map((k) => `<span class="inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] leading-none text-stone-700">${esc(k)}</span>`)
      .join('');
    const text = (t.summary || t.description).replace(/\s+/g, ' ');
    const faces = t.characters.length > 0 && t.characters.length <= 8
      ? t.characters.map((c) => (thumbnailByName(c) ? `<img src="${esc(thumbnailByName(c))}" alt="${esc(c)}" title="${esc(c)}" width="28" height="28" loading="lazy" class="h-7 w-7 rounded-full border-2 border-white bg-stone-100 object-cover" />` : '')).join('')
      : t.characters.length > 8 ? `<span class="text-[11px] text-stone-500">${t.characters.length}人</span>` : '';
    const detailHref = withBase(`/costume-types/${encodeURIComponent(t.id)}/`);
    return `<li class="card group flex h-full flex-col transition hover:border-accent-300 hover:shadow">
  <a href="${esc(detailHref)}" class="block flex-1 p-4 no-underline">
    <span class="flex items-center justify-between gap-2 text-[11px] text-stone-500"><span>${esc(t.date ? t.date.slice(0, 7).replace('-', '年') + '月' : '初出不明')}</span><span>立ち絵 ${n} 件</span></span>
    <span class="mt-1 block font-bold leading-snug text-stone-900 group-hover:text-accent-800">${esc(t.name)}</span>
    <span class="mt-1.5 flex flex-wrap gap-1">${badges}</span>
    ${text ? `<span class="mt-2 line-clamp-2 block text-xs leading-relaxed text-stone-600">${esc(text)}</span>` : ''}
    ${faces ? `<span class="mt-3 flex items-center -space-x-1.5">${faces}</span>` : ''}
  </a>
  ${renderWikiViewLinks(t.wikiUrl, detailHref)}
</li>`;
  };
  const byDate = (dir: 1 | -1) => (a: PreparedCostumeType, b: PreparedCostumeType) =>
    dir * (a.date || '0000').localeCompare(b.date || '0000') || a.order - b.order;

  createListPage<PreparedCostumeType>({
    items: types,
    haystack: (t) => t.haystack,
    renderItem: cardHtml,
    searchEl: $<HTMLInputElement>('t-search'),
    sortEl: $<HTMLSelectElement>('t-sort'),
    sorts: [
      { value: 'new', compare: byDate(-1) },
      { value: 'old', compare: byDate(1) },
      { value: 'name', compare: (a, b) => collator.compare(a.name, b.name) },
      { value: 'order', compare: (a, b) => a.order - b.order || collator.compare(a.name, b.name) },
    ],
    selects: [{ param: 'year', el: $<HTMLSelectElement>('t-year'), options: years.map((y) => ({ value: y, label: `${y}年` })), test: (t, v) => t.year === v }],
    toggles: [{ param: 'limited', el: $<HTMLInputElement>('t-limited'), test: (t) => t.gameLimited }],
    facets: [
      { param: 'tag', el: $('t-tags'), values: tags, get: (t) => t.tags },
      { param: 'media', el: $('t-medias'), values: medias, get: (t) => t.media },
      { param: 'character', el: $('t-characters'), values: charNames, get: (t) => t.characters, mode: 'all', label: (n) => `${charIcon(n)}${esc(n)}` },
    ],
    bannerEl: $('t-banner'),
    countEl: $('t-count'),
    countLabel: (m, t) => (m === t ? `全 ${t} 種類` : `${m} 種類ヒット(全 ${t} 件)`),
    gridEl: $('t-grid'),
    emptyEl: $('t-empty'),
    progressive: progressiveOptions('t', Number($('t-config').dataset.pageSize) || siteConfig.costumeTypesPageSize, { unit: '種類' }),
    copyEl: $<HTMLButtonElement>('t-copy'),
    resetEl: $('t-reset'),
  });
}
