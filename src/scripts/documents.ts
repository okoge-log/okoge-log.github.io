import { siteConfig } from '../config/site';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { type PreparedDocument, loadDocumentsClient, prepareDocuments } from '../lib/documents';
import { coverOf, placeholderNote, privateImagesEnabled } from '../lib/image-visibility';
import { thumbnailByName } from '../lib/thumbnail';
import { withBase } from '../lib/url';
import { createListPage } from './list-page';
import { $, collator, esc } from './list-ui';
import { createLocalImages } from './local-images';

export async function initDocuments(): Promise<void> {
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
  const view: { rerender: () => void } = { rerender: () => {} };
  const local = createLocalImages({
    prefix: 'local',
    keys: () => documents.map((d) => `${d.id}/1`),
    onChange: () => view.rerender(),
  });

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
  const charIcon = (n: string) => {
    const src = thumbnailByName(n);
    return src ? `<img src="${esc(src)}" alt="" width="20" height="20" loading="lazy" class="mr-1 h-5 w-5 rounded-full bg-white object-cover" />` : '';
  };

  const coverUrl = (d: PreparedDocument) =>
    local.get(`${d.id}/1`) || coverOf({ db: 'documents', id: d.id, publicImages: d.publicImages })?.url || '';

  const cardHtml = (d: PreparedDocument): string => {
    const url = coverUrl(d);
    const isLocal = !!local.get(`${d.id}/1`);
    const thumb = url
      ? `<img src="${esc(url)}" alt="" loading="lazy" decoding="async" data-img-fallback class="h-full w-full object-contain" />`
      : `<span class="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-center text-[11px] text-stone-500"><img src="${esc(placeholder)}" alt="" class="h-10 w-10 opacity-40" /><span>${placeholderNote()}</span></span>`;
    const badges = [...(d.category ? [d.category] : []), ...d.tags]
      .map((k) => `<span class="inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] leading-none text-stone-700">${esc(k)}</span>`)
      .join('');
    const who = d.characters.length === 1 ? d.characters[0] : d.characters.length > 1 ? `${d.characters[0]} ほか ${d.characters.length - 1} 名` : '';
    const face = d.characters.length === 1 ? thumbnailByName(d.characters[0]) : '';
    return `<li>
  <a href="${esc(withBase(`/documents/${encodeURIComponent(d.id)}/`))}" class="card group block h-full overflow-hidden no-underline transition hover:border-accent-300 hover:shadow">
    <span class="block aspect-[4/3] bg-stone-100">${thumb}</span>
    <span class="block p-3">
      <span class="flex flex-wrap items-center gap-1">${badges}</span>
      <span class="mt-1 block text-sm font-bold leading-snug text-stone-900 group-hover:text-accent-800">${esc(d.name)}</span>
      ${who ? `<span class="mt-1 flex items-center gap-1.5 text-xs text-stone-600">${face ? `<img src="${esc(face)}" alt="" width="20" height="20" loading="lazy" class="h-5 w-5 rounded-full bg-white object-cover" />` : ''}${esc(who)}</span>` : ''}
      ${d.text ? `<span class="mt-1 line-clamp-2 block text-[11px] leading-relaxed text-stone-500">${esc(d.text.replace(/\s+/g, ' '))}</span>` : ''}
      ${isLocal ? '<span class="mt-0.5 block text-[11px] text-accent-700">ローカル画像</span>' : ''}
    </span>
  </a>
</li>`;
  };

  const firstChar = (d: PreparedDocument) => charOrder.get(d.characters[0] ?? '') ?? 999;
  // 「画像あり」は、この環境で実際に表示できる画像が1件でもあるときだけ出す (公開ビルドで個人用画像の有無を示さないため)
  const withImagesEl = $<HTMLInputElement>('d-with-images');
  const hasShownImages = privateImagesEnabled() || documents.some((d) => !!coverUrl(d));
  if (!hasShownImages) withImagesEl.closest('label')?.classList.add('hidden');
  const withImagesToggle = hasShownImages ? [{ param: 'withImages', el: withImagesEl, test: (d: PreparedDocument) => !!coverUrl(d) }] : [];

  const page = createListPage<PreparedDocument>({
    items: documents,
    pageSize: Number($('d-config').dataset.pageSize) || siteConfig.documentsPageSize,
    haystack: (d) => d.haystack,
    renderItem: cardHtml,
    searchEl: $<HTMLInputElement>('d-search'),
    sortEl: $<HTMLSelectElement>('d-sort'),
    sorts: [
      { value: 'order', compare: (a, b) => a.order - b.order || collator.compare(a.name, b.name) },
      { value: 'name', compare: (a, b) => collator.compare(a.name, b.name) },
      { value: 'chara', compare: (a, b) => firstChar(a) - firstChar(b) || a.order - b.order },
    ],
    selects: [{ param: 'category', el: $<HTMLSelectElement>('d-category'), options: categories.map((c) => ({ value: c, label: c })), test: (d, v) => d.category === v }],
    toggles: [
      ...withImagesToggle,
      { param: 'withText', el: $<HTMLInputElement>('d-with-text'), test: (d) => d.text !== '' },
    ],
    facets: [
      { param: 'tag', el: $('d-tags'), values: tags, get: (d) => d.tags },
      { param: 'media', el: $('d-medias'), values: medias, get: (d) => d.media },
      { param: 'character', el: $('d-characters'), values: charNames, get: (d) => d.characters, label: (n) => `${charIcon(n)}${esc(n)}` },
      { param: 'unit', el: $('d-units'), values: unitNames, get: (d) => d.units },
    ],
    hidden: [],
    bannerEl: $('d-banner'),
    countEl: $('d-count'),
    countLabel: (m, t, info) => (m === t ? `全 ${t} 件${info}` : `${m} 件ヒット(全 ${t} 件)${info}`),
    gridEl: $('d-grid'),
    emptyEl: $('d-empty'),
    pagerEl: $('d-pagination'),
    copyEl: $<HTMLButtonElement>('d-copy'),
    resetEl: $('d-reset'),
  });
  view.rerender = () => page.render();
}
