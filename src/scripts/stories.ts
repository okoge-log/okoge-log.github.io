import { siteConfig } from '../config/site';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { MEDIA_ORDER, type PreparedStory, formatDate, loadSeriesClient, loadStoriesClient, loadStoryMeta, mediaLabel, prepareStories } from '../lib/stories';
import { renderViewLinks } from '../lib/story-view-link';
import { compareStoriesNewest, compareStoriesOldest } from '../lib/story-sort';
import { categoryStyle } from '../lib/category-color';
import { thumbnailByName } from '../lib/thumbnail';
import { withBase } from '../lib/url';
import { normalizeXPostUrl } from '../lib/x-post';
import { stripLinks } from '../lib/rich-text';
import { $, collator, esc } from './list-ui';
import { createListPage } from './list-page';

const NONE = '__none';
const BADGE = 'inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] leading-none text-stone-700';

export async function initStories(): Promise<void> {
  // シリーズ全件は ?series= の条件バナーに名前を出すときだけ必要なので、必要なときだけ取得する
  const needSeries = new URLSearchParams(location.search).has('series');
  const [{ stories: entries, error: sErr }, { series, error: rErr }, { characters, error: cErr }, { units }] = await Promise.all([
    loadStoriesClient(),
    needSeries ? loadSeriesClient() : Promise.resolve({ series: [], error: undefined }),
    loadCharactersClient(),
    loadUnitsClient(),
  ]);
  const error = sErr || rErr || cErr;
  const errorEl = $('s-error');
  if (error) {
    errorEl.textContent = error;
    errorEl.classList.remove('hidden');
  }
  const stories = prepareStories(entries);
  const meta = loadStoryMeta();
  const seriesById = new Map(series.map((s) => [s.id, s]));

  const present = <K extends keyof PreparedStory>(key: K) =>
    new Set(stories.flatMap((s) => (Array.isArray(s[key]) ? (s[key] as string[]) : [s[key] as string])));
  const categories = [
    ...meta.categories.map((c) => c.name).filter((n) => present('categories').has(n)),
    ...[...present('categories')].filter((n) => n && !meta.categories.some((c) => c.name === n)).sort(collator.compare),
  ];
  const paidTypes = [...present('paidTypes')].filter(Boolean).sort(collator.compare);
  const charNames = [
    ...characters.map((c) => c.name).filter((n) => present('characters').has(n)),
    ...[...present('characters')].filter((n) => !characters.some((c) => c.name === n)).sort(collator.compare),
  ];
  const unitNames = [
    ...units.map((u) => u.name).filter((n) => present('units').has(n)),
    ...[...present('units')].filter((n) => !units.some((u) => u.name === n)).sort(collator.compare),
  ];
  const years = [...new Set(stories.map((s) => s.year).filter(Boolean))].sort().reverse();
  const medias = [...MEDIA_ORDER.filter((m) => present('media').has(m)), ...[...present('media')].filter((m) => m && !MEDIA_ORDER.includes(m))];
  const hasNoMedia = stories.some((s) => !s.media);

  const cardHtml = (s: PreparedStory): string => {
    const cats = s.categories.map((c) => `<span class="${BADGE}" style="${esc(categoryStyle(c))}">${esc(c)}</span>`).join('');
    const faces = s.characters
      .slice(0, 8)
      .map((n) => {
        const src = thumbnailByName(n);
        return src
          ? `<img src="${esc(src)}" alt="${esc(n)}" title="${esc(n)}" width="28" height="28" loading="lazy" decoding="async" class="h-7 w-7 rounded-full border-2 border-white bg-stone-100 object-cover" />`
          : `<span class="inline-flex h-7 min-w-7 items-center justify-center rounded-full border-2 border-white bg-stone-200 px-1 text-[10px]" title="${esc(n)}">${esc(n.slice(0, 1))}</span>`;
      })
      .join('');
    const more = s.characters.length > 8 ? `<span class="pl-2 text-[11px] text-stone-500">+${s.characters.length - 8}</span>` : '';
    const ep = s.isEpisode ? '<span class="rounded bg-accent-50 px-1.5 py-0.5 text-[10px] text-accent-800">個別エピソード</span>' : '';
    const synopsis = stripLinks(s.synopsis).replace(/\s+/g, ' ');
    const detailHref = withBase(`/stories/${encodeURIComponent(s.id)}/`);
    const xPostUrl = normalizeXPostUrl(s.xPostUrl);
    const xPostRow = xPostUrl
      ? `<div class="border-t border-stone-100 px-4 py-2 text-[11px]"><a href="${esc(xPostUrl)}" target="_blank" rel="noopener noreferrer" class="font-medium text-stone-700">X の公式告知<span aria-hidden="true"> ↗</span><span class="sr-only">(別タブで開きます)</span></a></div>`
      : '';
    return `<li class="card group flex h-full flex-col transition hover:border-accent-300 hover:shadow">
  <a href="${esc(detailHref)}" class="block flex-1 p-4 no-underline">
    <span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-stone-500"><span>${esc(s.date ? formatDate(s.date) : '日付不明')}</span>${s.media ? `<span>${esc(mediaLabel(s.media))}</span>` : ''}${ep}</span>
    <span class="mt-1 block font-bold leading-snug text-stone-900 group-hover:text-accent-800">${esc(s.name)}${s.episodeNo !== null && s.isEpisode ? `<span class="ml-1 text-xs font-normal text-stone-500">第${s.episodeNo}話</span>` : ''}</span>
    <span class="mt-1.5 flex flex-wrap gap-1">${cats}</span>
    ${synopsis ? `<span class="mt-2 line-clamp-2 block text-xs leading-relaxed text-stone-600">${esc(synopsis)}</span>` : ''}
    ${faces ? `<span class="mt-3 flex items-center -space-x-1.5">${faces}${more}</span>` : ''}
  </a>
  ${renderViewLinks(s, detailHref)}${xPostRow}
</li>`;
  };

  createListPage<PreparedStory>({
    items: stories,
    pageSize: Number($('s-config').dataset.pageSize) || siteConfig.storiesPageSize,
    haystack: (s) => s.haystack,
    renderItem: cardHtml,
    searchEl: $<HTMLInputElement>('s-search'),
    sortEl: $<HTMLSelectElement>('s-sort'),
    sorts: [
      { value: 'new', compare: compareStoriesNewest },
      { value: 'old', compare: compareStoriesOldest },
      { value: 'name', compare: (a, b) => collator.compare(a.name, b.name) || compareStoriesNewest(a, b) },
    ],
    selects: [
      {
        param: 'kind',
        el: $<HTMLSelectElement>('s-kind'),
        options: [
          { value: 'main', label: 'ストーリー(個別エピソードを除く)' },
          { value: 'episode', label: '個別エピソードのみ' },
          { value: 'all', label: 'すべて' },
        ],
        defaultValue: 'main',
        test: (s, v) => (v === 'main' ? !s.isEpisode : v === 'episode' ? s.isEpisode : true),
      },
      {
        param: 'media',
        el: $<HTMLSelectElement>('s-media'),
        options: [...medias.map((m) => ({ value: m, label: m })), ...(hasNoMedia ? [{ value: NONE, label: '媒体未指定' }] : [])],
        test: (s, v) => (v === NONE ? !s.media : s.media === v),
      },
      {
        param: 'year',
        el: $<HTMLSelectElement>('s-year'),
        options: years.map((y) => ({ value: y, label: `${y}年` })),
        test: (s, v) => s.year === v,
      },
    ],
    facets: [
      { param: 'category', el: $('s-categories'), values: categories, get: (s) => s.categories, title: 'カテゴリ', showCount: false },
      { param: 'paid', el: $('s-paid'), values: paidTypes, get: (s) => s.paidTypes, title: '有償/無償', showCount: false },
      { param: 'character', el: $('s-characters'), values: charNames, get: (s) => s.characters, mode: 'all', title: 'キャラクター', showCount: false },
      { param: 'unit', el: $('s-units'), values: unitNames, get: (s) => s.units, title: 'ユニット', showCount: false },
    ],
    hidden: [
      {
        param: 'series',
        test: (s, id) => s.seriesIds.includes(id),
        describe: (id) => `シリーズ: ${esc(seriesById.get(id)?.name ?? id)}`,
      },
    ],
    bannerEl: $('s-banner'),
    summaryEl: $('s-summary'),
    countEl: $('s-count'),
    countLabel: (m, t, info) => (m === t ? `全 ${t} 件${info}` : `${m} 件ヒット(全 ${t} 件)${info}`),
    gridEl: $('s-grid'),
    emptyEl: $('s-empty'),
    pagerEl: $('s-pagination'),
    copyEl: $<HTMLButtonElement>('s-copy'),
    resetEl: $('s-reset'),
  });
}
