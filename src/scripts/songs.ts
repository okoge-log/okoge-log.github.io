import { siteConfig } from '../config/site';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { LIST_TITLE_ICON, listTitleHtml, pageIcon } from '../lib/entry-icon-view';
import { coverOf, loadWorkPrivateIndexes } from '../lib/image-visibility';
import { singerCredit } from '../lib/music-credit';
import {
  type PreparedSong,
  creditsOf,
  dateLabel,
  loadAlbumsClient,
  loadMusicCreatorsClient,
  loadSongsClient,
  pickLink,
  prepareSongs,
  songGroupNames,
  thumbHtml,
  trackBadge,
} from '../lib/music';
import { withBase } from '../lib/url';
import { dateNameListSort, mountDateNameSort } from './date-name-sort';
import { createListPage } from './list-page';
import { $, detailOpenAttr, esc, progressiveOptions } from './list-ui';
import { peopleFacets, restoreDisplayToggles, seriesOptions, watchDisplayToggles } from './music-search';

const pass = (): boolean => true;

export async function initSongs(): Promise<void> {
  const cfg = $('s-config').dataset;
  const [{ songs: entries, error }, { albums }, { creators }, { characters }, { units }] = await Promise.all([
    loadSongsClient(cfg.version ?? ''),
    loadAlbumsClient(cfg.albumsVersion ?? ''),
    loadMusicCreatorsClient(cfg.creatorsVersion ?? ''),
    loadCharactersClient(),
    loadUnitsClient(),
    loadWorkPrivateIndexes(['albums']),
  ]);
  if (error) {
    const el = $('s-error');
    el.textContent = error;
    el.classList.remove('hidden');
  }
  const albumById = new Map(albums.map((a) => [a.id, a]));
  const creatorName = new Map(creators.map((c) => [c.id, c.name]));
  const creatorAliases = new Map(creators.map((c) => [c.id, (c.aliases ?? []).join(' ')]));
  const songs = prepareSongs(entries, creatorName, { groupNames: songGroupNames(entries), creatorAliases });

  const jacketOf = (s: PreparedSong): string => {
    for (const id of s.albumIds) {
      const c = coverOf({ db: 'albums', id });
      if (c?.url) return c.url;
    }
    return '';
  };
  const linkOf = (s: PreparedSong) => pickLink(s, s.albumIds.map((id) => albumById.get(id)?.url).find(Boolean) ?? '');
  const display = () => ({ cv: $<HTMLInputElement>('s-cv').checked, members: $<HTMLInputElement>('s-detail').checked });
  const who = (s: PreparedSong) => singerCredit(s, characters, units, display()).text;

  const charSet = new Set(songs.flatMap((s) => s.characters));
  const unitSet = new Set(songs.flatMap((s) => s.units));

  const itemHtml = (s: PreparedSong): string => {
    const credits = creditsOf(s, creatorName)
      .map((c) => `${c.label}: ${c.people.map((p) => p.name).join('・')}`)
      .join(' / ');
    const showAlbums = $<HTMLInputElement>('s-show-albums').checked;
    const albumsLine = showAlbums ? s.albumNames.join(' / ') : s.albumNames.length ? `${s.albumNames[0].replace(/^THE IDOLM@STER SideM\s*/, '')}${s.albumNames.length > 1 ? ` ほか ${s.albumNames.length - 1} 件` : ''}` : '';
    return `<li class="card relative flex items-start gap-3 p-3 transition hover:border-accent-300 hover:shadow">
  ${thumbHtml({ link: linkOf(s), jacket: jacketOf(s), esc })}
  <a href="${esc(withBase(`/songs/${encodeURIComponent(s.id)}/`))}" ${detailOpenAttr(s.name)} class="min-w-0 flex-1 no-underline after:absolute after:inset-0 after:content-['']">
    ${listTitleHtml(pageIcon('music', LIST_TITLE_ICON), `${trackBadge(s.trackType) ? `${trackBadge(s.trackType)} ` : ''}<span>${esc(s.name)}</span>`)}
    ${who(s) ? `<span class="mt-0.5 block truncate text-xs text-stone-700">${esc(who(s))}</span>` : ''}
    ${credits ? `<span class="mt-0.5 block truncate text-[11px] text-stone-500">${esc(credits)}</span>` : ''}
    <span class="mt-0.5 block truncate text-[11px] text-stone-500">${esc([albumsLine, s.date ? dateLabel(s.date) : ''].filter(Boolean).join(' ・ '))}</span>
  </a>
</li>`;
  };

  const creatorTest = (s: PreparedSong, v: string) => {
    const [id, role] = v.split(':');
    if (role === 'composer') return s.composerIds.includes(id);
    if (role === 'lyricist') return s.lyricistIds.includes(id);
    if (role === 'arranger') return s.arrangerIds.includes(id);
    return s.creatorIds.includes(id);
  };
  const roleWord: Record<string, string> = { composer: '作曲', lyricist: '作詞', arranger: '編曲' };
  const vocal = (s: PreparedSong) => !s.instrumental;

  const sort = dateNameListSort<PreparedSong>();
  const page = createListPage<PreparedSong>({
    items: songs,
    haystack: (s) => s.haystack,
    renderItem: itemHtml,
    searchEl: $<HTMLInputElement>('s-search'),
    sorts: sort.sorts,
    customSort: sort.customSort,
    selects: [
      { param: 'series', el: $<HTMLSelectElement>('s-series'), options: seriesOptions(songs), test: (s, v) => s.seriesNames.includes(v), summaryLabel: 'シリーズ' },
      { param: 'vocal', el: $<HTMLSelectElement>('s-vocal'), options: [{ value: 'vocal', label: 'ボーカルあり' }, { value: 'inst', label: 'ボーカルなし' }], test: (s, v) => (v === 'vocal' ? vocal(s) : v === 'inst' ? !vocal(s) : true), summaryLabel: 'ボーカル' },
      { param: 'solo', el: $<HTMLSelectElement>('s-solo'), options: [{ value: 'solo', label: 'ソロ曲のみ' }, { value: 'group', label: '複数人曲のみ' }], test: (s, v) => (v === 'solo' ? vocal(s) && s.characters.length === 1 : v === 'group' ? vocal(s) && s.characters.length !== 1 : true), summaryLabel: 'ソロ' },
      { param: 'cover', el: $<HTMLSelectElement>('s-cover'), options: [{ value: 'original', label: 'オリジナルのみ' }, { value: 'cover', label: 'カバーのみ' }], test: (s, v) => (v === 'cover' ? s.trackType === 'cover' : v === 'original' ? s.trackType !== 'cover' : true), summaryLabel: 'カバー' },
      { param: 'allstars', el: $<HTMLSelectElement>('s-allstars'), options: [{ value: 'hide', label: '除く' }], test: (s, v) => v !== 'hide' || !s.allStars, summaryLabel: '全体曲' },
    ],
    facets: peopleFacets({ prefix: 's', characters, units, charSet, unitSet, getChars: (s) => s.characters, getUnits: (s) => s.units }),
    toggles: [
      { param: 'cv', el: $<HTMLInputElement>('s-cv'), test: pass },
      { param: 'detail', el: $<HTMLInputElement>('s-detail'), test: pass },
      { param: 'showAlbums', el: $<HTMLInputElement>('s-show-albums'), test: pass },
      { param: 'linked', el: $<HTMLInputElement>('s-linked'), test: (s) => !!(s.video || s.shop) },
    ],
    hidden: [
      { param: 'album', test: (s, id) => s.albumIds.includes(id), describe: (id) => `アルバム: ${esc(albumById.get(id)?.name ?? id)}` },
      {
        param: 'creator',
        test: creatorTest,
        describe: (v) => {
          const [id, role] = v.split(':');
          return `クリエイター: ${esc(creatorName.get(id) ?? id)}${role ? `(${roleWord[role] ?? role})` : ''}`;
        },
      },
    ],
    preserveParams: ['showTracks'],
    bannerEl: $('s-banner'),
    summaryEl: $('s-summary'),
    gridEl: $('s-grid'),
    emptyEl: $('s-empty'),
    progressive: progressiveOptions('s', Number(cfg.pageSize) || siteConfig.songsPageSize, { unit: '曲' }),
    copyEl: $<HTMLButtonElement>('s-copy'),
    resetEl: $('s-reset'),
  });
  mountDateNameSort(page, 's', sort.initialRules, sort.initialSort);

  const displayToggles = [
    { storage: 'cv' as const, url: 'cv', id: 's-cv' },
    { storage: 'members' as const, url: 'detail', id: 's-detail' },
    { storage: 'showAlbums' as const, url: 'showAlbums', id: 's-show-albums' },
  ];
  watchDisplayToggles(displayToggles);
  restoreDisplayToggles(displayToggles);
}
