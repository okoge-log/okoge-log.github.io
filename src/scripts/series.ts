import { siteConfig } from '../config/site';
import { coverOf } from '../lib/image-visibility';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { MEDIA_ORDER, type PreparedSeries, formatDate, loadSeriesClient, loadStoryMeta, prepareSeries } from '../lib/stories';
import { categoryDot, categoryStyle } from '../lib/category-color';
import { CHARACTER_CHIP_CLASS, UNIT_CHIP_CLASS, characterSearchLabel, unitSearchLabel } from '../lib/search-chip';
import { colorDotHtml } from '../lib/palette';
import { SERIES_DEFAULT_SORT, SERIES_NOTION_SORT, SERIES_SORT_KEYS, compareSeries } from '../lib/series-sort';
import { renderSeriesViewLinks } from '../lib/story-view-link';
import { thumbnailByName } from '../lib/thumbnail';
import { withBase } from '../lib/url';
import { stripLinks } from '../lib/rich-text';
import { $, collator, detailOpenAttr, esc, progressiveOptions } from './list-ui';
import { createListPage } from './list-page';
import { encodeSortParam, parseSortToken, rulesFromSortParam } from '../lib/notion-sort';
import { createNotionSortPopup } from './notion-sort-popup';
import { initListCardSize } from './list-card-size';

/** ストーリー一覧カードと同じバッジ／ユニットチップ */
const BADGE = 'inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] leading-none text-stone-700';
/** メディア用の枠付き表示 (ストーリーカードと同じ。カテゴリ色は付けない) */
const MEDIA_BADGE = 'inline-flex items-center rounded border border-stone-300 bg-white px-1.5 py-0.5 text-[10px] leading-none text-stone-700';
const UNIT_CHIP =
  'inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-stone-300 bg-white px-2 py-0.5 text-[10px] leading-none text-stone-600';

