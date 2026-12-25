import type { CharacterEntry, UnitEntry } from '../lib/types';
import { categoryClass } from '../lib/notion-colors';
import { thumbnailByName } from '../lib/thumbnail';
import type { ChipFacet } from './list-page';
import { $, collator, esc } from './list-ui';

const DISPLAY_KEY = 'okoge-music-display';

export interface MusicDisplay {
  cv: boolean;
  members: boolean;
  showAlbums: boolean;
  showTracks: boolean;
}

export function readMusicDisplay(): MusicDisplay {
  try {
    const raw = JSON.parse(localStorage.getItem(DISPLAY_KEY) || '') as Partial<MusicDisplay>;
    return { cv: !!raw.cv, members: !!raw.members, showAlbums: !!raw.showAlbums, showTracks: !!raw.showTracks };
  } catch {
    return { cv: false, members: false, showAlbums: false, showTracks: false };
  }
}

export function writeMusicDisplay(patch: Partial<MusicDisplay>): void {
  const next = { ...readMusicDisplay(), ...patch };
  localStorage.setItem(DISPLAY_KEY, JSON.stringify(next));
}

/** URL に無い表示切替を、前回の選択で補って描き直す */
export function restoreDisplayToggles(map: { storage: keyof MusicDisplay; url: string; id: string }[]): void {
  const prefs = readMusicDisplay();
  const params = new URLSearchParams(location.search);
  for (const item of map) {
    if (params.has(item.url) || !prefs[item.storage]) continue;
    const el = $<HTMLInputElement>(item.id);
    el.checked = true;
    el.dispatchEvent(new Event('change'));
  }
}

export function watchDisplayToggles(map: { storage: keyof MusicDisplay; id: string }[]): void {
  const save = () => {
    const patch: Partial<MusicDisplay> = {};
    for (const item of map) patch[item.storage] = $<HTMLInputElement>(item.id).checked;
    writeMusicDisplay(patch);
  };
  for (const item of map) $<HTMLInputElement>(item.id).addEventListener('change', save);
}

export function faceThumb(name: string): string {
  const src = thumbnailByName(name);
  return src
    ? `<img src="${esc(src)}" alt="" width="20" height="20" loading="lazy" decoding="async" class="h-5 w-5 shrink-0 rounded-full bg-white object-cover" />`
    : `<span aria-hidden="true" class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-stone-200 text-[10px] text-stone-600">${esc(name.slice(0, 1))}</span>`;
}

export function namesInMaster(master: string[], present: Set<string>): string[] {
  return [...master.filter((name) => present.has(name)), ...[...present].filter((name) => !master.includes(name)).sort(collator.compare)];
}

export function peopleFacets<T>(opts: {
  prefix: string;
  characters: CharacterEntry[];
  units: UnitEntry[];
  charSet: Set<string>;
  unitSet: Set<string>;
  getChars: (item: T) => string[];
  getUnits: (item: T) => string[];
}): ChipFacet<T>[] {
  const charNames = namesInMaster(opts.characters.map((c) => c.name), opts.charSet);
  const unitNames = namesInMaster(opts.units.map((u) => u.name), opts.unitSet);
  const unitColor = new Map(opts.units.map((u) => [u.name, u.color]));
  return [
    {
      param: 'character',
      el: $(`${opts.prefix}-characters`),
      values: charNames,
      get: opts.getChars,
      mode: 'all',
      title: 'キャラクター',
      chipClass: '!pl-1.5 gap-1.5',
      label: (name) => `${faceThumb(name)}${esc(name)}`,
    },
    {
      param: 'unit',
      el: $(`${opts.prefix}-units`),
      values: unitNames,
      get: opts.getUnits,
      mode: 'any',
      title: 'ユニット',
      chipClass: '!pl-2 gap-1.5',
      label: (name) => `<span aria-hidden="true" class="inline-block h-3 w-3 shrink-0 rounded-full border ${categoryClass(unitColor.get(name))}"></span>${esc(name)}`,
    },
  ];
}

export function seriesOptions(rows: { seriesNames: string[]; date: string }[]): { value: string; label: string }[] {
  const first = new Map<string, string>();
  for (const row of rows) for (const name of row.seriesNames) if (!first.has(name) || (row.date && row.date < (first.get(name) as string))) first.set(name, row.date || '9999');
  return [...first].sort((a, b) => a[1].localeCompare(b[1]) || collator.compare(a[0], b[0])).map(([name]) => ({ value: name, label: name }));
}
