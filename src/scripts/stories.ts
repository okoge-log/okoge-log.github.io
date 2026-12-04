import { siteConfig } from '../config/site';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { MEDIA_ORDER, type PreparedStory, formatDate, loadSeriesClient, loadStoriesClient, prepareStories } from '../lib/stories';
import { renderViewLinks } from '../lib/story-view-link';
import { compareStoriesNewest, compareStoriesOldest } from '../lib/story-sort';
import { categoryStyle, colorDot } from '../lib/category-color';
import { detailColor, detailLabels, detailLabelOf, detailsOf, majorColor, majorNames, majorsOf } from '../lib/story-categories';
import { YES_NO_OPTIONS, cardSynopsis, hasArchive, hasStill, matchYesNo, relatedLabel, searchText, seriesSearchWords, sortPaidTypes } from '../lib/story-search';
import { pickCount } from '../lib/progressive-list';
import { initStoryOpener } from './story-open';
import { categoryClass } from '../lib/notion-colors';
import { thumbnailByName } from '../lib/thumbnail';
import { withBase } from '../lib/url';
import { normalizeXPostUrl } from '../lib/x-post';
import { stripLinks } from '../lib/rich-text';
import { $, collator, esc } from './list-ui';
import { createListPage } from './list-page';

const NONE = '__none';
const BADGE = 'inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] leading-none text-stone-700';

