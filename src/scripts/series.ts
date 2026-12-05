import { siteConfig } from '../config/site';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { MEDIA_ORDER, type PreparedSeries, loadSeriesClient, loadStoryMeta, prepareSeries } from '../lib/stories';
import { categoryDot, colorDot, colorStyle } from '../lib/category-color';
import { categoryClass } from '../lib/notion-colors';
import {
  formatSeriesGalleryDate,
  seriesCardUrl,
  seriesCardUrlLabel,
  seriesMediaColor,
} from '../lib/series-view';
import { thumbnailByName } from '../lib/thumbnail';
import { withBase } from '../lib/url';
import { stripLinks } from '../lib/rich-text';
import { $, collator, esc, progressiveOptions } from './list-ui';
import { createListPage } from './list-page';

const BADGE = 'inline-flex shrink-0 items-center whitespace-nowrap rounded border-0 px-1.5 py-0.5 text-[11px] leading-none';
/** ストーリー/漫画詳細 (EntryRelationFields) と同じ: 白チップ + Notion 色ドット */
const UNIT_CHIP =
  'inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-stone-300 bg-white px-2 py-0.5 text-[10px] leading-none text-stone-600';
const TITLE_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" class="mt-0.5 h-4 w-4 shrink-0 text-stone-500" aria-hidden="true"><path d="M5 2.75A.75.75 0 0 1 5.75 2h6.19a.75.75 0 0 1 .53.22l2.31 2.31a.75.75 0 0 1 .22.53V17.25a.75.75 0 0 1-.75.75H5.75a.75.75 0 0 1-.75-.75V2.75Zm7 .75v1.69c0 .192.168.1.4.56h1.69L12 3.5Z"/></svg>`;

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
  const unitColor = new Map(units.map((u) => [u.name, u.color]));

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
    return src ? `<img src="${esc(src)}" alt="" width="20" height="20" loading="lazy" class="mr-1 h-5 w-5 rounded bg-white object-cover" />` : '';
  };

  const byDate = (dir: 1 | -1) => (a: PreparedSeries, b: PreparedSeries) =>
    dir * (a.date || '9999').localeCompare(b.date || '9999') || dir * (a.order - b.order);

  const cardHtml = (s: PreparedSeries): string => {
    const faces = s.characters
      .slice(0, 6)
      .map((n) => {
        const src = thumbnailByName(n);
        return src
          ? `<img src="${esc(src)}" alt="${esc(n)}" title="${esc(n)}" width="20" height="20" loading="lazy" decoding="async" class="h-5 w-5 rounded bg-stone-100 object-cover" />`
          : `<span class="inline-flex h-5 min-w-5 items-center justify-center rounded bg-stone-200 px-0.5 text-[9px] text-stone-600" title="${esc(n)}">${esc(n.slice(0, 1))}</span>`;
      })
      .join('');
    const more = s.characters.length > 6 ? `<span class="pl-1 text-[11px] text-stone-500">+${s.characters.length - 6}</span>` : '';
    const text = stripLinks(s.text).replace(/\s+/g, ' ').trim();
    const mediaBadges = s.media
      .map((m) => {
        const style = colorStyle(seriesMediaColor(m));
        const cls = style ? BADGE : `${BADGE} border border-stone-300 bg-stone-100 text-stone-700`;
        return `<span class="${cls}"${style ? ` style="${esc(style)}"` : ''}>${esc(m)}</span>`;
      })
      .join('');
    const unitBadges = s.units
      .slice(0, 4)
      .map(
        (u) =>
          `<span class="${UNIT_CHIP}"><span aria-hidden="true" class="mr-1 inline-block h-2.5 w-2.5 shrink-0 rounded-full border ${categoryClass(unitColor.get(u))}"></span>${esc(u)}</span>`,
      )
      .join('');
    const unitMore = s.units.length > 4 ? `<span class="text-[11px] text-stone-500">+${s.units.length - 4}</span>` : '';
    const date = formatSeriesGalleryDate(s.date);
    const url = seriesCardUrl(s);
    const urlLabel = url ? seriesCardUrlLabel(url) : null;
    return `<li>
  <a href="${esc(withBase(`/series/${encodeURIComponent(s.id)}/`))}" class="card group flex h-full flex-col overflow-hidden no-underline transition hover:border-accent-300 hover:shadow">
    <span class="flex items-start gap-1.5 px-2.5 pb-1 pt-2.5 text-[13px] font-medium leading-snug text-stone-800 group-hover:text-accent-800">${TITLE_ICON}<span class="min-w-0 line-clamp-3">${esc(s.name)}</span></span>
    <span class="flex min-w-0 flex-1 flex-col gap-1.5 px-2.5 pb-2.5">
      ${mediaBadges ? `<span class="flex flex-wrap gap-1">${mediaBadges}</span>` : ''}
      ${faces ? `<span class="flex items-center gap-0.5 overflow-hidden">${faces}${more}</span>` : ''}
      ${text ? `<span class="block min-w-0 truncate text-[12px] leading-snug text-stone-700">${esc(text)}</span>` : ''}
      ${date ? `<span class="block text-[12px] leading-snug text-stone-700">${esc(date)}</span>` : ''}
      ${
        urlLabel
          ? `<span class="block min-w-0 truncate text-[12px] leading-snug text-stone-700 underline decoration-stone-300 underline-offset-2"><span>${esc(urlLabel.host)}</span>${urlLabel.rest ? `<span class="text-stone-400">${esc(urlLabel.rest)}</span>` : ''}</span>`
          : ''
      }
      ${unitBadges ? `<span class="flex min-w-0 items-center gap-1 overflow-hidden">${unitBadges}${unitMore}</span>` : ''}
    </span>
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
      { value: 'old', compare: byDate(1) },
      { value: 'new', compare: byDate(-1) },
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
      {
        param: 'media',
        el: $('r-medias'),
        values: medias,
        get: (s) => s.media,
        label: (n) => `${colorDot(seriesMediaColor(n))}${esc(n)}`,
      },
      { param: 'category', el: $('r-categories'), values: categories, get: (s) => s.categories, label: (n) => `${categoryDot(n)}${esc(n)}` },
      { param: 'character', el: $('r-characters'), values: charNames, get: (s) => s.characters, mode: 'all', label: (n) => `${charIcon(n)}${esc(n)}` },
      {
        param: 'unit',
        el: $('r-units'),
        values: unitNames,
        get: (s) => s.units,
        label: (n) =>
          `<span aria-hidden="true" class="mr-1 inline-block h-2.5 w-2.5 rounded-full border ${categoryClass(unitColor.get(n))}"></span>${esc(n)}`,
      },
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
