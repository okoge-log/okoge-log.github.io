import { siteConfig } from '../config/site';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { LIST_TITLE_ICON, listTitleHtml, pageIcon } from '../lib/entry-icon-view';
import { coverOf, loadWorkPrivateIndexes } from '../lib/image-visibility';
import { singerCredit } from '../lib/music-credit';
import { type PreparedAlbum, type SongEntry, dateLabel, loadAlbumsClient, loadSongsClient, pickLink, prepareAlbums, thumbHtml, trackBadge } from '../lib/music';
import { withBase } from '../lib/url';
import { dateNameListSort, mountDateNameSort } from './date-name-sort';
import { createListPage } from './list-page';
import { $, detailOpenAttr, esc, progressiveOptions } from './list-ui';
import { peopleFacets, restoreDisplayToggles, seriesOptions, watchDisplayToggles } from './music-search';

const pass = (): boolean => true;

interface AlbumRow extends PreparedAlbum {
  allStars: boolean;
  tracks: SongEntry[];
}

export async function initAlbums(): Promise<void> {
  const cfg = $('a-config').dataset;
  const [{ albums: entries, error }, { songs }, { characters }, { units }] = await Promise.all([
    loadAlbumsClient(cfg.version ?? ''),
    loadSongsClient(cfg.songsVersion ?? ''),
    loadCharactersClient(),
    loadUnitsClient(),
    loadWorkPrivateIndexes(['albums']),
  ]);
  if (error) {
    const el = $('a-error');
    el.textContent = error;
    el.classList.remove('hidden');
  }
  const songById = new Map(songs.map((s) => [s.id, s]));
  const albums: AlbumRow[] = prepareAlbums(entries).map((album) => {
    const tracks = album.songIds.map((id) => songById.get(id)).filter((s): s is SongEntry => !!s);
    const vocal = tracks.filter((s) => !s.instrumental);
    return { ...album, tracks, allStars: vocal.length > 0 && vocal.every((s) => s.allStars) };
  });

  const jacketOf = (a: AlbumRow) => coverOf({ db: 'albums', id: a.id })?.url ?? '';
  const display = () => ({ cv: $<HTMLInputElement>('a-cv').checked, members: $<HTMLInputElement>('a-detail').checked });
  const chip = (t: string) => `<span class="inline-flex items-center rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-[10px] leading-none text-stone-700">${esc(t)}</span>`;

  const itemHtml = (a: AlbumRow): string => {
    const who = a.units.length ? a.units.join(' / ') : a.characters.length === 1 ? a.characters[0] : a.characters.length > 1 ? `${a.characters[0]} ほか ${a.characters.length - 1} 名` : '';
    const showTracks = $<HTMLInputElement>('a-show-tracks').checked;
    const tracks = showTracks
      ? `<ol class="relative z-10 mt-2 space-y-1 border-t border-stone-100 pt-2 text-xs">${a.tracks
          .map(
            (s, i) =>
              `<li><a href="${esc(withBase(`/songs/${encodeURIComponent(s.id)}/`))}" ${detailOpenAttr(s.name)} class="relative z-10 flex items-baseline gap-2 no-underline hover:text-accent-800"><span class="w-5 shrink-0 text-right text-stone-400">${i + 1}</span>${trackBadge(s.trackType)}<span class="min-w-0 flex-1 truncate font-medium text-stone-800">${esc(s.name)}</span><span class="hidden max-w-[12rem] truncate text-stone-500 sm:block">${esc(singerCredit(s, characters, units, display()).text)}</span></a></li>`,
          )
          .join('')}</ol>`
      : '';
    return `<li class="card group p-3 transition hover:border-accent-300 hover:shadow">
  <div class="relative flex items-start gap-3">
    ${thumbHtml({ link: pickLink(a, a.url), jacket: jacketOf(a), esc, size: 'h-20 w-20' })}
    <a href="${esc(withBase(`/albums/${encodeURIComponent(a.id)}/`))}" ${detailOpenAttr(a.name)} class="min-w-0 flex-1 no-underline after:absolute after:inset-0 after:content-['']">
      ${listTitleHtml(pageIcon('album', LIST_TITLE_ICON), esc(a.name))}
      <span class="mt-1 flex flex-wrap items-center gap-1">${a.seriesNames.map(chip).join('')}${a.drama ? chip('ドラマ') : ''}${a.songIds.length ? chip(`${a.songIds.length}曲`) : ''}</span>
      ${who ? `<span class="mt-1 block truncate text-xs text-stone-700">${esc(who)}</span>` : ''}
      ${a.date ? `<span class="mt-0.5 block text-[11px] text-stone-500">${esc(dateLabel(a.date))}</span>` : ''}
    </a>
  </div>
  ${tracks}
</li>`;
  };

  const charSet = new Set(albums.flatMap((a) => a.characters));
  const unitSet = new Set(albums.flatMap((a) => a.units));

  const sort = dateNameListSort<AlbumRow>();
  const page = createListPage<AlbumRow>({
    items: albums,
    haystack: (a) => a.haystack,
    renderItem: itemHtml,
    searchEl: $<HTMLInputElement>('a-search'),
    sorts: sort.sorts,
    customSort: sort.customSort,
    selects: [
      { param: 'series', el: $<HTMLSelectElement>('a-series'), options: seriesOptions(albums), test: (a, v) => a.seriesNames.includes(v), summaryLabel: 'シリーズ' },
      { param: 'allstars', el: $<HTMLSelectElement>('a-allstars'), options: [{ value: 'hide', label: '除く' }], test: (a, v) => v !== 'hide' || !a.allStars, summaryLabel: '全体曲' },
    ],
    facets: peopleFacets({ prefix: 'a', characters, units, charSet, unitSet, getChars: (a) => a.characters, getUnits: (a) => a.units }),
    toggles: [
      { param: 'cv', el: $<HTMLInputElement>('a-cv'), test: pass },
      { param: 'detail', el: $<HTMLInputElement>('a-detail'), test: pass },
      { param: 'showTracks', el: $<HTMLInputElement>('a-show-tracks'), test: pass },
      { param: 'linked', el: $<HTMLInputElement>('a-linked'), test: (a) => !!(a.video || a.shop || a.url) },
    ],
    hidden: [],
    preserveParams: ['vocal', 'solo', 'cover', 'showAlbums', 'album', 'creator'],
    summaryEl: $('a-summary'),
    gridEl: $('a-grid'),
    emptyEl: $('a-empty'),
    progressive: progressiveOptions('a', Number(cfg.pageSize) || siteConfig.albumsPageSize),
    copyEl: $<HTMLButtonElement>('a-copy'),
    resetEl: $('a-reset'),
  });
  mountDateNameSort(page, 'a', sort.initialRules, sort.initialSort);

  const displayToggles = [
    { storage: 'cv' as const, url: 'cv', id: 'a-cv' },
    { storage: 'members' as const, url: 'detail', id: 'a-detail' },
    { storage: 'showTracks' as const, url: 'showTracks', id: 'a-show-tracks' },
  ];
  watchDisplayToggles(displayToggles);
  restoreDisplayToggles(displayToggles);
}
