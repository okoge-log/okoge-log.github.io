import { siteConfig } from '../config/site';
import { changePartners, foldChangePairs } from '../lib/card-change';
import { CARD_DEFAULT_RULES, CARD_DEFAULT_SORT, CARD_MEDIA_ORDER, CARD_SORT_KEYS, compareCards } from '../lib/card-sort';
import { type PreparedCard, loadCardsClient, prepareCards, RARITY_ORDER } from '../lib/cards';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { loadCostumeTypesClient } from '../lib/costumes';
import { pageIcon } from '../lib/entry-icon-view';
import { categoryClass } from '../lib/notion-colors';
import { coverOf, placeholderNote, privateImagesEnabled } from '../lib/image-visibility';
import { renderWikiViewLinks } from '../lib/story-view-link';
import { formatDate } from '../lib/stories';
import { thumbnailByName } from '../lib/thumbnail';
import { encodeSortParam, parseSortToken, rulesFromSortParam } from '../lib/notion-sort';
import { withBase } from '../lib/url';
import { createListPage } from './list-page';
import { initListCardSize } from './list-card-size';
import { createNotionSortPopup } from './notion-sort-popup';
import { $, collator, detailOpenAttr, esc, progressiveOptions } from './list-ui';

const RARITY_STYLE: Record<string, string> = {
  N: 'bg-stone-200 text-stone-700',
  R: 'bg-sky-100 text-sky-800',
  SR: 'bg-amber-100 text-amber-800',
  SSR: 'bg-fuchsia-100 text-fuchsia-800',
  EX: 'bg-rose-100 text-rose-800',
  CP: 'bg-emerald-100 text-emerald-800',
};
const rarityClass = (r: string) => RARITY_STYLE[r.replace('+', '')] ?? 'bg-stone-100 text-stone-700';

