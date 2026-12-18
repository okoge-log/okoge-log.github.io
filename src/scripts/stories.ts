import { siteConfig } from '../config/site';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { type PreparedManga, loadMangaClient, prepareManga } from '../lib/manga';
import { mangaXLinkView } from '../lib/manga-x-links';
import { MEDIA_ORDER, type PreparedStory, formatDate, loadSeriesClient, loadStoriesClient, prepareStories } from '../lib/stories';
import { renderArchiveLink, renderMangaXLink, renderViewLinks } from '../lib/story-view-link';
import { categoryStyle, colorDot } from '../lib/category-color';
import { mangaIcon, storyIcon } from '../lib/entry-icon-view';
import { detailColor, detailLabels, detailLabelOf, detailsOf, majorColor, majorNames, majorsOf } from '../lib/story-categories';
import { YES_NO_OPTIONS, cardSynopsis, hasArchive, hasStill, matchYesNo, searchText, seriesSearchWords, sortPaidTypes } from '../lib/story-search';
import { ENTRY_KIND_LABEL, ENTRY_TYPES, type EntryKind, compareMixedByRules, mangaHasArchive, matchesType, onlyFor, onlyLabel, paramsDisabledFor } from '../lib/story-manga';
import { STORY_DEFAULT_SORT, STORY_NOTION_SORT, STORY_SORT_KEYS } from '../lib/story-sort';
import { SPOILER_FACET_OPTIONS, normalizeSpoilerFacet, spoilerBuckets, todayJst } from '../lib/story-spoiler';
import { CHARACTER_CHIP_CLASS, UNIT_CHIP_CLASS, characterSearchLabel, unitSearchLabel } from '../lib/search-chip';
import { coverOf } from '../lib/image-visibility';
import { thumbnailByName } from '../lib/thumbnail';
import { withBase } from '../lib/url';
import { normalizeXPostUrl } from '../lib/x-post';
import { stripLinks } from '../lib/rich-text';
import { $, collator, detailOpenAttr, esc, progressiveOptions } from './list-ui';
import { createListPage } from './list-page';
import { encodeSortParam, parseSortToken, rulesFromSortParam } from '../lib/notion-sort';
import { createNotionSortPopup } from './notion-sort-popup';
import { initListCardSize } from './list-card-size';

const NONE = '__none';
const BADGE = 'inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] leading-none text-stone-700';
/** メディア用の枠付き表示 (カテゴリ色は付けず、枠だけで区別する) */
const MEDIA_BADGE = 'inline-flex items-center rounded border border-stone-300 bg-white px-1.5 py-0.5 text-[10px] leading-none text-stone-700';
const MANGA_TAG_BADGE = 'inline-flex items-center rounded-full border border-manga-300 bg-manga-100 px-2 py-0.5 text-[10px] leading-none text-manga-800';
/** カードのタイトル先頭に置く種別アイコンの大きさ (1行目の文字の高さに合わせる) */
const TITLE_ICON = 'mt-[0.2rem] h-4 w-4';

/** 種別は見た目のバッジにせず、スクリーンリーダー向けの隠しテキストだけ残す (種別はタイトル横のアイコンで見分ける) */
const KIND_SR: Record<EntryKind, string> = {
  story: `<span class="sr-only">${esc(ENTRY_KIND_LABEL.story)}</span>`,
  manga: `<span class="sr-only">${esc(ENTRY_KIND_LABEL.manga)}</span>`,
};

/** 一覧の1件 (ストーリーまたは漫画)。絞り込みに使う共通の項目を持ち、元の項目は story / manga に残す */
type Entry = {
  id: string;
  name: string;
  date: string;
  year: string;
  media: string[];
  characters: string[];
  units: string[];
  seriesIds: string[];
  hasArchive: boolean;
  authorNames: string[];
} & ({ kind: 'story'; story: PreparedStory; order?: undefined } | { kind: 'manga'; manga: PreparedManga; order: number });

const mangaDateLabel = (d: string): string => {
  const m = d.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (!m) return d;
  return m[3] ? `${m[1]}年${Number(m[2])}月${Number(m[3])}日` : `${m[1]}年${Number(m[2])}月`;
};

