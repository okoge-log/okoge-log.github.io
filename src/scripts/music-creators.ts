import { siteConfig } from '../config/site';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { LIST_TITLE_ICON, listTitleHtml, pageIcon } from '../lib/entry-icon-view';
import { type PreparedMusicCreator, type SongEntry, ROLE_LABELS, loadMusicCreatorsClient, loadSongsClient, prepareMusicCreators } from '../lib/music';
import { normalizeText } from '../lib/kana';
import { withBase } from '../lib/url';
import { dateNameListSort, mountDateNameSort } from './date-name-sort';
import { createListPage } from './list-page';
import { $, detailOpenAttr, esc, progressiveOptions } from './list-ui';
import { peopleFacets, seriesOptions } from './music-search';

interface CreatorRow extends PreparedMusicCreator {
  songs: SongEntry[];
  /** 担当曲の最も古いリリース日 (初出) */
  date: string;
}

const debutDate = (songs: readonly SongEntry[]): string => {
  let min = '';
  for (const song of songs) {
    if (!song.date) continue;
    if (!min || song.date < min) min = song.date;
  }
  return min;
};

export async function initMusicCreators(): Promise<void> {
  const cfg = $('c-config').dataset;
  const [{ creators: entries, error }, { songs }, { characters }, { units }] = await Promise.all([
    loadMusicCreatorsClient(cfg.version ?? ''),
    loadSongsClient(cfg.songsVersion ?? ''),
    loadCharactersClient(),
    loadUnitsClient(),
  ]);
  if (error) {
    const el = $('c-error');
    el.textContent = error;
    el.classList.remove('hidden');
  }
  const byCreator = new Map<string, SongEntry[]>();
  for (const song of songs) {
    for (const id of new Set([...song.composerIds, ...song.lyricistIds, ...song.arrangerIds])) {
      const list = byCreator.get(id) ?? [];
      list.push(song);
      byCreator.set(id, list);
    }
  }
  const creators: CreatorRow[] = prepareMusicCreators(entries).map((creator) => {
    const own = byCreator.get(creator.id) ?? [];
    return {
      ...creator,
      songs: own,
      date: debutDate(own),
      haystack: normalizeText([creator.haystack, ...own.map((s) => `${s.name}\n${s.reading ?? ''}`)].join('\n')),
    };
  });

  const itemHtml = (c: CreatorRow): string => {
    const roles = (Object.keys(ROLE_LABELS) as (keyof typeof ROLE_LABELS)[])
      .filter((r) => c.counts[r] > 0)
      .map((r) => `<span class="chip !py-0 !text-[10px]">${ROLE_LABELS[r]} ${c.counts[r]}</span>`)
      .join('');
    return `<li>
  <a href="${esc(withBase(`/music-creators/${encodeURIComponent(c.id)}/`))}" ${detailOpenAttr(c.name)} class="card group block h-full p-3 no-underline transition hover:border-accent-300 hover:shadow">
    ${listTitleHtml(pageIcon('character', LIST_TITLE_ICON), esc(c.name))}
    ${c.reading ? `<span class="block text-[11px] text-stone-500">${esc(c.reading)}</span>` : ''}
    ${c.aliases?.length ? `<span class="mt-0.5 block truncate text-[11px] text-stone-500">別名義: ${esc(c.aliases.join(' / '))}</span>` : ''}
    <span class="mt-1.5 flex flex-wrap items-center gap-1 text-xs text-stone-600">担当 ${c.counts.songs} 曲 ${roles}</span>
  </a>
</li>`;
  };

  const charSet = new Set(creators.flatMap((c) => c.songs.flatMap((s) => s.characters)));
  const unitSet = new Set(creators.flatMap((c) => c.songs.flatMap((s) => s.units)));

  const sort = dateNameListSort<CreatorRow>();
  const page = createListPage<CreatorRow>({
    items: creators,
    haystack: (c) => c.haystack,
    renderItem: itemHtml,
    searchEl: $<HTMLInputElement>('c-search'),
    sorts: sort.sorts,
    customSort: sort.customSort,
    selects: [
      {
        param: 'role',
        el: $<HTMLSelectElement>('c-role'),
        options: (Object.keys(ROLE_LABELS) as (keyof typeof ROLE_LABELS)[]).map((r) => ({ value: r, label: ROLE_LABELS[r] })),
        test: (c, v) => (c.counts[v as keyof typeof ROLE_LABELS] ?? 0) > 0,
        summaryLabel: '担当',
      },
      {
        param: 'series',
        el: $<HTMLSelectElement>('c-series'),
        options: seriesOptions(songs),
        test: (c, v) => c.songs.some((s) => s.seriesNames.includes(v)),
        summaryLabel: 'シリーズ',
      },
    ],
    facets: peopleFacets({
      prefix: 'c',
      characters,
      units,
      charSet,
      unitSet,
      getChars: (c) => [...new Set(c.songs.flatMap((s) => s.characters))],
      getUnits: (c) => [...new Set(c.songs.flatMap((s) => s.units))],
    }),
    toggles: [],
    hidden: [],
    preserveParams: ['vocal', 'solo', 'cover', 'allstars', 'cv', 'detail', 'showAlbums', 'showTracks', 'linked', 'album', 'creator'],
    summaryEl: $('c-summary'),
    gridEl: $('c-grid'),
    emptyEl: $('c-empty'),
    progressive: progressiveOptions('c', Number(cfg.pageSize) || siteConfig.musicCreatorsPageSize, { unit: '名' }),
    copyEl: $<HTMLButtonElement>('c-copy'),
    resetEl: $('c-reset'),
  });
  mountDateNameSort(page, 'c', sort.initialRules, sort.initialSort);
}
