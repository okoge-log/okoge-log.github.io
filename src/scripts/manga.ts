import { siteConfig } from '../config/site';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { type PreparedManga, loadMangaClient, prepareManga } from '../lib/manga';
import { thumbnailByName } from '../lib/thumbnail';
import { withBase } from '../lib/url';
import { createListPage } from './list-page';
import { $, collator, esc, progressiveOptions } from './list-ui';

const dateLabel = (d: string): string => (d ? `${d.slice(0, 7).replace('-', '年')}月` : '');

export async function initManga(): Promise<void> {
  const version = $('m-config').dataset.version ?? '';
  const [{ manga: entries, error }, { characters }, { units }] = await Promise.all([loadMangaClient(version), loadCharactersClient(), loadUnitsClient()]);
  if (error) {
    const el = $('m-error');
    el.textContent = error;
    el.classList.remove('hidden');
  }
  const manga = prepareManga(entries);

  const seriesNameById = new Map<string, string>();
  const authorNameById = new Map<string, string>();
  for (const m of manga) {
    m.seriesIds.forEach((id, i) => m.seriesNames[i] && seriesNameById.set(id, m.seriesNames[i]));
    m.authorIds.forEach((id, i) => m.authorNames[i] && authorNameById.set(id, m.authorNames[i]));
  }

  const flat = (get: (m: PreparedManga) => string[]) => new Set(manga.flatMap(get));
  const order = (names: Set<string>, preferred: string[]) => [
    ...preferred.filter((n) => names.has(n)),
    ...[...names].filter((n) => !preferred.includes(n)).sort(collator.compare),
  ];
  const medias = order(flat((m) => m.media), ['モバエム', 'サイスタ', 'ポプマス']);
  const tags = order(flat((m) => m.tags), []);
  const scenes = order(flat((m) => m.scene), []);
  const charNames = order(flat((m) => m.characters), characters.map((c) => c.name));
  const unitNames = order(flat((m) => m.units), units.map((u) => u.name));
  const authors = [...authorNameById].sort((a, b) => collator.compare(a[1], b[1]));
  const charOrder = new Map(characters.map((c, i) => [c.name, i]));
  const charIcon = (n: string) => {
    const src = thumbnailByName(n);
    return src ? `<img src="${esc(src)}" alt="" width="20" height="20" loading="lazy" class="mr-1 h-5 w-5 rounded-full bg-white object-cover" />` : '';
  };

  const itemHtml = (m: PreparedManga): string => {
    const who = m.mainCharacters[0] ?? m.characters[0] ?? '';
    const face = thumbnailByName(who);
    const sub = [dateLabel(m.date), m.media.join('・'), m.seriesNames[0]].filter(Boolean).join(' ・ ');
    const badges = [...m.tags, ...m.scene]
      .map((k) => `<span class="inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-1.5 py-0.5 text-[10px] leading-none text-stone-700">${esc(k)}</span>`)
      .join('');
    return `<li class="min-w-0">
  <a href="${esc(withBase(`/manga/${encodeURIComponent(m.id)}/`))}" class="card flex h-full items-start gap-2.5 px-3 py-2.5 no-underline transition hover:border-accent-300 hover:shadow">
    ${face ? `<img src="${esc(face)}" alt="" width="32" height="32" loading="lazy" class="mt-0.5 h-8 w-8 shrink-0 rounded-full bg-white object-cover" />` : '<span class="mt-0.5 h-8 w-8 shrink-0 rounded-full bg-stone-200" aria-hidden="true"></span>'}
    <span class="min-w-0">
      <span class="block break-words text-sm font-medium leading-snug text-stone-900">${esc(m.name)}</span>
      <span class="mt-0.5 block truncate text-[11px] text-stone-500">${esc(sub)}</span>
      ${m.authorNames.length ? `<span class="block truncate text-[11px] text-stone-600">作者: ${esc(m.authorNames.join('、'))}</span>` : ''}
      ${badges ? `<span class="mt-1 flex flex-wrap gap-1">${badges}</span>` : ''}
    </span>
  </a>
</li>`;
  };

  const firstChar = (m: PreparedManga) => charOrder.get((m.mainCharacters[0] ?? m.characters[0]) ?? '') ?? 999;
  createListPage<PreparedManga>({
    items: manga,
    haystack: (m) => m.haystack,
    renderItem: itemHtml,
    searchEl: $<HTMLInputElement>('m-search'),
    sortEl: $<HTMLSelectElement>('m-sort'),
    sorts: [
      { value: 'new', compare: (a, b) => (b.date || '').localeCompare(a.date || '') || a.order - b.order || collator.compare(a.name, b.name) },
      { value: 'old', compare: (a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.order - b.order || collator.compare(a.name, b.name) },
      { value: 'order', compare: (a, b) => a.order - b.order || collator.compare(a.name, b.name) },
      { value: 'name', compare: (a, b) => collator.compare(a.name, b.name) },
      { value: 'author', compare: (a, b) => collator.compare(a.authorNames[0] ?? '\uffff', b.authorNames[0] ?? '\uffff') || a.order - b.order || firstChar(a) - firstChar(b) },
    ],
    selects: [
      { param: 'author', el: $<HTMLSelectElement>('m-author'), options: authors.map(([value, label]) => ({ value, label })), test: (m, v) => m.authorIds.includes(v) },
      { param: 'scene', el: $<HTMLSelectElement>('m-scene'), options: scenes.map((s) => ({ value: s, label: s })), test: (m, v) => m.scene.includes(v) },
    ],
    toggles: [
      { param: 'withAuthor', el: $<HTMLInputElement>('m-with-author'), test: (m) => m.authorIds.length > 0 },
      { param: 'withLink', el: $<HTMLInputElement>('m-with-link'), test: (m) => /^https?:\/\//i.test(m.archiveUrl) },
    ],
    facets: [
      { param: 'media', el: $('m-medias'), values: medias, get: (m) => m.media },
      { param: 'tag', el: $('m-tags'), values: tags, get: (m) => m.tags },
      { param: 'character', el: $('m-characters'), values: charNames, get: (m) => m.characters, label: (n) => `${charIcon(n)}${esc(n)}` },
      { param: 'unit', el: $('m-units'), values: unitNames, get: (m) => m.units },
    ],
    hidden: [{ param: 'series', test: (m, id) => m.seriesIds.includes(id), describe: (id) => `シリーズ: ${esc(seriesNameById.get(id) ?? id)}` }],
    bannerEl: $('m-banner'),
    countEl: $('m-count'),
    countLabel: (m, t) => (m === t ? `全 ${t.toLocaleString()} 件` : `${m.toLocaleString()} 件ヒット(全 ${t.toLocaleString()} 件)`),
    gridEl: $('m-grid'),
    emptyEl: $('m-empty'),
    progressive: progressiveOptions('m', Number($('m-config').dataset.pageSize) || siteConfig.mangaPageSize),
    copyEl: $<HTMLButtonElement>('m-copy'),
    resetEl: $('m-reset'),
  });
}