export async function initStories(): Promise<void> {
  initListCardSize($('s-grid'), document.querySelector<HTMLElement>('[data-list-card-size]'));
  const cfg = $('s-config').dataset;
  const [{ stories: entries, error: sErr }, { series, error: rErr }, { characters, error: cErr }, { units }, { manga: mangaEntries, error: mErr }] = await Promise.all([
    loadStoriesClient(),
    loadSeriesClient(),
    loadCharactersClient(),
    loadUnitsClient(),
    loadMangaClient(cfg.mangaVersion ?? ''),
  ]);
  const error = [sErr || rErr || cErr, mErr].filter(Boolean).join(' / ');
  const errorEl = $('s-error');
  if (error) {
    errorEl.textContent = error;
    errorEl.classList.remove('hidden');
  }
  const stories = prepareStories(entries);
  const manga = prepareManga(mangaEntries);
  const seriesById = new Map(series.map((s) => [s.id, s]));
  const mangaSeriesName = new Map<string, string>();
  const authorNameById = new Map<string, string>();
  for (const m of manga) {
    m.seriesIds.forEach((id, i) => m.seriesNames[i] && mangaSeriesName.set(id, m.seriesNames[i]));
    m.authorIds.forEach((id, i) => m.authorNames[i] && authorNameById.set(id, m.authorNames[i]));
  }
  const seriesName = (id: string): string => seriesById.get(id)?.name ?? mangaSeriesName.get(id) ?? id;

  const items: Entry[] = [
    ...stories.map(
      (s): Entry => ({
        kind: 'story',
        story: s,
        id: s.id,
        name: s.name,
        date: s.date,
        year: s.year,
        media: s.media ? [s.media] : [],
        characters: s.characters,
        units: s.units,
        seriesIds: s.seriesIds,
        hasArchive: hasArchive(s),
        authorNames: [],
      }),
    ),
    ...manga.map(
      (m): Entry => ({
        kind: 'manga',
        manga: m,
        id: m.id,
        name: m.name,
        date: m.date,
        year: m.date.slice(0, 4),
        media: m.media,
        characters: m.mainCharacters.length ? [...new Set([...m.mainCharacters, ...m.characters])] : m.characters,
        units: m.units,
        seriesIds: m.seriesIds,
        hasArchive: mangaHasArchive(m.archiveUrl),
        authorNames: m.authorNames,
        order: m.order,
      }),
    ),
  ];

  const present = (get: (e: Entry) => string[]) => new Set(items.flatMap(get));
  const byCount = (values: string[][]): string[] => {
    const counts = new Map<string, number>();
    for (const list of values) for (const v of list) counts.set(v, (counts.get(v) ?? 0) + 1);
    return [...counts.keys()].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || collator.compare(a, b));
  };
  const majors = majorNames.filter((n) => stories.some((st) => majorsOf(st.categories).includes(n)));
  const details = [
    ...detailLabels.filter((n) => stories.some((st) => detailsOf(st.categories).includes(n))),
    ...[...new Set(stories.flatMap((st) => detailsOf(st.categories)))].filter((n) => !detailLabels.includes(n)).sort(collator.compare),
  ];
  const paidTypes = sortPaidTypes([...new Set(stories.flatMap((s) => s.paidTypes))].filter(Boolean));
  const tags = byCount(stories.map((s) => s.tags));
  const mangaTags = byCount(manga.map((m) => m.tags));
  const scenes = byCount(manga.map((m) => m.scene));
  const authors = [...authorNameById].sort((a, b) => collator.compare(a[1], b[1]));
  const presentChars = present((e) => e.characters);
  const charNames = [
    ...characters.map((c) => c.name).filter((n) => presentChars.has(n)),
    ...[...presentChars].filter((n) => !characters.some((c) => c.name === n)).sort(collator.compare),
  ];
  const presentUnits = present((e) => e.units);
  const unitNames = [
    ...units.map((u) => u.name).filter((n) => presentUnits.has(n)),
    ...[...presentUnits].filter((n) => !units.some((u) => u.name === n)).sort(collator.compare),
  ];
  const years = [...new Set(items.map((s) => s.year).filter(Boolean))].sort().reverse();
  const presentMedia = present((e) => e.media);
  const medias = [...MEDIA_ORDER.filter((m) => presentMedia.has(m)), ...[...presentMedia].filter((m) => m && !MEDIA_ORDER.includes(m)).sort(collator.compare)];
  const hasNoMedia = items.some((s) => s.media.length === 0);
  const storyById = new Map(stories.map((st) => [st.id, st]));
  const searchable = new Map(
    items.map((e) => [
      `${e.kind}:${e.id}`,
      e.kind === 'story'
        ? searchText([e.story.haystack, ...seriesSearchWords(e.seriesIds, seriesById), ...detailsOf(e.story.categories), ...majorsOf(e.story.categories)])
        : searchText([e.manga.haystack, ...seriesSearchWords(e.seriesIds, seriesById), '漫画']),
    ]),
  );

  // 以前のリンク (?category=元データの名前) を詳細カテゴリの表示名に読み替える
  const params = new URLSearchParams(location.search);
  if (params.has('category')) {
    const mapped = [...new Set((params.get('category') ?? '').split(',').map(detailLabelOf))];
    params.set('category', mapped.join(','));
    history.replaceState(null, '', `${location.pathname}?${params.toString()}`);
  }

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

  /** カードの関連ストーリー。カード本体のリンクの外に置き、データカードの開き方に従う */
  const relatedLinksHtml = (s: PreparedStory): string => {
    const seen = new Set<string>();
    const links: string[] = [];
    for (const id of s.relatedIds) {
      if (seen.has(id)) continue;
      const name = storyById.get(id)?.name ?? '';
      if (!name) continue;
      seen.add(id);
      const href = withBase(`/stories/${encodeURIComponent(id)}/`);
      links.push(
        `<a href="${esc(href)}" ${detailOpenAttr(name)} class="underline decoration-stone-300 underline-offset-2 hover:text-accent-800">${esc(name)}</a>`,
      );
    }
    if (links.length === 0) return '';
    const more = links.length > 2 ? '...' : '';
    return `<p class="line-clamp-2 px-4 pb-2 pt-1 text-[11px] leading-snug text-stone-500">（関連：${links.slice(0, 2).join('、')}${more}）</p>`;
  };

  const storyCardHtml = (s: PreparedStory): string => {
    const cats = detailsOf(s.categories)
      .map((c) => `<span class="${BADGE}" style="${esc(categoryStyle(c))}">${esc(c)}</span>`)
      .join('');
    const ep = s.isEpisode ? '<span class="rounded bg-accent-50 px-1.5 py-0.5 text-[10px] text-accent-800">個別エピソード</span>' : '';
    const media = s.media ? `<span class="${MEDIA_BADGE}">${esc(s.media)}</span>` : '';
    const date = s.date ? `<span>${esc(formatDate(s.date))}</span>` : '';
    const mediaRow = [media, date, ep].filter(Boolean).join('');
    const synopsis = cardSynopsis(stripLinks(s.synopsis));
    const related = relatedLinksHtml(s);
    const detailHref = withBase(`/stories/${encodeURIComponent(s.id)}/`);
    const cover = coverOf({ db: 'stories', id: s.id })?.url ?? '';
    const coverHtml = cover
      ? `<span class="mb-2 flex max-h-32 items-center justify-center overflow-hidden rounded-lg bg-stone-100"><img src="${esc(cover)}" alt="" loading="lazy" decoding="async" data-img-fallback class="max-h-32 w-full object-contain" /></span>`
      : '';
    const xPostUrl = normalizeXPostUrl(s.xPostUrl);
    const xPostRow = xPostUrl
      ? `<div class="border-t border-stone-100 px-4 py-2 text-[11px]"><a href="${esc(xPostUrl)}" target="_blank" rel="noopener noreferrer" class="font-medium text-stone-700">X の公式告知<span aria-hidden="true"> ↗</span><span class="sr-only">(別タブで開きます)</span></a></div>`
      : '';
    // 項目順: 個人用画像 → タイトル → メディア(枠付き) → カテゴリ(改行) → あらすじ → キャラクター → 関連 → アーカイブ → X (日付は設定時のみメディア行。画像は個人用ビルドだけ)
    const foot = `${related}${renderViewLinks(s, detailHref)}${xPostRow}`;
    return `<li class="card group flex h-full flex-col transition hover:border-accent-300 hover:shadow" data-kind="story">
  <a href="${esc(detailHref)}" ${detailOpenAttr(s.name)} class="block p-3 no-underline">
    ${KIND_SR.story}
    ${coverHtml}
    <span class="flex items-start gap-1.5 font-bold leading-snug text-stone-900 group-hover:text-accent-800">${storyIcon(s.categories, TITLE_ICON)}<span class="min-w-0">${esc(s.name)}${s.episodeNo !== null && s.isEpisode ? `<span class="ml-1 text-xs font-normal text-stone-500">第${s.episodeNo}話</span>` : ''}</span></span>
    ${mediaRow ? `<span class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-stone-500">${mediaRow}</span>` : ''}
    ${cats ? `<span class="mt-1 flex flex-wrap gap-1">${cats}</span>` : ''}
    ${synopsis ? `<span class="mt-2 line-clamp-4 block whitespace-pre-line text-xs leading-relaxed text-stone-600">${esc(synopsis)}</span>` : ''}
    ${facesHtml(s.characters)}
    ${s.note.trim() ? '<span class="mt-2 block text-[10px] text-stone-400">解説＆備考あり</span>' : ''}
  </a>
  ${foot ? `<div class="mt-auto shrink-0">${foot}</div>` : ''}
</li>`;
  };

  const mangaCardHtml = (e: Entry & { kind: 'manga' }): string => {
    const m = e.manga;
    const detailHref = withBase(`/manga/${encodeURIComponent(m.id)}/`);
    const media = m.media.map((x) => `<span class="${MEDIA_BADGE}">${esc(x)}</span>`).join('');
    const date = m.date ? `<span>${esc(mangaDateLabel(m.date))}</span>` : '';
    const mediaRow = [media, date].filter(Boolean).join('');
    const seriesLine = m.seriesIds.map(seriesName).filter(Boolean);
    const badges = [
      ...m.tags.map((t) => `<span class="${MANGA_TAG_BADGE}" title="漫画タグ">${esc(t)}</span>`),
      ...m.scene.map((t) => `<span class="${BADGE}" title="場面">${esc(t)}</span>`),
    ].join('');
    const synopsis = cardSynopsis(m.text);
    const xLink = mangaXLinkView(m);
    const cover = coverOf({ db: 'manga', id: m.id })?.url ?? '';
    const coverHtml = cover
      ? `<span class="mb-2 flex max-h-32 items-center justify-center overflow-hidden rounded-lg bg-stone-100"><img src="${esc(cover)}" alt="" loading="lazy" decoding="async" data-img-fallback class="max-h-32 w-full object-contain" /></span>`
      : '';
    // 項目順: 個人用画像、タイトル、メディア、タグ、あらすじ、キャラクター、アーカイブ、X
    return `<li class="card group flex h-full flex-col border-l-4 !border-l-manga-400 transition hover:border-accent-300 hover:shadow" data-kind="manga">
  <a href="${esc(detailHref)}" ${detailOpenAttr(m.name)} class="block flex-1 p-3 no-underline">
    ${KIND_SR.manga}
    ${coverHtml}
    <span class="flex items-start gap-1.5 font-bold leading-snug text-stone-900 group-hover:text-accent-800">${mangaIcon(TITLE_ICON)}<span class="min-w-0">${esc(m.name)}</span></span>
    ${mediaRow ? `<span class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-stone-500">${mediaRow}</span>` : ''}
    ${badges ? `<span class="mt-1 flex flex-wrap gap-1">${badges}</span>` : ''}
    ${seriesLine.length ? `<span class="mt-1 line-clamp-2 block text-[11px] leading-snug text-stone-500">シリーズ: ${esc(seriesLine.join('、'))}</span>` : ''}
    ${synopsis ? `<span class="mt-2 line-clamp-3 block whitespace-pre-line text-xs leading-relaxed text-stone-600">${esc(synopsis)}</span>` : ''}
    ${facesHtml(e.characters)}
    ${m.authorNames.length ? `<span class="mt-2 block text-[11px] text-stone-600">漫画作者: ${esc(m.authorNames.join('、'))}</span>` : ''}
    ${m.note.trim() ? '<span class="mt-2 block text-[10px] text-stone-400">備考あり</span>' : ''}
  </a>
  ${xLink.showArchive ? renderArchiveLink(m.archiveUrl) : ''}${renderMangaXLink(xLink.xUrl)}
</li>`;
  };

  const cardHtml = (e: Entry): string => (e.kind === 'story' ? storyCardHtml(e.story) : mangaCardHtml(e));

  const sortKey = (e: Entry) => ({ kind: e.kind, date: e.date, name: e.name, story: e.kind === 'story' ? e.story : undefined, order: e.order });
  const byRules = (a: Entry, b: Entry, rules: Parameters<typeof compareMixedByRules>[2]) => compareMixedByRules(sortKey(a), sortKey(b), rules);

  const asOfJst = todayJst();
  const story = <V>(test: (s: PreparedStory, v: V) => boolean) => onlyFor<Entry, V>('story', (e, v) => test((e as Entry & { kind: 'story' }).story, v));
  const mangaOnly = <V>(test: (m: PreparedManga, v: V) => boolean) => onlyFor<Entry, V>('manga', (e, v) => test((e as Entry & { kind: 'manga' }).manga, v));
  const storyValues = (get: (s: PreparedStory) => string[]) => (e: Entry): string[] => (e.kind === 'story' ? get(e.story) : []);
  const mangaValues = (get: (m: PreparedManga) => string[]) => (e: Entry): string[] => (e.kind === 'manga' ? get(e.manga) : []);

  const typeSelect = $<HTMLSelectElement>('s-type-select');
  const typeButtons = [...$('s-type').querySelectorAll<HTMLButtonElement>('[data-type]')];
  const onlyGroups = [...document.querySelectorAll<HTMLFieldSetElement>('fieldset[data-only]')];
  const onlyNote = $('s-only-note');

  const initialRules = rulesFromSortParam(new URLSearchParams(location.search).get('sort'), STORY_SORT_KEYS, STORY_NOTION_SORT);
  const initialSort = encodeSortParam(initialRules, STORY_NOTION_SORT) || STORY_DEFAULT_SORT;

  const page = createListPage<Entry>({
    items,
    haystack: (e) => searchable.get(`${e.kind}:${e.id}`) ?? '',
    renderItem: cardHtml,
    searchEl: $<HTMLInputElement>('s-search'),
    sorts: [{ value: STORY_DEFAULT_SORT, compare: (a, b) => byRules(a, b, STORY_NOTION_SORT) }],
    customSort: {
      parse: (value) => {
        const rules = parseSortToken(value, STORY_SORT_KEYS);
        if (!rules) return null;
        return (a, b) => byRules(a, b, rules);
      },
    },
    selects: [
      {
        param: 'type',
        el: typeSelect,
        options: ENTRY_TYPES,
        test: (e, v) => matchesType(e.kind, v),
        summaryLabel: '種別',
      },
      {
        param: 'media',
        el: $<HTMLSelectElement>('s-media'),
        options: [...medias.map((m) => ({ value: m, label: m })), ...(hasNoMedia ? [{ value: NONE, label: 'メディア未指定' }] : [])],
        test: (e, v) => (v === NONE ? e.media.length === 0 : e.media.includes(v)),
      },
      {
        param: 'year',
        el: $<HTMLSelectElement>('s-year'),
        options: years.map((y) => ({ value: y, label: `${y}年` })),
        test: (e, v) => e.year === v,
      },
      { param: 'voice', el: $<HTMLSelectElement>('s-voice'), options: YES_NO_OPTIONS, test: story((s, v: string) => matchYesNo(s.hasVoice, v)) },
      { param: 'still', el: $<HTMLSelectElement>('s-still'), options: YES_NO_OPTIONS, test: story((s, v: string) => matchYesNo(hasStill(s), v)) },
      { param: 'archive', el: $<HTMLSelectElement>('s-archive'), options: YES_NO_OPTIONS, test: (e, v) => matchYesNo(e.hasArchive, v) },
      {
        param: 'author',
        el: $<HTMLSelectElement>('s-author'),
        options: authors.map(([value, label]) => ({ value, label })),
        test: mangaOnly((m, v: string) => m.authorIds.includes(v)),
      },
      { param: 'scene', el: $<HTMLSelectElement>('s-scene'), options: scenes.map((s) => ({ value: s, label: s })), test: mangaOnly((m, v: string) => m.scene.includes(v)) },
    ],
    facets: [
      // 要約・表示順: キャラクター → ユニット → … → カテゴリ → タグ
      {
        param: 'character',
        el: $('s-characters'),
        values: charNames,
        get: (e) => e.characters,
        mode: 'all',
        title: 'キャラクター',
        chipClass: CHARACTER_CHIP_CLASS,
        label: characterSearchLabel,
      },
      {
        param: 'unit',
        el: $('s-units'),
        values: unitNames,
        get: (e) => e.units,
        title: 'ユニット',
        chipClass: UNIT_CHIP_CLASS,
        label: unitSearchLabel,
      },
      {
        param: 'major',
        el: $('s-majors'),
        values: majors,
        get: storyValues((s) => majorsOf(s.categories)),
        title: 'カテゴリ',
        label: (v) => `${colorDot(majorColor(v))}${esc(v)}`,
      },
      {
        param: 'category',
        el: $('s-categories'),
        values: details,
        get: storyValues((s) => detailsOf(s.categories)),
        title: 'カテゴリ(詳細)',
        label: (v) => `${colorDot(detailColor(v))}${esc(v)}`,
      },
      { param: 'tag', el: $('s-tags'), values: tags, get: storyValues((s) => s.tags), title: `${ENTRY_KIND_LABEL.story}タグ` },
      { param: 'paid', el: $('s-paid'), values: paidTypes, get: storyValues((s) => s.paidTypes), title: '有償/無償' },
      {
        param: 'spoiler',
        el: $('s-spoiler'),
        values: SPOILER_FACET_OPTIONS.map((o) => o.value),
        get: storyValues((s) => spoilerBuckets(s.paidTypes, s.date, asOfJst)),
        title: 'ネタバレ解禁',
        normalize: normalizeSpoilerFacet,
        label: (v) => esc(SPOILER_FACET_OPTIONS.find((o) => o.value === v)?.label ?? v),
      },
      { param: 'mangaTag', el: $('s-manga-tags'), values: mangaTags, get: mangaValues((m) => m.tags), title: '漫画タグ' },
    ],
    hidden: [
      {
        param: 'series',
        test: (e, id) => e.seriesIds.includes(id),
        describe: (id) => `シリーズ: ${esc(seriesName(id))}`,
      },
    ],
    sync: (changed, api) => {
      if (changed !== null && changed !== 'type' && changed !== '*') return;
      // 単一選択・複数選択のどちらかに当たる param だけが反映される (api.set は該当しない param を無視する)
      const off = paramsDisabledFor(api.select('type'));
      api.set({ selects: Object.fromEntries(off.map((p) => [p, ''])), facets: Object.fromEntries(off.map((p) => [p, []])) });
    },
    afterRender: (api) => {
      const type = api.select('type');
      for (const b of typeButtons) b.setAttribute('aria-pressed', String((b.dataset.type ?? '') === type));
      for (const g of onlyGroups) g.disabled = Boolean(type) && g.dataset.only !== type;
      const label = type === 'manga' ? onlyLabel('story') : type === 'story' ? onlyLabel('manga') : '';
      onlyNote.textContent = label ? `種別が「${ENTRY_KIND_LABEL[type as EntryKind]}」のため、「${label}」の条件は使えません。種別を「すべて」に戻すと使えます。` : '';
      onlyNote.classList.toggle('hidden', !label);
    },
    bannerEl: $('s-banner'),
    summaryEl: $('s-summary'),
    countEl: $('s-count'),
    countLabel: (m, t) => (m === t ? `全 ${t.toLocaleString()} 件` : `${m.toLocaleString()} 件ヒット(全 ${t.toLocaleString()} 件)`),
    gridEl: $('s-grid'),
    emptyEl: $('s-empty'),
    progressive: progressiveOptions('s', Number(cfg.pageSize) || siteConfig.storiesPageSize, { narrow: Number(cfg.mobilePageSize) || siteConfig.storiesMobilePageSize }),
    copyEl: $<HTMLButtonElement>('s-copy'),
    resetEl: $('s-reset'),
  });

  const sortPopup = createNotionSortPopup({
    button: $<HTMLButtonElement>('s-sort-btn'),
    anchor: $('s-sort-wrap'),
    keys: STORY_SORT_KEYS,
    defaultRules: STORY_NOTION_SORT,
    initialRules,
    onChange: (rules) => {
      page.setSort(encodeSortParam(rules, STORY_NOTION_SORT) || STORY_DEFAULT_SORT);
    },
  });
  if (initialSort !== STORY_DEFAULT_SORT) page.setSort(initialSort);
  $('s-reset').addEventListener('click', () => sortPopup.setRules(STORY_NOTION_SORT.map((r) => ({ ...r }))));

  $('s-type').addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-type]');
    if (!b) return;
    const v = b.dataset.type ?? '';
    if (typeSelect.value === v) return;
    typeSelect.value = v;
    typeSelect.dispatchEvent(new Event('change'));
  });
}
