import { siteConfig } from '../config/site';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { coverOf } from '../lib/image-visibility';
import {
  type PreparedSong,
  creditsOf,
  dateLabel,
  loadAlbumsClient,
  loadMusicCreatorsClient,
  loadSongsClient,
  pickLink,
  prepareSongs,
  thumbHtml,
} from '../lib/music';
import { withBase } from '../lib/url';
import { createListPage } from './list-page';
import { applyDir, buildNotionSort } from './list-sort';
import { $, collator, detailOpenAttr, esc, progressiveOptions } from './list-ui';

export async function initSongs(): Promise<void> {
  const cfg = $('s-config').dataset;
  const [{ songs: entries, error }, { albums }, { creators }, { characters }, { units }] = await Promise.all([
    loadSongsClient(cfg.version ?? ''),
    loadAlbumsClient(cfg.albumsVersion ?? ''),
    loadMusicCreatorsClient(cfg.creatorsVersion ?? ''),
    loadCharactersClient(),
    loadUnitsClient(),
  ]);
  if (error) {
    const el = $('s-error');
    el.textContent = error;
    el.classList.remove('hidden');
  }
  const albumById = new Map(albums.map((a) => [a.id, a]));
  const creatorName = new Map(creators.map((c) => [c.id, c.name]));
  const songs = prepareSongs(entries, creatorName);

  const jacketOf = (s: PreparedSong): string => {
    for (const id of s.albumIds) {
      const c = coverOf({ db: 'albums', id });
      if (c?.url) return c.url;
    }
    return '';
  };
  const linkOf = (s: PreparedSong) => {
    const official = s.albumIds.map((id) => albumById.get(id)?.url).find(Boolean) ?? '';
    return pickLink(s, official);
  };

  const seriesFirst = new Map<string, string>();
  for (const s of songs) for (const n of s.seriesNames) if (!seriesFirst.has(n) || (s.date && s.date < (seriesFirst.get(n) as string))) seriesFirst.set(n, s.date || '9999');
  const seriesNames = [...seriesFirst].sort((a, b) => a[1].localeCompare(b[1]) || collator.compare(a[0], b[0])).map(([n]) => n);
  const present = (get: (s: PreparedSong) => string[]) => new Set(songs.flatMap(get));
  const charSet = present((s) => s.characters);
  const unitSet = present((s) => s.units);
  const charNames = [...characters.map((c) => c.name).filter((n) => charSet.has(n)), ...[...charSet].filter((n) => !characters.some((c) => c.name === n)).sort(collator.compare)];
  const unitNames = [...units.map((u) => u.name).filter((n) => unitSet.has(n)), ...[...unitSet].filter((n) => !units.some((u) => u.name === n)).sort(collator.compare)];
  const charOrder = new Map(characters.map((c, i) => [c.name, i]));

  const albumLabel = (s: PreparedSong) =>
    s.albumNames.length === 0 ? '' : `${s.albumNames[0].replace(/^THE IDOLM@STER SideM\s*/, '')}${s.albumNames.length > 1 ? ` ほか ${s.albumNames.length - 1} 件` : ''}`;
  const who = (s: PreparedSong) =>
    s.characters.length === 1 ? s.characters[0] : s.characters.length > 1 ? (s.unitCredit || s.units.join(' / ') || `${s.characters[0]} ほか ${s.characters.length - 1} 名`) : s.unitCredit;

  const itemHtml = (s: PreparedSong): string => {
    const credits = creditsOf(s, creatorName)
      .map((c) => `${c.label}: ${c.people.map((p) => p.name).join('・')}`)
      .join(' / ');
    return `<li class="card relative flex items-start gap-3 p-3 transition hover:border-accent-300 hover:shadow">
  ${thumbHtml({ link: linkOf(s), jacket: jacketOf(s), esc })}
  <a href="${esc(withBase(`/songs/${encodeURIComponent(s.id)}/`))}" ${detailOpenAttr(s.name)} class="min-w-0 flex-1 no-underline after:absolute after:inset-0 after:content-['']">
    <span class="block text-sm font-bold leading-snug text-stone-900">${esc(s.name)}</span>
    ${who(s) ? `<span class="mt-0.5 block truncate text-xs text-stone-700">${esc(who(s))}${s.solo ? ' <span class="chip !py-0 !text-[10px]">ソロ</span>' : ''}</span>` : ''}
    ${credits ? `<span class="mt-0.5 block truncate text-[11px] text-stone-500">${esc(credits)}</span>` : ''}
    <span class="mt-0.5 block truncate text-[11px] text-stone-500">${esc([albumLabel(s), s.date ? dateLabel(s.date) : ''].filter(Boolean).join(' ・ '))}</span>
  </a>
</li>`;
  };

  const byDate = (dir: 1 | -1) => (a: PreparedSong, b: PreparedSong) => dir * (a.order - b.order);
  const firstChar = (s: PreparedSong) => charOrder.get(s.characters[0] ?? '') ?? 999;
  const sort = buildNotionSort<PreparedSong>({
    keys: [
      { id: 'date', label: 'リリース', type: 'date' },
      { id: 'track', label: '収録順', type: 'number' },
      { id: 'character', label: 'キャラクター', type: 'select' },
      { id: 'name', label: '曲名', type: 'text' },
    ],
    presets: [
      { token: 'old', rules: [{ key: 'date', dir: 'asc' }], compare: byDate(1) },
      { token: 'new', rules: [{ key: 'date', dir: 'desc' }], compare: byDate(-1) },
      { token: 'track', rules: [{ key: 'track', dir: 'asc' }], compare: (a, b) => (a.trackNo ?? 999) - (b.trackNo ?? 999) || a.order - b.order },
      { token: 'chara', rules: [{ key: 'character', dir: 'asc' }], compare: (a, b) => firstChar(a) - firstChar(b) || a.order - b.order },
      { token: 'name', rules: [{ key: 'name', dir: 'asc' }], compare: (a, b) => collator.compare(a.reading || a.name, b.reading || b.name) },
    ],
    compareRules: (a, b, rules) => {
      for (const r of rules) {
        let c = 0;
        if (r.key === 'date') c = a.order - b.order;
        else if (r.key === 'track') c = (a.trackNo ?? 999) - (b.trackNo ?? 999);
        else if (r.key === 'character') c = firstChar(a) - firstChar(b);
        else if (r.key === 'name') c = collator.compare(a.reading || a.name, b.reading || b.name);
        const directed = applyDir(r.dir, c);
        if (directed) return directed;
      }
      return a.order - b.order;
    },
  });
  const creatorTest = (s: PreparedSong, v: string) => {
    const [id, role] = v.split(':');
    if (role === 'composer') return s.composerIds.includes(id);
    if (role === 'lyricist') return s.lyricistIds.includes(id);
    if (role === 'arranger') return s.arrangerIds.includes(id);
    return s.creatorIds.includes(id);
  };
  const roleWord: Record<string, string> = { composer: '作曲', lyricist: '作詞', arranger: '編曲' };

  const page = createListPage<PreparedSong>({
    items: songs,
    haystack: (s) => s.haystack,
    renderItem: itemHtml,
    searchEl: $<HTMLInputElement>('s-search'),
    sorts: sort.sorts,
    customSort: sort.customSort,
    selects: [
      { param: 'series', el: $<HTMLSelectElement>('s-series'), options: seriesNames.map((v) => ({ value: v, label: v })), test: (s, v) => s.seriesNames.includes(v) },
      { param: 'unit', el: $<HTMLSelectElement>('s-unit'), options: unitNames.map((v) => ({ value: v, label: v })), test: (s, v) => s.units.includes(v) },
      { param: 'character', el: $<HTMLSelectElement>('s-character'), options: charNames.map((v) => ({ value: v, label: v })), test: (s, v) => s.characters.includes(v) },
    ],
    toggles: [
      { param: 'solo', el: $<HTMLInputElement>('s-solo'), test: (s) => s.solo === true },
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
    bannerEl: $('s-banner'),
    summaryEl: $('s-summary'),
    countEl: $('s-count'),
    countLabel: (m, t) => (m === t ? `全 ${t.toLocaleString()} 曲` : `${m.toLocaleString()} 曲ヒット(全 ${t.toLocaleString()} 曲)`),
    gridEl: $('s-grid'),
    emptyEl: $('s-empty'),
    progressive: progressiveOptions('s', Number(cfg.pageSize) || siteConfig.songsPageSize, { unit: '曲' }),
    copyEl: $<HTMLButtonElement>('s-copy'),
    resetEl: $('s-reset'),
  });
  sort.attach('s', page, $('s-reset'));
}
