import { siteConfig } from '../config/site';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { coverOf } from '../lib/image-visibility';
import { type PreparedAlbum, dateLabel, loadAlbumsClient, pickLink, prepareAlbums, thumbHtml } from '../lib/music';
import { withBase } from '../lib/url';
import { createListPage } from './list-page';
import { $, collator, esc } from './list-ui';

export async function initAlbums(): Promise<void> {
  const cfg = $('a-config').dataset;
  const [{ albums: entries, error }, { characters }, { units }] = await Promise.all([loadAlbumsClient(cfg.version ?? ''), loadCharactersClient(), loadUnitsClient()]);
  if (error) {
    const el = $('a-error');
    el.textContent = error;
    el.classList.remove('hidden');
  }
  const albums = prepareAlbums(entries);

  const jacketOf = (a: PreparedAlbum) => coverOf({ db: 'albums', id: a.id })?.url ?? '';

  const seriesFirst = new Map<string, string>();
  for (const a of albums) for (const n of a.seriesNames) if (!seriesFirst.has(n) || (a.date && a.date < (seriesFirst.get(n) as string))) seriesFirst.set(n, a.date || '9999');
  const seriesNames = [...seriesFirst].sort((x, y) => x[1].localeCompare(y[1]) || collator.compare(x[0], y[0])).map(([n]) => n);
  const charSet = new Set(albums.flatMap((a) => a.characters));
  const unitSet = new Set(albums.flatMap((a) => a.units));
  const charNames = [...characters.map((c) => c.name).filter((n) => charSet.has(n)), ...[...charSet].filter((n) => !characters.some((c) => c.name === n)).sort(collator.compare)];
  const unitNames = [...units.map((u) => u.name).filter((n) => unitSet.has(n)), ...[...unitSet].filter((n) => !units.some((u) => u.name === n)).sort(collator.compare)];

  const chip = (t: string) => `<span class="inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] leading-none text-stone-700">${esc(t)}</span>`;
  const itemHtml = (a: PreparedAlbum): string => {
    const who = a.units.length ? a.units.join(' / ') : a.characters.length === 1 ? a.characters[0] : a.characters.length > 1 ? `${a.characters[0]} ほか ${a.characters.length - 1} 名` : '';
    return `<li class="card relative flex items-start gap-3 p-3 transition hover:border-accent-300 hover:shadow">
  ${thumbHtml({ link: pickLink(a, a.url), jacket: jacketOf(a), esc, size: 'h-20 w-20' })}
  <a href="${esc(withBase(`/albums/${encodeURIComponent(a.id)}/`))}" class="min-w-0 flex-1 no-underline after:absolute after:inset-0 after:content-['']">
    <span class="block text-sm font-bold leading-snug text-stone-900">${esc(a.name)}</span>
    <span class="mt-1 flex flex-wrap items-center gap-1">${a.seriesNames.map(chip).join('')}${a.songIds.length ? chip(`${a.songIds.length}曲`) : ''}</span>
    ${who ? `<span class="mt-1 block truncate text-xs text-stone-700">${esc(who)}</span>` : ''}
    ${a.date ? `<span class="mt-0.5 block text-[11px] text-stone-500">${esc(dateLabel(a.date))}</span>` : ''}
  </a>
</li>`;
  };

  const byDate = (dir: 1 | -1) => (a: PreparedAlbum, b: PreparedAlbum) =>
    dir * (a.date || (dir === 1 ? '9999' : '0000')).localeCompare(b.date || (dir === 1 ? '9999' : '0000')) || dir * (a.order - b.order) || collator.compare(a.name, b.name);

  createListPage<PreparedAlbum>({
    items: albums,
    pageSize: Number(cfg.pageSize) || siteConfig.albumsPageSize,
    haystack: (a) => a.haystack,
    renderItem: itemHtml,
    searchEl: $<HTMLInputElement>('a-search'),
    sortEl: $<HTMLSelectElement>('a-sort'),
    sorts: [
      { value: 'old', compare: byDate(1) },
      { value: 'new', compare: byDate(-1) },
      { value: 'name', compare: (a, b) => collator.compare(a.reading || a.name, b.reading || b.name) },
    ],
    selects: [
      { param: 'series', el: $<HTMLSelectElement>('a-series'), options: seriesNames.map((v) => ({ value: v, label: v })), test: (a, v) => a.seriesNames.includes(v) },
      { param: 'unit', el: $<HTMLSelectElement>('a-unit'), options: unitNames.map((v) => ({ value: v, label: v })), test: (a, v) => a.units.includes(v) },
      { param: 'character', el: $<HTMLSelectElement>('a-character'), options: charNames.map((v) => ({ value: v, label: v })), test: (a, v) => a.characters.includes(v) },
    ],
    toggles: [{ param: 'linked', el: $<HTMLInputElement>('a-linked'), test: (a) => !!(a.video || a.shop || a.url) }],
    hidden: [],
    countEl: $('a-count'),
    countLabel: (m, t, info) => (m === t ? `全 ${t.toLocaleString()} 件${info}` : `${m.toLocaleString()} 件ヒット(全 ${t.toLocaleString()} 件)${info}`),
    gridEl: $('a-grid'),
    emptyEl: $('a-empty'),
    pagerEl: $('a-pagination'),
    copyEl: $<HTMLButtonElement>('a-copy'),
    resetEl: $('a-reset'),
  });
}