export async function initCards(): Promise<void> {
  initListCardSize($('k-grid'), document.querySelector<HTMLElement>('[data-list-card-size]'));
  const version = $('k-config').dataset.version ?? '';
  const typesVersion = $('k-config').dataset.typesVersion ?? '';
  const [{ cards: entries, error }, { characters }, { units }, typesRes] = await Promise.all([
    loadCardsClient(version),
    loadCharactersClient(),
    loadUnitsClient(),
    loadCostumeTypesClient(typesVersion),
  ]);
  const typeNameById = new Map(typesRes.types.map((t) => [t.id, t.name]));
  if (error) {
    const el = $('k-error');
    el.textContent = error;
    el.classList.remove('hidden');
  }
  const cards = prepareCards(entries);
  const seriesNameById = new Map<string, string>();
  for (const c of cards) c.seriesIds.forEach((id, i) => c.seriesNames[i] && seriesNameById.set(id, c.seriesNames[i]));

  const placeholder = withBase('/images/placeholder.svg');

  const flat = (get: (c: PreparedCard) => string[]) => new Set(cards.flatMap(get));
  const order = (names: Set<string>, preferred: string[]) => [
    ...preferred.filter((n) => names.has(n)),
    ...[...names].filter((n) => !preferred.includes(n)).sort(collator.compare),
  ];
  const rarities = [...RARITY_ORDER].reverse().filter((r) => cards.some((c) => c.rarity === r));
  const medias = order(new Set(cards.map((c) => c.media).filter(Boolean)), [...CARD_MEDIA_ORDER]);
  const charNames = order(flat((c) => c.characters), characters.map((c) => c.name));
  const unitNames = order(flat((c) => c.units), units.map((u) => u.name));
  const unitColor = new Map(units.map((u) => [u.name, u.color]));
  const charIcon = (n: string) => {
    const src = thumbnailByName(n);
    return src ? `<img src="${esc(src)}" alt="" width="20" height="20" loading="lazy" class="mr-1 h-5 w-5 rounded-full bg-white object-cover" />` : '';
  };

  const coverUrl = (c: PreparedCard) => coverOf({ db: 'cards', id: c.id })?.url || '';
  const relIcon = 'mt-px h-3.5 w-3.5';
  const relLink = (href: string, icon: 'series' | 'costume', label: string) =>
    `<a href="${esc(href)}" class="flex items-start gap-1.5 text-xs leading-snug text-stone-700 no-underline hover:text-accent-800">${pageIcon(icon, relIcon)}<span class="min-w-0">${esc(label)}</span></a>`;

  const partners = changePartners(cards);
  const groupTotal = foldChangePairs(cards, partners).length;
  const pairEl = $<HTMLInputElement>('k-pair');
  pairEl.checked = new URLSearchParams(location.search).get('pair') === '1';
  /** この描画で、チェンジ後を同じ枠に含めるチェンジ前の id */
  let pairedIds = new Set<string>();

  const thumbBlock = (c: PreparedCard) => {
    const url = coverUrl(c);
    return url
      ? `<img src="${esc(url)}" alt="" loading="lazy" decoding="async" data-img-fallback class="h-full w-full object-contain" />`
      : `<span class="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-center text-[11px] text-stone-500"><img src="${esc(placeholder)}" alt="" class="h-10 w-10 opacity-40" /><span>${placeholderNote()}</span></span>`;
  };
  const typeLinks = (c: PreparedCard) =>
    c.costumeTypeIds
      .map((id) => {
        const name = typeNameById.get(id);
        return name ? relLink(withBase(`/costume-types/${encodeURIComponent(id)}/`), 'costume', name) : '';
      })
      .join('');

  const faceImg = (n: string) => {
    const src = thumbnailByName(n);
    return src ? `<img src="${esc(src)}" alt="" width="20" height="20" loading="lazy" class="h-5 w-5 rounded-full bg-white object-cover" />` : '';
  };
  const characterLines = (c: PreparedCard) => {
    const rest = c.characters.filter((n) => !c.mainCharacters.includes(n));
    const names = (list: string[]) => list.map((n) => `<span class="inline-flex items-center gap-1">${faceImg(n)}${esc(n)}</span>`).join('');
    const main = c.mainCharacters.length
      ? `<span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-600">${rest.length ? '<span class="text-[11px] text-stone-400">メイン</span>' : ''}${names(c.mainCharacters)}</span>`
      : '';
    const appearing = rest.length
      ? `<span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-600"><span class="text-[11px] text-stone-400">登場</span>${names(rest)}</span>`
      : !c.mainCharacters.length && c.characters.length
        ? `<span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-600">${names(c.characters)}</span>`
        : '';
    return `${main}${appearing}`;
  };

  const pairHalf = (c: PreparedCard) => {
    const href = withBase(`/cards/${encodeURIComponent(c.id)}/`);
    return `<a href="${esc(href)}" ${detailOpenAttr(c.name)} class="relative block aspect-[4/3] bg-stone-100 no-underline">
      ${thumbBlock(c)}
      ${c.rarity ? `<span class="absolute right-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold leading-none ${rarityClass(c.rarity)}">${esc(c.rarity)}</span>` : ''}
    </a>`;
  };

  const pairHtml = (base: PreparedCard, plus: PreparedCard): string => {
    const series = base.seriesIds.map((id, i) => relLink(withBase(`/series/${encodeURIComponent(id)}/`), 'series', base.seriesNames[i] || id)).join('');
    const types = [...new Set([...base.costumeTypeIds, ...plus.costumeTypeIds])]
      .map((id) => {
        const name = typeNameById.get(id);
        return name ? relLink(withBase(`/costume-types/${encodeURIComponent(id)}/`), 'costume', name) : '';
      })
      .join('');
    const dateLine = base.date ? `<span class="text-[11px] text-stone-500">${esc(formatDate(base.date))}</span>` : '';
    const textLine = base.text ? `<span class="line-clamp-3 whitespace-pre-line text-[11px] leading-relaxed text-stone-500">${esc(base.text)}</span>` : '';
    const detailHref = withBase(`/cards/${encodeURIComponent(base.id)}/`);
    const plusWiki = plus.wikiUrl && plus.wikiUrl !== base.wikiUrl ? renderWikiViewLinks(plus.wikiUrl, withBase(`/cards/${encodeURIComponent(plus.id)}/`)) : '';
    return `<li class="card group flex h-full flex-col overflow-hidden transition hover:border-accent-300 hover:shadow">
  <div class="grid grid-cols-2 divide-x divide-stone-200">${pairHalf(base)}${pairHalf(plus)}</div>
  <a href="${esc(detailHref)}" ${detailOpenAttr(base.name)} class="block no-underline">
    <span class="block px-3 pt-3 font-bold leading-snug text-stone-900 group-hover:text-accent-800">${esc(base.name)}</span>
  </a>
  <div class="flex flex-1 flex-col gap-1 px-3 pt-1.5 pb-3">
    <div data-card-more class="flex flex-col gap-1">
      ${series}
      ${base.media ? `<span class="flex flex-wrap gap-1"><span class="inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] leading-none text-stone-700">${esc(base.media)}</span></span>` : ''}
    </div>
    ${characterLines(base)}
    <div data-card-more class="flex flex-col gap-1">
      ${textLine}
      ${base.role ? `<span class="text-[11px] text-stone-500">役: ${esc(base.role)}</span>` : ''}
      ${dateLine}
      ${types}
    </div>
  </div>
  <div data-card-more>${renderWikiViewLinks(base.wikiUrl, detailHref)}${plusWiki}</div>
</li>`;
  };

  const cardHtml = (c: PreparedCard): string => {
    const thumb = thumbBlock(c);
    const series = c.seriesIds.map((id, i) => relLink(withBase(`/series/${encodeURIComponent(id)}/`), 'series', c.seriesNames[i] || id)).join('');
    const types = typeLinks(c);
    const badges = [
      c.rarity ? `<span class="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold leading-none ${rarityClass(c.rarity)}">${esc(c.rarity)}</span>` : '',
      c.media ? `<span class="inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] leading-none text-stone-700">${esc(c.media)}</span>` : '',
    ]
      .filter(Boolean)
      .join('');
    const dateLine = c.date ? `<span class="text-[11px] text-stone-500">${esc(formatDate(c.date))}</span>` : '';
    const textLine = c.text ? `<span class="line-clamp-3 whitespace-pre-line text-[11px] leading-relaxed text-stone-500">${esc(c.text)}</span>` : '';
    const detailHref = withBase(`/cards/${encodeURIComponent(c.id)}/`);
    return `<li class="card group flex h-full flex-col overflow-hidden transition hover:border-accent-300 hover:shadow">
  <a href="${esc(detailHref)}" ${detailOpenAttr(c.name)} class="block no-underline">
    <span class="block aspect-[4/3] bg-stone-100">${thumb}</span>
    <span class="block px-3 pt-3 font-bold leading-snug text-stone-900 group-hover:text-accent-800">${esc(c.name)}</span>
  </a>
  <div class="flex flex-1 flex-col gap-1 px-3 pt-1.5 pb-3">
    <div data-card-more class="flex flex-col gap-1">
      ${series}
      ${badges ? `<span class="flex flex-wrap gap-1">${badges}</span>` : ''}
    </div>
    ${characterLines(c)}
    <div data-card-more class="flex flex-col gap-1">
      ${textLine}
      ${c.role ? `<span class="text-[11px] text-stone-500">役: ${esc(c.role)}</span>` : ''}
      ${dateLine}
      ${types}
    </div>
  </div>
  <div data-card-more>${renderWikiViewLinks(c.wikiUrl, detailHref)}</div>
</li>`;
  };

  // 「画像あり」は、この環境で実際に表示できる画像が1件でもあるときだけ出す (公開ビルドで個人用画像の有無を示さないため)
  const withImagesEl = $<HTMLInputElement>('k-with-images');
  const hasShownImages = privateImagesEnabled() || cards.some((c) => !!coverUrl(c));
  if (!hasShownImages) withImagesEl.closest('label')?.classList.add('hidden');
  const withImagesToggle = hasShownImages ? [{ param: 'withImages', el: withImagesEl, test: (c: PreparedCard) => !!coverUrl(c) }] : [];

  const characterNo = new Map(characters.flatMap((c) => (c.no === null ? [] : [[c.name, c.no] as [string, number]])));
  const sortCtx = { characterNo };
  const initialRules = rulesFromSortParam(new URLSearchParams(location.search).get('sort'), CARD_SORT_KEYS, CARD_DEFAULT_RULES);
  const initialSort = encodeSortParam(initialRules, CARD_DEFAULT_RULES) || CARD_DEFAULT_SORT;
  const page = createListPage<PreparedCard>({
    items: cards,
    haystack: (c) => c.haystack,
    renderItem: (c) => {
      const plus = pairedIds.has(c.id) ? partners.get(c.id) : undefined;
      return plus ? pairHtml(c, plus) : cardHtml(c);
    },
    present: (matched) => {
      if (!pairEl.checked) {
        pairedIds = new Set();
        return matched;
      }
      const ids = new Set(matched.map((c) => c.id));
      pairedIds = new Set();
      for (const c of matched) {
        const other = partners.get(c.id);
        if (other && !c.rarity.endsWith('+') && ids.has(other.id)) pairedIds.add(c.id);
      }
      return foldChangePairs(matched, partners);
    },
    searchEl: $<HTMLInputElement>('k-search'),
    sorts: [{ value: CARD_DEFAULT_SORT, compare: (a, b) => compareCards(a, b, CARD_DEFAULT_RULES, sortCtx) }],
    customSort: {
      parse: (value) => {
        const rules = parseSortToken(value, CARD_SORT_KEYS);
        if (!rules) return null;
        return (a, b) => compareCards(a, b, rules, sortCtx);
      },
    },
    toggles: [
      ...withImagesToggle,
      { param: 'withCostume', el: $<HTMLInputElement>('k-with-costume'), test: (c) => c.costumeIds.length > 0 },
      { param: 'withRole', el: $<HTMLInputElement>('k-with-role'), test: (c) => c.role !== '' },
    ],
    facets: [
      { param: 'rarity', el: $('k-rarities'), values: rarities, get: (c) => [c.rarity] },
      { param: 'media', el: $('k-medias'), values: medias, get: (c) => [c.media], title: 'メディア' },
      { param: 'character', el: $('k-characters'), values: charNames, get: (c) => c.characters, label: (n) => `${charIcon(n)}${esc(n)}` },
      {
        param: 'unit',
        el: $('k-units'),
        values: unitNames,
        get: (c) => c.units,
        chipClass: '!pl-2 gap-1.5',
        label: (n) => `<span aria-hidden="true" class="inline-block h-3 w-3 shrink-0 rounded-full border ${categoryClass(unitColor.get(n))}"></span>${esc(n)}`,
      },
    ],
    hidden: [
      { param: 'series', test: (c, id) => c.seriesIds.includes(id), describe: (id) => `シリーズ: ${esc(seriesNameById.get(id) ?? id)}` },
      { param: 'costume', test: (c, id) => c.costumeIds.includes(id), describe: () => '衣装＆立ち絵に紐づくカード' },
      { param: 'costumeType', test: (c, id) => c.costumeTypeIds.includes(id), describe: (id) => `衣装: ${esc(typeNameById.get(id) ?? id)}` },
    ],
    bannerEl: $('k-banner'),
    summaryEl: $('k-summary'),
    gridEl: $('k-grid'),
    emptyEl: $('k-empty'),
    progressive: progressiveOptions('k', Number($('k-config').dataset.pageSize) || siteConfig.cardsPageSize),
    copyEl: $<HTMLButtonElement>('k-copy'),
    resetEl: $('k-reset'),
    afterRender: () => {
      const params = new URLSearchParams(location.search);
      if (pairEl.checked) params.set('pair', '1');
      else params.delete('pair');
      const qs = params.toString();
      history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
    },
  });
  pairEl.addEventListener('change', () => page.render());
  const sortPopup = createNotionSortPopup({
    button: $<HTMLButtonElement>('k-sort-btn'),
    anchor: $('k-sort-wrap'),
    keys: CARD_SORT_KEYS,
    allowAdd: false,
    defaultRules: CARD_DEFAULT_RULES,
    initialRules,
    onChange: (rules) => {
      page.setSort(encodeSortParam(rules, CARD_DEFAULT_RULES) || CARD_DEFAULT_SORT);
    },
  });
  if (initialSort !== CARD_DEFAULT_SORT) page.setSort(initialSort);
  $('k-reset').addEventListener('click', () => sortPopup.setRules(CARD_DEFAULT_RULES.map((r) => ({ ...r }))));
}