export async function initStories(): Promise<void> {
  const [{ stories: entries, error: sErr }, { series, error: rErr }, { characters, error: cErr }, { units }] = await Promise.all([
    loadStoriesClient(),
    loadSeriesClient(),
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
  const seriesById = new Map(series.map((s) => [s.id, s]));

  const present = <K extends keyof PreparedStory>(key: K) =>
    new Set(stories.flatMap((s) => (Array.isArray(s[key]) ? (s[key] as string[]) : [s[key] as string])));
  const majors = majorNames.filter((n) => stories.some((st) => majorsOf(st.categories).includes(n)));
  const details = [
    ...detailLabels.filter((n) => stories.some((st) => detailsOf(st.categories).includes(n))),
    ...[...new Set(stories.flatMap((st) => detailsOf(st.categories)))].filter((n) => !detailLabels.includes(n)).sort(collator.compare),
  ];
  const paidTypes = sortPaidTypes([...present('paidTypes')].filter(Boolean));
  const tagCounts = new Map<string, number>();
  for (const st of stories) for (const t of st.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  const tags = [...tagCounts.keys()].sort((a, b) => (tagCounts.get(b) ?? 0) - (tagCounts.get(a) ?? 0) || collator.compare(a, b));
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
  const storyById = new Map(stories.map((st) => [st.id, st]));
  const searchable = new Map(
    stories.map((st) => [
      st.id,
      searchText([st.haystack, ...seriesSearchWords(st.seriesIds, seriesById), ...detailsOf(st.categories), ...majorsOf(st.categories)]),
    ]),
  );

  const unitColor = new Map(units.map((u) => [u.name, u.color]));
  const faceThumb = (n: string, size: string): string => {
    const src = thumbnailByName(n);
    return src
      ? `<img src="${esc(src)}" alt="" width="20" height="20" loading="lazy" decoding="async" class="${size} shrink-0 rounded-full bg-white object-cover" />`
      : `<span aria-hidden="true" class="inline-flex ${size} shrink-0 items-center justify-center rounded-full bg-stone-200 text-[10px] text-stone-600">${esc(n.slice(0, 1))}</span>`;
  };

  // 以前のリンク (?category=元データの名前) を詳細カテゴリの表示名に読み替える
  const params = new URLSearchParams(location.search);
  if (params.has('category')) {
    const mapped = [...new Set((params.get('category') ?? '').split(',').map(detailLabelOf))];
    params.set('category', mapped.join(','));
    history.replaceState(null, '', `${location.pathname}?${params.toString()}`);
  }

  const cardHtml = (s: PreparedStory): string => {
    const cats = detailsOf(s.categories)
      .map((c) => `<span class="${BADGE}" style="${esc(categoryStyle(c))}">${esc(c)}</span>`)
      .join('');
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
    const media = s.media ? `<span>${esc(s.media)}</span>` : '';
    const synopsis = cardSynopsis(stripLinks(s.synopsis));
    const related = relatedLabel(s.relatedIds.map((id) => storyById.get(id)?.name ?? ''));
    const detailHref = withBase(`/stories/${encodeURIComponent(s.id)}/`);
    const xPostUrl = normalizeXPostUrl(s.xPostUrl);
    const xPostRow = xPostUrl
      ? `<div class="border-t border-stone-100 px-4 py-2 text-[11px]"><a href="${esc(xPostUrl)}" target="_blank" rel="noopener noreferrer" class="font-medium text-stone-700">X の公式告知<span aria-hidden="true"> ↗</span><span class="sr-only">(別タブで開きます)</span></a></div>`
      : '';
    return `<li class="card group flex h-full flex-col transition hover:border-accent-300 hover:shadow">
  <a href="${esc(detailHref)}" data-story-open data-story-name="${esc(s.name)}" class="block flex-1 p-4 no-underline">
    <span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-stone-500"><span>${esc(s.date ? formatDate(s.date) : '日付不明')}</span>${media}${ep}</span>
    <span class="mt-1 block font-bold leading-snug text-stone-900 group-hover:text-accent-800">${esc(s.name)}${s.episodeNo !== null && s.isEpisode ? `<span class="ml-1 text-xs font-normal text-stone-500">第${s.episodeNo}話</span>` : ''}</span>
    <span class="mt-1.5 flex flex-wrap gap-1">${cats}</span>
    ${synopsis ? `<span class="mt-2 line-clamp-4 block whitespace-pre-line text-xs leading-relaxed text-stone-600">${esc(synopsis)}</span>` : ''}
    ${related ? `<span class="mt-2 line-clamp-2 block text-[11px] leading-snug text-stone-500">${esc(related)}</span>` : ''}
    ${faces ? `<span class="mt-3 flex items-center -space-x-1.5">${faces}${more}</span>` : ''}
    ${s.note.trim() ? '<span class="mt-2 block text-[10px] text-stone-400">解説＆備考あり</span>' : ''}
  </a>
  ${renderViewLinks(s, detailHref)}${xPostRow}
</li>`;
  };

  const cfg = $('s-config').dataset;
  const loadCount = pickCount(
    window.matchMedia('(min-width: 640px)').matches,
    Number(cfg.pageSize) || siteConfig.storiesPageSize,
    Number(cfg.mobilePageSize) || siteConfig.storiesMobilePageSize,
  );

  createListPage<PreparedStory>({
    items: stories,
    pageSize: loadCount,
    haystack: (s) => searchable.get(s.id) ?? s.haystack,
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
        param: 'media',
        el: $<HTMLSelectElement>('s-media'),
        options: [...medias.map((m) => ({ value: m, label: m })), ...(hasNoMedia ? [{ value: NONE, label: 'メディア未指定' }] : [])],
        test: (s, v) => (v === NONE ? !s.media : s.media === v),
      },
      {
        param: 'year',
        el: $<HTMLSelectElement>('s-year'),
        options: years.map((y) => ({ value: y, label: `${y}年` })),
        test: (s, v) => s.year === v,
      },
      { param: 'voice', el: $<HTMLSelectElement>('s-voice'), options: YES_NO_OPTIONS, test: (s, v) => matchYesNo(s.hasVoice, v) },
      { param: 'still', el: $<HTMLSelectElement>('s-still'), options: YES_NO_OPTIONS, test: (s, v) => matchYesNo(hasStill(s), v) },
      { param: 'archive', el: $<HTMLSelectElement>('s-archive'), options: YES_NO_OPTIONS, test: (s, v) => matchYesNo(hasArchive(s), v) },
    ],
    facets: [
      {
        param: 'major',
        el: $('s-majors'),
        values: majors,
        get: (s) => majorsOf(s.categories),
        title: 'カテゴリ',
        showCount: false,
        label: (v) => `${colorDot(majorColor(v))}${esc(v)}`,
      },
      {
        param: 'category',
        el: $('s-categories'),
        values: details,
        get: (s) => detailsOf(s.categories),
        title: 'カテゴリ(詳細)',
        showCount: false,
        label: (v) => `${colorDot(detailColor(v))}${esc(v)}`,
      },
      { param: 'paid', el: $('s-paid'), values: paidTypes, get: (s) => s.paidTypes, title: '有償/無償', showCount: false },
      {
        param: 'character',
        el: $('s-characters'),
        values: charNames,
        get: (s) => s.characters,
        mode: 'all',
        title: 'キャラクター',
        showCount: false,
        chipClass: '!pl-1.5 gap-1.5',
        label: (v) => `${faceThumb(v, 'h-5 w-5')}${esc(v)}`,
      },
      {
        param: 'unit',
        el: $('s-units'),
        values: unitNames,
        get: (s) => s.units,
        title: 'ユニット',
        showCount: false,
        chipClass: '!pl-2 gap-1.5',
        label: (v) => `<span aria-hidden="true" class="inline-block h-3 w-3 shrink-0 rounded-full border ${categoryClass(unitColor.get(v))}"></span>${esc(v)}`,
      },
      { param: 'tag', el: $('s-tags'), values: tags, get: (s) => s.tags, title: 'タグ', showCount: false },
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
    progressive: {
      initial: loadCount,
      step: loadCount,
      footerEl: $('s-more'),
      statusEl: $('s-more-status'),
      moreEl: $<HTMLButtonElement>('s-more-btn'),
    },
    copyEl: $<HTMLButtonElement>('s-copy'),
    resetEl: $('s-reset'),
  });
  initStoryOpener();
}
