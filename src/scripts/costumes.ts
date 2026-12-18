import { siteConfig } from '../config/site';
import sortOptions from '../data/costume-sort-options.json';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { createCostumeComparator } from '../lib/costume-sort';
import { KIND_ORDER, type PreparedCostume, loadCostumeTypesClient, loadCostumesClient, prepareCostumes } from '../lib/costumes';
import { coverOf, placeholderNote, privateImagesEnabled } from '../lib/image-visibility';
import { renderWikiViewLinks } from '../lib/story-view-link';
import { CHARACTER_CHIP_CLASS, UNIT_CHIP_CLASS, characterSearchLabel, unitSearchLabel } from '../lib/search-chip';
import { thumbnailByName } from '../lib/thumbnail';
import { withBase } from '../lib/url';
import { initListCardSize } from './list-card-size';
import { $, collator, detailOpenAttr, esc, progressiveOptions } from './list-ui';
import { createListPage } from './list-page';
import { applyDir, buildNotionSort } from './list-sort';

export async function initCostumes(): Promise<void> {
  initListCardSize($('c-grid'), document.querySelector<HTMLElement>('[data-list-card-size]'));
  const version = $('c-config').dataset.version ?? '';
  const [{ costumes: entries, error: cErr }, { types, error: tErr }, { characters }, { units }] = await Promise.all([
    loadCostumesClient(version),
    loadCostumeTypesClient(version),
    loadCharactersClient(),
    loadUnitsClient(),
  ]);
  const errorEl = $('c-error');
  const error = cErr || tErr;
  if (error) {
    errorEl.textContent = error;
    errorEl.classList.remove('hidden');
  }
  const costumes = prepareCostumes(entries, types);
  const typeById = new Map(types.map((t) => [t.id, t]));
  const seriesNameById = new Map<string, string>();
  for (const c of costumes) c.seriesIds.forEach((id, i) => c.seriesNames[i] && seriesNameById.set(id, c.seriesNames[i]));
  $<HTMLAnchorElement>('c-types-link').href = withBase('/costume-types/');

  const placeholder = withBase('/images/placeholder.svg');

  const flat = (get: (c: PreparedCostume) => string[]) => new Set(costumes.flatMap(get));
  const order = (names: Set<string>, preferred: string[]) => [
    ...preferred.filter((n) => names.has(n)),
    ...[...names].filter((n) => !preferred.includes(n)).sort(collator.compare),
  ];
  const kinds = order(flat((c) => c.kinds), KIND_ORDER);
  const tags = order(flat((c) => c.tags), []);
  const medias = order(flat((c) => c.media), ['モバエム', 'エムステ', 'サイスタ', 'ポプマス', 'ポータル']);
  const charNames = order(flat((c) => (c.character ? [c.character] : [])), characters.map((c) => c.name));
  const unitNames = order(flat((c) => c.units), units.map((u) => u.name));
  const variants = [...new Set(costumes.map((c) => c.variant).filter(Boolean))];
  const years = [...new Set(costumes.map((c) => c.year).filter(Boolean))].sort().reverse();
  const charOrder = new Map(characters.map((c, i) => [c.name, i]));
  const coverOfCostume = (c: PreparedCostume) => coverOf({ db: 'costumes', id: c.id, publicImages: c.publicImages })?.url ?? '';

  const cardHtml = (c: PreparedCostume): string => {
    const url = coverOfCostume(c);
    const thumb = url
      ? `<img src="${esc(url)}" alt="" loading="lazy" decoding="async" data-img-fallback class="h-full w-full object-contain" />`
      : `<span class="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-center text-[11px] text-stone-500"><img src="${esc(placeholder)}" alt="" class="h-10 w-10 opacity-40" /><span>${placeholderNote()}</span></span>`;
    const face = thumbnailByName(c.character);
    const badges = [...c.kinds, ...(c.variant === 'アナザー' ? ['アナザー'] : [])]
      .map((k) => `<span class="inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] leading-none text-stone-700">${esc(k)}</span>`)
      .join('');
    const detailHref = withBase(`/costumes/${encodeURIComponent(c.id)}/`);
    return `<li class="card group flex h-full flex-col overflow-hidden transition hover:border-accent-300 hover:shadow">
  <a href="${esc(detailHref)}" ${detailOpenAttr(c.name)} class="block flex-1 overflow-hidden no-underline">
    <span class="block aspect-[4/3] bg-stone-100">${thumb}</span>
    <span class="block p-3">
      <span class="flex flex-wrap items-center gap-1">${badges}</span>
      <span class="mt-1 block text-sm font-bold leading-snug text-stone-900 group-hover:text-accent-800">${esc(c.typeName || c.name)}</span>
      <span class="mt-1 flex items-center gap-1.5 text-xs text-stone-600">${face ? `<img src="${esc(face)}" alt="" width="20" height="20" loading="lazy" class="h-5 w-5 rounded-full bg-white object-cover" />` : ''}${esc(c.character || '(キャラクター未設定)')}</span>
      <span class="mt-0.5 block text-[11px] text-stone-500">${esc(c.date ? c.date.slice(0, 7).replace('-', '年') + '月' : '初出不明')}${c.seriesNames[0] ? ` ・ ${esc(c.seriesNames[0])}` : ''}</span>
    </span>
  </a>
  ${renderWikiViewLinks(c.wikiUrl, detailHref)}
</li>`;
  };

  // 標準の並び (Notion ビュー準拠)。他の並び順の同順位もこれで決め、初期表示と矛盾しないようにする
  const standard = createCostumeComparator({
    characterNo: new Map(characters.flatMap((c) => (c.no === null ? [] : [[c.name, c.no] as [string, number]]))),
    options: sortOptions,
  });
  const byDate = (dir: 1 | -1) => (a: PreparedCostume, b: PreparedCostume) =>
    dir * (a.date || '0000').localeCompare(b.date || '0000') || standard(a, b);
  const costumeName = (c: PreparedCostume) => c.typeName || c.name;
  const mediaRank = (c: PreparedCostume) => {
    const name = c.media[0] ?? '';
    if (!name) return 9999;
    const i = sortOptions.media.indexOf(name);
    return i < 0 ? 5000 : i;
  };
  const sort = buildNotionSort<PreparedCostume>({
    keys: [
      { id: 'media', label: 'メディア', type: 'select' },
      { id: 'character', label: 'キャラクター', type: 'select' },
      { id: 'date', label: '初出', type: 'date' },
      { id: 'name', label: '衣装名', type: 'text' },
    ],
    presets: [
      {
        token: 'default',
        rules: [
          { key: 'media', dir: 'asc' },
          { key: 'character', dir: 'asc' },
          { key: 'date', dir: 'asc' },
        ],
        compare: standard,
      },
      { token: 'new', rules: [{ key: 'date', dir: 'desc' }], compare: byDate(-1) },
      { token: 'old', rules: [{ key: 'date', dir: 'asc' }], compare: byDate(1) },
      { token: 'name', rules: [{ key: 'name', dir: 'asc' }], compare: (a, b) => collator.compare(costumeName(a), costumeName(b)) || standard(a, b) },
      {
        token: 'chara',
        rules: [{ key: 'character', dir: 'asc' }],
        compare: (a, b) => (charOrder.get(a.character) ?? 999) - (charOrder.get(b.character) ?? 999) || byDate(-1)(a, b),
      },
    ],
    compareRules: (a, b, rules) => {
      for (const r of rules) {
        let c = 0;
        if (r.key === 'media') c = mediaRank(a) - mediaRank(b);
        else if (r.key === 'character') c = (charOrder.get(a.character) ?? 999) - (charOrder.get(b.character) ?? 999);
        else if (r.key === 'date') c = (a.date || '0000').localeCompare(b.date || '0000');
        else if (r.key === 'name') c = collator.compare(costumeName(a), costumeName(b));
        const directed = applyDir(r.dir, c);
        if (directed) return directed;
      }
      return standard(a, b);
    },
  });

  // 「画像あり」は、この環境で実際に表示できる画像が1件でもあるときだけ出す (公開ビルドで個人用画像の有無を示さないため)
  const withImagesEl = $<HTMLInputElement>('c-with-images');
  const hasShownImages = privateImagesEnabled() || costumes.some((c) => !!coverOfCostume(c));
  if (!hasShownImages) withImagesEl.closest('label')?.classList.add('hidden');
  const withImagesToggle = hasShownImages ? [{ param: 'withImages', el: withImagesEl, test: (c: PreparedCostume) => !!coverOfCostume(c) }] : [];

  const page = createListPage<PreparedCostume>({
    items: costumes,
    haystack: (c) => c.haystack,
    renderItem: cardHtml,
    searchEl: $<HTMLInputElement>('c-search'),
    sorts: sort.sorts,
    customSort: sort.customSort,
    selects: [
      { param: 'kind', el: $<HTMLSelectElement>('c-kind'), options: kinds.map((k) => ({ value: k, label: k })), test: (c, v) => c.kinds.includes(v) },
      { param: 'variant', el: $<HTMLSelectElement>('c-variant'), options: variants.map((k) => ({ value: k, label: k })), test: (c, v) => c.variant === v },
      { param: 'year', el: $<HTMLSelectElement>('c-year'), options: years.map((y) => ({ value: y, label: `${y}年` })), test: (c, v) => c.year === v },
    ],
    toggles: [
      ...withImagesToggle,
      { param: 'storyOnly', el: $<HTMLInputElement>('c-story-only'), test: (c) => c.storyOnly },
    ],
    facets: [
      { param: 'tag', el: $('c-tags'), values: tags, get: (c) => c.tags, title: 'タグ' },
      { param: 'media', el: $('c-medias'), values: medias, get: (c) => c.media, title: '媒体' },
      { param: 'character', el: $('c-characters'), values: charNames, get: (c) => (c.character ? [c.character] : []), chipClass: CHARACTER_CHIP_CLASS, label: characterSearchLabel, title: 'キャラクター' },
      { param: 'unit', el: $('c-units'), values: unitNames, get: (c) => c.units, chipClass: UNIT_CHIP_CLASS, label: unitSearchLabel, title: 'ユニット' },
    ],
    hidden: [
      { param: 'type', test: (c, id) => c.typeId === id, describe: (id) => `衣装: ${esc(typeById.get(id)?.name ?? id)}` },
      { param: 'series', test: (c, id) => c.seriesIds.includes(id), describe: (id) => `シリーズ: ${esc(seriesNameById.get(id) ?? id)}` },
    ],
    bannerEl: $('c-banner'),
    summaryEl: $('c-summary'),
    countEl: $('c-count'),
    countLabel: (m, t) => (m === t ? `全 ${t} 件` : `${m} 件ヒット(全 ${t} 件)`),
    gridEl: $('c-grid'),
    emptyEl: $('c-empty'),
    progressive: progressiveOptions('c', Number($('c-config').dataset.pageSize) || siteConfig.costumesPageSize),
    copyEl: $<HTMLButtonElement>('c-copy'),
    resetEl: $('c-reset'),
  });
  sort.attach('c', page, $('c-reset'));
}
