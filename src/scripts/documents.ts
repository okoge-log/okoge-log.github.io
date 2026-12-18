import { siteConfig } from '../config/site';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { type PreparedDocument, loadDocumentsClient, prepareDocuments } from '../lib/documents';
import { coverOf, placeholderNote, privateImagesEnabled } from '../lib/image-visibility';
import { CHARACTER_CHIP_CLASS, UNIT_CHIP_CLASS, characterSearchLabel, unitSearchLabel } from '../lib/search-chip';
import { thumbnailByName } from '../lib/thumbnail';
import { withBase } from '../lib/url';
import { createListPage } from './list-page';
import { applyDir, buildNotionSort } from './list-sort';
import { initListCardSize } from './list-card-size';
import { $, collator, detailOpenAttr, esc, progressiveOptions } from './list-ui';

export async function initDocuments(): Promise<void> {
  initListCardSize($('d-grid'), document.querySelector<HTMLElement>('[data-list-card-size]'));
  const version = $('d-config').dataset.version ?? '';
  const [{ documents: entries, error }, { characters }, { units }] = await Promise.all([
    loadDocumentsClient(version),
    loadCharactersClient(),
    loadUnitsClient(),
  ]);
  if (error) {
    const el = $('d-error');
    el.textContent = error;
    el.classList.remove('hidden');
  }
  const documents = prepareDocuments(entries);
  const placeholder = withBase('/images/placeholder.svg');

  const flat = (get: (d: PreparedDocument) => string[]) => new Set(documents.flatMap(get));
  const order = (names: Set<string>, preferred: string[]) => [
    ...preferred.filter((n) => names.has(n)),
    ...[...names].filter((n) => !preferred.includes(n)).sort(collator.compare),
  ];
  const tags = order(flat((d) => d.tags), ['背景・設定資料', 'アイテム']);
  const medias = order(flat((d) => d.media), []);
  const charNames = order(flat((d) => d.characters), characters.map((c) => c.name));
  const unitNames = order(flat((d) => d.units), units.map((u) => u.name));
  const categories = [...new Set(documents.map((d) => d.category).filter(Boolean))];
  const charOrder = new Map(characters.map((c, i) => [c.name, i]));
  const coverUrl = (d: PreparedDocument) => coverOf({ db: 'documents', id: d.id, publicImages: d.publicImages })?.url || '';

  const cardHtml = (d: PreparedDocument): string => {
    const url = coverUrl(d);
    const thumb = url
      ? `<img src="${esc(url)}" alt="" loading="lazy" decoding="async" data-img-fallback class="h-full w-full object-contain" />`
      : `<span class="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-center text-[11px] text-stone-500"><img src="${esc(placeholder)}" alt="" class="h-10 w-10 opacity-40" /><span>${placeholderNote()}</span></span>`;
    const badges = [...(d.category ? [d.category] : []), ...d.tags]
      .map((k) => `<span class="inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] leading-none text-stone-700">${esc(k)}</span>`)
      .join('');
    const who = d.characters.length === 1 ? d.characters[0] : d.characters.length > 1 ? `${d.characters[0]} ほか ${d.characters.length - 1} 名` : '';
    const face = d.characters.length === 1 ? thumbnailByName(d.characters[0]) : '';
    return `<li>
  <a href="${esc(withBase(`/documents/${encodeURIComponent(d.id)}/`))}" ${detailOpenAttr(d.name)} class="card group block h-full overflow-hidden no-underline transition hover:border-accent-300 hover:shadow">
    <span class="block aspect-[4/3] bg-stone-100">${thumb}</span>
    <span class="block p-3">
      <span class="flex flex-wrap items-center gap-1">${badges}</span>
      <span class="mt-1 block text-sm font-bold leading-snug text-stone-900 group-hover:text-accent-800">${esc(d.name)}</span>
      ${who ? `<span class="mt-1 flex items-center gap-1.5 text-xs text-stone-600">${face ? `<img src="${esc(face)}" alt="" width="20" height="20" loading="lazy" class="h-5 w-5 rounded-full bg-white object-cover" />` : ''}${esc(who)}</span>` : ''}
      ${d.text ? `<span class="mt-1 line-clamp-2 block text-[11px] leading-relaxed text-stone-500">${esc(d.text.replace(/\s+/g, ' '))}</span>` : ''}
    </span>
  </a>
</li>`;
  };

  const firstChar = (d: PreparedDocument) => charOrder.get(d.characters[0] ?? '') ?? 999;
  const sort = buildNotionSort<PreparedDocument>({
    keys: [
      { id: 'order', label: '元の並び', type: 'number' },
      { id: 'name', label: '名前', type: 'text' },
      { id: 'character', label: 'キャラクター', type: 'select' },
    ],
    presets: [
      { token: 'order', rules: [{ key: 'order', dir: 'asc' }], compare: (a, b) => a.order - b.order || collator.compare(a.name, b.name) },
      { token: 'name', rules: [{ key: 'name', dir: 'asc' }], compare: (a, b) => collator.compare(a.name, b.name) },
      { token: 'chara', rules: [{ key: 'character', dir: 'asc' }], compare: (a, b) => firstChar(a) - firstChar(b) || a.order - b.order },
    ],
    compareRules: (a, b, rules) => {
      for (const r of rules) {
        let c = 0;
        if (r.key === 'order') c = a.order - b.order;
        else if (r.key === 'name') c = collator.compare(a.name, b.name);
        else if (r.key === 'character') c = firstChar(a) - firstChar(b);
        const directed = applyDir(r.dir, c);
        if (directed) return directed;
      }
      return a.order - b.order || collator.compare(a.name, b.name);
    },
  });
  // 「画像あり」は、この環境で実際に表示できる画像が1件でもあるときだけ出す (公開ビルドで個人用画像の有無を示さないため)
  const withImagesEl = $<HTMLInputElement>('d-with-images');
  const hasShownImages = privateImagesEnabled() || documents.some((d) => !!coverUrl(d));
  if (!hasShownImages) withImagesEl.closest('label')?.classList.add('hidden');
  const withImagesToggle = hasShownImages ? [{ param: 'withImages', el: withImagesEl, test: (d: PreparedDocument) => !!coverUrl(d) }] : [];

  const page = createListPage<PreparedDocument>({
    items: documents,
    haystack: (d) => d.haystack,
    renderItem: cardHtml,
    searchEl: $<HTMLInputElement>('d-search'),
    sorts: sort.sorts,
    customSort: sort.customSort,
    selects: [{ param: 'category', el: $<HTMLSelectElement>('d-category'), options: categories.map((c) => ({ value: c, label: c })), test: (d, v) => d.category === v }],
    toggles: [
      ...withImagesToggle,
      { param: 'withText', el: $<HTMLInputElement>('d-with-text'), test: (d) => d.text !== '' },
    ],
    facets: [
      { param: 'tag', el: $('d-tags'), values: tags, get: (d) => d.tags, title: 'タグ' },
      { param: 'media', el: $('d-medias'), values: medias, get: (d) => d.media, title: '媒体' },
      { param: 'character', el: $('d-characters'), values: charNames, get: (d) => d.characters, chipClass: CHARACTER_CHIP_CLASS, label: characterSearchLabel, title: 'キャラクター' },
      { param: 'unit', el: $('d-units'), values: unitNames, get: (d) => d.units, chipClass: UNIT_CHIP_CLASS, label: unitSearchLabel, title: 'ユニット' },
    ],
    hidden: [],
    bannerEl: $('d-banner'),
    summaryEl: $('d-summary'),
    countEl: $('d-count'),
    countLabel: (m, t) => (m === t ? `全 ${t} 件` : `${m} 件ヒット(全 ${t} 件)`),
    gridEl: $('d-grid'),
    emptyEl: $('d-empty'),
    progressive: progressiveOptions('d', Number($('d-config').dataset.pageSize) || siteConfig.documentsPageSize),
    copyEl: $<HTMLButtonElement>('d-copy'),
    resetEl: $('d-reset'),
  });
  sort.attach('d', page, $('d-reset'));
}
