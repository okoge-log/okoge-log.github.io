import { siteConfig } from '../config/site';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { MEDIA_ORDER, type PreparedSeries, formatDate, loadSeriesClient, loadStoryMeta, prepareSeries } from '../lib/stories';
import { categoryDot, categoryStyle } from '../lib/category-color';
import { thumbnailByName } from '../lib/thumbnail';
import { withBase } from '../lib/url';
import { stripLinks } from '../lib/rich-text';
import { $, collator, esc, progressiveOptions } from './list-ui';
import { createListPage } from './list-page';

export async function initSeries(): Promise<void> {
  const [{ series: entries, error: rErr }, { characters, error: cErr }, { units }] = await Promise.all([
    loadSeriesClient(),
    loadCharactersClient(),
    loadUnitsClient(),
  ]);
  const error = rErr || cErr;
  const errorEl = $('r-error');
  if (error) {
    errorEl.textContent = error;
    errorEl.classList.remove('hidden');
  }
  const series = prepareSeries(entries);
  const meta = loadStoryMeta();

  const flat = (get: (s: PreparedSeries) => string[]) => new Set(series.flatMap(get));
  const mediaSet = flat((s) => s.media);
  const medias = [...MEDIA_ORDER.filter((m) => mediaSet.has(m)), ...[...mediaSet].filter((m) => !MEDIA_ORDER.includes(m)).sort(collator.compare)];
  const catSet = flat((s) => s.categories);
  const categories = [
    ...meta.categories.map((c) => c.name).filter((n) => catSet.has(n)),
    ...[...catSet].filter((n) => !meta.categories.some((c) => c.name === n)).sort(collator.compare),
  ];
  const charSet = flat((s) => s.characters);
  const charNames = [...characters.map((c) => c.name).filter((n) => charSet.has(n)), ...[...charSet].filter((n) => !characters.some((c) => c.name === n)).sort(collator.compare)];
  const unitSet = flat((s) => s.units);
  const unitNames = [...units.map((u) => u.name).filter((n) => unitSet.has(n)), ...[...unitSet].filter((n) => !units.some((u) => u.name === n)).sort(collator.compare)];
  const years = [...new Set(series.map((s) => s.year).filter(Boolean))].sort().reverse();
  const charIcon = (n: string) => {
    const src = thumbnailByName(n);
    return src ? `<img src="${esc(src)}" alt="" width="20" height="20" loading="lazy" class="mr-1 h-5 w-5 rounded-full bg-white object-cover" />` : '';
  };

  const byDate = (dir: 1 | -1) => (a: PreparedSeries, b: PreparedSeries) =>
    dir * (a.date || '9999').localeCompare(b.date || '9999') || dir * (a.order - b.order);

  const cardHtml = (s: PreparedSeries): string => {
    const faces = s.characters
      .slice(0, 8)
      .map((n) => {
        const src = thumbnailByName(n);
        return src
          ? `<img src="${esc(src)}" alt="${esc(n)}" title="${esc(n)}" width="28" height="28" loading="lazy" decoding="async" class="h-7 w-7 rounded-full border-2 border-white bg-stone-100 object-cover" />`
          : '';
      })
      .join('');
    const more = s.characters.length > 8 ? `<span class="pl-2 text-[11px] text-stone-500">+${s.characters.length - 8}</span>` : '';
    const text = stripLinks(s.text).replace(/\s+/g, ' ');
    const badges = [...s.media, ...s.categories]
      .map((c) => `<span class="inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] leading-none text-stone-700" style="${esc(categoryStyle(c))}">${esc(c)}</span>`)
      .join('');
    return `<li>
  <a href="${esc(withBase(`/series/${encodeURIComponent(s.id)}/`))}" class="card group block h-full p-4 no-underline transition hover:border-accent-300 hover:shadow">
    <span class="flex items-center justify-between gap-2 text-[11px] text-stone-500"><span>${esc(s.date ? formatDate(s.date) : '日付不明')}</span><span>ストーリー ${s.storyCount} 件</span></span>
    <span class="mt-1 block font-bold leading-snug text-stone-900 group-hover:text-accent-800">${esc(s.name)}</span>
    <span class="mt-1.5 flex flex-wrap gap-1">${badges}</span>
    ${text ? `<span class="mt-2 line-clamp-2 block text-xs leading-relaxed text-stone-600">${esc(text)}</span>` : ''}
    ${faces ? `<span class="mt-3 flex items-center -space-x-1.5">${faces}${more}</span>` : ''}
  </a>
</li>`;
  };

  createListPage<PreparedSeries>({
    items: series,
    haystack: (s) => s.haystack,
    renderItem: cardHtml,
    searchEl: $<HTMLInputElement>('r-search'),
    sortEl: $<HTMLSelectElement>('r-sort'),
    sorts: [
      { value: 'new', compare: byDate(-1) },
      { value: 'old', compare: byDate(1) },
      { value: 'name', compare: (a, b) => collator.compare(a.name, b.name) || byDate(1)(a, b) },
      { value: 'count', compare: (a, b) => b.storyCount - a.storyCount || byDate(-1)(a, b) },
    ],
    selects: [
      {
        param: 'year',
        el: $<HTMLSelectElement>('r-year'),
        options: years.map((y) => ({ value: y, label: `${y}年` })),
        test: (s, v) => s.year === v,
      },
    ],
    toggles: [{ param: 'withStories', el: $<HTMLInputElement>('r-with-stories'), test: (s) => s.storyCount > 0 }],
    facets: [
      { param: 'media', el: $('r-medias'), values: medias, get: (s) => s.media },
      { param: 'category', el: $('r-categories'), values: categories, get: (s) => s.categories, label: (n) => `${categoryDot(n)}${esc(n)}` },
      { param: 'character', el: $('r-characters'), values: charNames, get: (s) => s.characters, mode: 'all', label: (n) => `${charIcon(n)}${esc(n)}` },
      { param: 'unit', el: $('r-units'), values: unitNames, get: (s) => s.units },
    ],
    countEl: $('r-count'),
    countLabel: (m, t) => (m === t ? `全 ${t} シリーズ` : `${m} シリーズヒット(全 ${t} 件)`),
    gridEl: $('r-grid'),
    emptyEl: $('r-empty'),
    progressive: progressiveOptions('r', Number($('r-config').dataset.pageSize) || siteConfig.seriesPageSize, { unit: 'シリーズ' }),
    copyEl: $<HTMLButtonElement>('r-copy'),
    resetEl: $('r-reset'),
  });
}
