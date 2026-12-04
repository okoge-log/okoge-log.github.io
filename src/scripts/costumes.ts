import { siteConfig } from '../config/site';
import sortOptions from '../data/costume-sort-options.json';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { createCostumeComparator } from '../lib/costume-sort';
import { KIND_ORDER, type PreparedCostume, loadCostumeTypesClient, loadCostumesClient, prepareCostumes } from '../lib/costumes';
import { coverOf, placeholderNote, privateImagesEnabled } from '../lib/image-visibility';
import { thumbnailByName } from '../lib/thumbnail';
import { withBase } from '../lib/url';
import { $, collator, esc } from './list-ui';
import { createListPage } from './list-page';
import { createLocalImages } from './local-images';

export async function initCostumes(): Promise<void> {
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
  const cardRender: { rerender: () => void } = { rerender: () => {} };
  const local = createLocalImages({
    prefix: 'local',
    keys: () => costumes.map((c) => `${c.id}/1`),
    onChange: () => cardRender.rerender(),
  });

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
  const charIcon = (n: string) => {
    const src = thumbnailByName(n);
    return src ? `<img src="${esc(src)}" alt="" width="20" height="20" loading="lazy" class="mr-1 h-5 w-5 rounded-full bg-white object-cover" />` : '';
  };

  const coverOfCostume = (c: PreparedCostume) => {
    const localUrl = local.get(`${c.id}/1`);
    if (localUrl) return { url: localUrl, local: true };
    const cover = coverOf({ db: 'costumes', id: c.id, publicImages: c.publicImages });
    return { url: cover?.url ?? '', local: false };
  };

  const cardHtml = (c: PreparedCostume): string => {
    const cover = coverOfCostume(c);
    const thumb = cover.url
      ? `<img src="${esc(cover.url)}" alt="" loading="lazy" decoding="async" data-img-fallback class="h-full w-full object-contain" />`
      : `<span class="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-center text-[11px] text-stone-500"><img src="${esc(placeholder)}" alt="" class="h-10 w-10 opacity-40" /><span>${placeholderNote()}</span></span>`;
    const face = thumbnailByName(c.character);
    const badges = [...c.kinds, ...(c.variant === 'アナザー' ? ['アナザー'] : [])]
      .map((k) => `<span class="inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] leading-none text-stone-700">${esc(k)}</span>`)
      .join('');
    return `<li>
  <a href="${esc(withBase(`/costumes/${encodeURIComponent(c.id)}/`))}" class="card group block h-full overflow-hidden no-underline transition hover:border-accent-300 hover:shadow">
    <span class="block aspect-[4/3] bg-stone-100">${thumb}</span>
    <span class="block p-3">
      <span class="flex flex-wrap items-center gap-1">${badges}</span>
      <span class="mt-1 block text-sm font-bold leading-snug text-stone-900 group-hover:text-accent-800">${esc(c.typeName || c.name)}</span>
      <span class="mt-1 flex items-center gap-1.5 text-xs text-stone-600">${face ? `<img src="${esc(face)}" alt="" width="20" height="20" loading="lazy" class="h-5 w-5 rounded-full bg-white object-cover" />` : ''}${esc(c.character || '(キャラクター未設定)')}</span>
      <span class="mt-0.5 block text-[11px] text-stone-500">${esc(c.date ? c.date.slice(0, 7).replace('-', '年') + '月' : '初出不明')}${c.seriesNames[0] ? ` ・ ${esc(c.seriesNames[0])}` : ''}${cover.local ? ' ・ <span class="text-accent-700">ローカル画像</span>' : ''}</span>
    </span>
  </a>
</li>`;
  };

  // 標準の並び (Notion ビュー準拠)。他の並び順の同順位もこれで決め、初期表示と矛盾しないようにする
  const standard = createCostumeComparator({
    characterNo: new Map(characters.flatMap((c) => (c.no === null ? [] : [[c.name, c.no] as [string, number]]))),
    options: sortOptions,
  });
  const byDate = (dir: 1 | -1) => (a: PreparedCostume, b: PreparedCostume) =>
    dir * (a.date || '0000').localeCompare(b.date || '0000') || standard(a, b);

  // 「画像あり」は、この環境で実際に表示できる画像が1件でもあるときだけ出す (公開ビルドで個人用画像の有無を示さないため)
  const withImagesEl = $<HTMLInputElement>('c-with-images');
  const hasShownImages = privateImagesEnabled() || costumes.some((c) => !!coverOfCostume(c).url);
  if (!hasShownImages) withImagesEl.closest('label')?.classList.add('hidden');
  const withImagesToggle = hasShownImages ? [{ param: 'withImages', el: withImagesEl, test: (c: PreparedCostume) => !!coverOfCostume(c).url }] : [];

  const page = createListPage<PreparedCostume>({
    items: costumes,
    pageSize: Number($('c-config').dataset.pageSize) || siteConfig.costumesPageSize,
    haystack: (c) => c.haystack,
    renderItem: cardHtml,
    searchEl: $<HTMLInputElement>('c-search'),
    sortEl: $<HTMLSelectElement>('c-sort'),
    sorts: [
      { value: 'default', compare: standard },
      { value: 'new', compare: byDate(-1) },
      { value: 'old', compare: byDate(1) },
      { value: 'name', compare: (a, b) => collator.compare(a.typeName || a.name, b.typeName || b.name) || standard(a, b) },
      { value: 'chara', compare: (a, b) => (charOrder.get(a.character) ?? 999) - (charOrder.get(b.character) ?? 999) || byDate(-1)(a, b) },
    ],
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
      { param: 'tag', el: $('c-tags'), values: tags, get: (c) => c.tags },
      { param: 'media', el: $('c-medias'), values: medias, get: (c) => c.media },
      { param: 'character', el: $('c-characters'), values: charNames, get: (c) => (c.character ? [c.character] : []), label: (n) => `${charIcon(n)}${esc(n)}` },
      { param: 'unit', el: $('c-units'), values: unitNames, get: (c) => c.units },
    ],
    hidden: [
      { param: 'type', test: (c, id) => c.typeId === id, describe: (id) => `衣装: ${esc(typeById.get(id)?.name ?? id)}` },
      { param: 'series', test: (c, id) => c.seriesIds.includes(id), describe: (id) => `シリーズ: ${esc(seriesNameById.get(id) ?? id)}` },
    ],
    bannerEl: $('c-banner'),
    countEl: $('c-count'),
    countLabel: (m, t, info) => (m === t ? `全 ${t} 件${info}` : `${m} 件ヒット(全 ${t} 件)${info}`),
    gridEl: $('c-grid'),
    emptyEl: $('c-empty'),
    pagerEl: $('c-pagination'),
    copyEl: $<HTMLButtonElement>('c-copy'),
    resetEl: $('c-reset'),
  });
  cardRender.rerender = () => page.render();
}