export async function initSeries(): Promise<void> {
  initListCardSize($('r-grid'), document.querySelector<HTMLElement>('[data-list-card-size]'));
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
  const facesHtml = (names: string[]): string => {
    const faces = names
      .slice(0, 8)
      .map((n) => {
        const src = thumbnailByName(n);
        return src
          ? `<img src="${esc(src)}" alt="${esc(n)}" title="${esc(n)}" width="28" height="28" loading="lazy" decoding="async" class="h-7 w-7 rounded-full border-2 border-white bg-stone-100 object-cover" />`
          : `<span class="inline-flex h-7 min-w-7 items-center justify-center rounded-full border-2 border-white bg-stone-200 px-1 text-[10px]" title="${esc(n)}">${esc(n.slice(0, 1))}</span>`;
      })
      .join('');
    const more = names.length > 8 ? `<span class="pl-2 text-[11px] text-stone-500">+${names.length - 8}</span>` : '';
    return faces ? `<span class="mt-3 flex items-center -space-x-1.5">${faces}${more}</span>` : '';
  };

  const cardHtml = (s: PreparedSeries): string => {
    const media = s.media.map((m) => `<span class="${MEDIA_BADGE}">${esc(m)}</span>`).join('');
    const catBadges = s.categories
      .map((c) => `<span class="${BADGE}" style="${esc(categoryStyle(c))}">${esc(c)}</span>`)
      .join('');
    const date = s.date ? `<span>${esc(formatDate(s.date))}</span>` : '';
    const mediaRow = [media, date].filter(Boolean).join('');
    const text = stripLinks(s.text).replace(/\s+/g, ' ').trim();
    const unitBadges = s.units
      .slice(0, 6)
      .map(
        (u) =>
          `<span class="${UNIT_CHIP}">${colorDotHtml(u, unitColor.get(u) ?? '', 'mr-1 inline-block h-2.5 w-2.5 shrink-0 rounded-full border')}${esc(u)}</span>`,
      )
      .join('');
    const unitMore = s.units.length > 6 ? `<span class="text-[11px] text-stone-500">+${s.units.length - 6}</span>` : '';
    const detailHref = withBase(`/series/${encodeURIComponent(s.id)}/`);
    const cover = coverOf({ db: 'series', id: s.id, publicImages: s.publicImages })?.url ?? '';
    const coverHtml = cover
      ? `<span class="mb-2 flex max-h-28 items-center justify-center overflow-hidden rounded-lg bg-stone-100"><img src="${esc(cover)}" alt="" loading="lazy" decoding="async" data-img-fallback class="max-h-28 w-full object-contain" /></span>`
      : '';
    // 項目順: 画像 → タイトル → メディア(枠付き) → カテゴリ(改行) → あらすじ → キャラクター → ユニット → アーカイブ
    return `<li class="card group flex h-full flex-col transition hover:border-accent-300 hover:shadow">
  <a href="${esc(detailHref)}" ${detailOpenAttr(s.name)} class="block flex-1 p-3 no-underline">
    ${coverHtml}
    <span class="flex items-start gap-1.5 font-bold leading-snug text-stone-900 group-hover:text-accent-800"><span class="min-w-0">${esc(s.name)}</span></span>
    ${mediaRow ? `<span class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-stone-500">${mediaRow}</span>` : ''}
    ${catBadges ? `<span class="mt-1 flex flex-wrap gap-1">${catBadges}</span>` : ''}
    ${text ? `<span class="mt-2 line-clamp-4 block whitespace-pre-line text-xs leading-relaxed text-stone-600">${esc(text)}</span>` : ''}
    ${facesHtml(s.characters)}
    ${unitBadges ? `<span class="mt-2 flex min-w-0 flex-wrap items-center gap-1">${unitBadges}${unitMore}</span>` : ''}
  </a>
  ${renderSeriesViewLinks(s, detailHref)}
</li>`;
  };

  const initialRules = rulesFromSortParam(new URLSearchParams(location.search).get('sort'), SERIES_SORT_KEYS, SERIES_NOTION_SORT);
  const initialSort = encodeSortParam(initialRules, SERIES_NOTION_SORT) || SERIES_DEFAULT_SORT;

  const page = createListPage<PreparedSeries>({
    items: series,
    haystack: (s) => s.haystack,
    renderItem: cardHtml,
    searchEl: $<HTMLInputElement>('r-search'),
    sorts: [{ value: SERIES_DEFAULT_SORT, compare: (a, b) => compareSeries(a, b, SERIES_NOTION_SORT) }],
    customSort: {
      parse: (value) => {
        const rules = parseSortToken(value, SERIES_SORT_KEYS);
        if (!rules) return null;
        return (a, b) => compareSeries(a, b, rules);
      },
    },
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
      // 表示順: キャラクター → ユニット → 媒体 → カテゴリ
      { param: 'character', el: $('r-characters'), values: charNames, get: (s) => s.characters, mode: 'all', chipClass: CHARACTER_CHIP_CLASS, label: characterSearchLabel },
      {
        param: 'unit',
        el: $('r-units'),
        values: unitNames,
        get: (s) => s.units,
        chipClass: UNIT_CHIP_CLASS,
        label: unitSearchLabel,
      },
      { param: 'media', el: $('r-medias'), values: medias, get: (s) => s.media },
      { param: 'category', el: $('r-categories'), values: categories, get: (s) => s.categories, label: (n) => `${categoryDot(n)}${esc(n)}` },
    ],
    countEl: $('r-count'),
    countLabel: (m, t) => (m === t ? `全 ${t} シリーズ` : `${m} シリーズヒット(全 ${t} 件)`),
    gridEl: $('r-grid'),
    emptyEl: $('r-empty'),
    bannerEl: $('r-banner'),
    summaryEl: $('r-summary'),
    progressive: progressiveOptions('r', Number($('r-config').dataset.pageSize) || siteConfig.seriesPageSize, { unit: 'シリーズ' }),
    copyEl: $<HTMLButtonElement>('r-copy'),
    resetEl: $('r-reset'),
  });

  const sortPopup = createNotionSortPopup({
    button: $<HTMLButtonElement>('r-sort-btn'),
    anchor: $('r-sort-wrap'),
    keys: SERIES_SORT_KEYS,
    defaultRules: SERIES_NOTION_SORT,
    initialRules,
    onChange: (rules) => {
      page.setSort(encodeSortParam(rules, SERIES_NOTION_SORT) || SERIES_DEFAULT_SORT);
    },
  });
  // createListPage が URL から既に sort を読んでいるので、非既定時だけ揃える
  if (initialSort !== SERIES_DEFAULT_SORT) page.setSort(initialSort);
  $('r-reset').addEventListener('click', () => sortPopup.setRules(SERIES_NOTION_SORT.map((r) => ({ ...r }))));
}
