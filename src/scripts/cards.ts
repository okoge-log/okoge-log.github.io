import { siteConfig } from '../config/site';
import { type PreparedCard, loadCardsClient, prepareCards, rarityRank, RARITY_ORDER } from '../lib/cards';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { loadCostumeTypesClient } from '../lib/costumes';
import { coverOf, placeholderNote, privateImagesEnabled } from '../lib/image-visibility';
import { thumbnailByName } from '../lib/thumbnail';
import { withBase } from '../lib/url';
import { createListPage } from './list-page';
import { $, collator, esc } from './list-ui';
import { createLocalImages } from './local-images';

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
  const version = $('k-config').dataset.version ?? '';
  const typesVersion = $('k-config').dataset.typesVersion ?? '';
  const [{ cards: entries, error }, { characters }, { units }, typesRes] = await Promise.all([
    loadCardsClient(version),
    loadCharactersClient(),
    loadUnitsClient(),
    new URLSearchParams(location.search).has('costumeType') ? loadCostumeTypesClient(typesVersion) : Promise.resolve({ types: [], error: undefined }),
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
  const view: { rerender: () => void } = { rerender: () => {} };
  const local = createLocalImages({
    prefix: 'local',
    keys: () => cards.map((c) => `${c.id}/1`),
    onChange: () => view.rerender(),
  });

  const flat = (get: (c: PreparedCard) => string[]) => new Set(cards.flatMap(get));
  const order = (names: Set<string>, preferred: string[]) => [
    ...preferred.filter((n) => names.has(n)),
    ...[...names].filter((n) => !preferred.includes(n)).sort(collator.compare),
  ];
  const rarities = [...RARITY_ORDER].reverse().filter((r) => cards.some((c) => c.rarity === r));
  const medias = order(new Set(cards.map((c) => c.media).filter(Boolean)), ['モバエム', 'エムステ', 'サイスタ', 'ツアマス']);
  const charNames = order(flat((c) => c.characters), characters.map((c) => c.name));
  const unitNames = order(flat((c) => c.units), units.map((u) => u.name));
  const charOrder = new Map(characters.map((c, i) => [c.name, i]));
  const charIcon = (n: string) => {
    const src = thumbnailByName(n);
    return src ? `<img src="${esc(src)}" alt="" width="20" height="20" loading="lazy" class="mr-1 h-5 w-5 rounded-full bg-white object-cover" />` : '';
  };

  const coverUrl = (c: PreparedCard) =>
    local.get(`${c.id}/1`) || coverOf({ db: 'cards', id: c.id, })?.url || '';

  const cardHtml = (c: PreparedCard): string => {
    const url = coverUrl(c);
    const isLocal = !!local.get(`${c.id}/1`);
    const thumb = url
      ? `<img src="${esc(url)}" alt="" loading="lazy" decoding="async" data-img-fallback class="h-full w-full object-contain" />`
      : `<span class="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-center text-[11px] text-stone-500"><img src="${esc(placeholder)}" alt="" class="h-8 w-8 opacity-40" /><span>${placeholderNote()}</span></span>`;
    const who = c.mainCharacters.length ? c.mainCharacters : c.characters;
    const label = who.length === 1 ? who[0] : who.length > 1 ? `${who[0]} ほか ${who.length - 1} 名` : '';
    const face = who.length === 1 ? thumbnailByName(who[0]) : '';
    const sub = [c.date ? c.date.slice(0, 7).replace('-', '年') + '月' : '', c.media].filter(Boolean).join(' ・ ');
    return `<li>
  <a href="${esc(withBase(`/cards/${encodeURIComponent(c.id)}/`))}" class="card group block h-full overflow-hidden no-underline transition hover:border-accent-300 hover:shadow">
    <span class="relative block aspect-[4/3] bg-stone-100">${thumb}${c.rarity ? `<span class="absolute left-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold leading-none ${rarityClass(c.rarity)}">${esc(c.rarity)}</span>` : ''}</span>
    <span class="block p-3">
      <span class="block text-sm font-bold leading-snug text-stone-900 group-hover:text-accent-800">${esc(c.name)}</span>
      ${label ? `<span class="mt-1 flex items-center gap-1.5 text-xs text-stone-600">${face ? `<img src="${esc(face)}" alt="" width="20" height="20" loading="lazy" class="h-5 w-5 rounded-full bg-white object-cover" />` : ''}${esc(label)}</span>` : ''}
      <span class="mt-0.5 block truncate text-[11px] text-stone-500">${esc(sub)}${c.seriesNames[0] ? ` ・ ${esc(c.seriesNames[0])}` : ''}${isLocal ? ' ・ <span class="text-accent-700">ローカル画像</span>' : ''}</span>
      ${c.role ? `<span class="mt-1 block text-[11px] text-stone-500">役: ${esc(c.role)}</span>` : ''}
    </span>
  </a>
</li>`;
  };

  const firstChar = (c: PreparedCard) => charOrder.get((c.mainCharacters[0] ?? c.characters[0]) ?? '') ?? 999;
  const byDate = (dir: 1 | -1) => (a: PreparedCard, b: PreparedCard) =>
    dir * ((a.date || (dir === 1 ? '9999' : '0000')).localeCompare(b.date || (dir === 1 ? '9999' : '0000'))) || a.order - b.order;
  // 「画像あり」は、この環境で実際に表示できる画像が1件でもあるときだけ出す (公開ビルドで個人用画像の有無を示さないため)
  const withImagesEl = $<HTMLInputElement>('k-with-images');
  const hasShownImages = privateImagesEnabled() || cards.some((c) => !!coverUrl(c));
  if (!hasShownImages) withImagesEl.closest('label')?.classList.add('hidden');
  const withImagesToggle = hasShownImages ? [{ param: 'withImages', el: withImagesEl, test: (c: PreparedCard) => !!coverUrl(c) }] : [];

  const page = createListPage<PreparedCard>({
    items: cards,
    pageSize: Number($('k-config').dataset.pageSize) || siteConfig.cardsPageSize,
    haystack: (c) => c.haystack,
    renderItem: cardHtml,
    searchEl: $<HTMLInputElement>('k-search'),
    sortEl: $<HTMLSelectElement>('k-sort'),
    sorts: [
      { value: 'new', compare: byDate(-1) },
      { value: 'old', compare: byDate(1) },
      { value: 'series', compare: (a, b) => collator.compare(a.seriesNames[0] ?? '\uffff', b.seriesNames[0] ?? '\uffff') || byDate(1)(a, b) },
      { value: 'rarity', compare: (a, b) => rarityRank(b.rarity) - rarityRank(a.rarity) || byDate(-1)(a, b) },
      { value: 'chara', compare: (a, b) => firstChar(a) - firstChar(b) || byDate(-1)(a, b) },
      { value: 'name', compare: (a, b) => collator.compare(a.name, b.name) },
    ],
    toggles: [
      ...withImagesToggle,
      { param: 'withCostume', el: $<HTMLInputElement>('k-with-costume'), test: (c) => c.costumeIds.length > 0 },
      { param: 'withRole', el: $<HTMLInputElement>('k-with-role'), test: (c) => c.role !== '' },
    ],
    facets: [
      { param: 'rarity', el: $('k-rarities'), values: rarities, get: (c) => [c.rarity] },
      { param: 'media', el: $('k-medias'), values: medias, get: (c) => [c.media] },
      { param: 'character', el: $('k-characters'), values: charNames, get: (c) => c.characters, label: (n) => `${charIcon(n)}${esc(n)}` },
      { param: 'unit', el: $('k-units'), values: unitNames, get: (c) => c.units },
    ],
    hidden: [
      { param: 'series', test: (c, id) => c.seriesIds.includes(id), describe: (id) => `シリーズ: ${esc(seriesNameById.get(id) ?? id)}` },
      { param: 'costume', test: (c, id) => c.costumeIds.includes(id), describe: () => '衣装・立ち絵に紐づくカード' },
      { param: 'costumeType', test: (c, id) => c.costumeTypeIds.includes(id), describe: (id) => `衣装: ${esc(typeNameById.get(id) ?? id)}` },
    ],
    bannerEl: $('k-banner'),
    countEl: $('k-count'),
    countLabel: (m, t, info) => (m === t ? `全 ${t.toLocaleString()} 件${info}` : `${m.toLocaleString()} 件ヒット(全 ${t.toLocaleString()} 件)${info}`),
    gridEl: $('k-grid'),
    emptyEl: $('k-empty'),
    pagerEl: $('k-pagination'),
    copyEl: $<HTMLButtonElement>('k-copy'),
    resetEl: $('k-reset'),
  });
  view.rerender = () => page.render();
}
