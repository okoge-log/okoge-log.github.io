import { siteConfig } from '../config/site';
import { loadClientLazy } from './data-source';
import { normalizeText } from './kana';
import { str, toArray, toTags } from './normalize';
import type { AlbumEntry, MusicCreatorEntry, SongEntry } from './types';
import { withBase } from './url';

const rec = (r: unknown) => r as Record<string, unknown>;
/** 配列はそのまま、スプレッドシート由来の "a, b" 形式は区切って配列にする */
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : toTags(v));
const num = (v: unknown): number => {
  const n = Number(str(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const bool = (v: unknown): boolean => v === true || ['true', 'yes', '1', '○'].includes(str(v).toLowerCase());
const url = (v: unknown): string => (/^https?:\/\//i.test(str(v)) ? str(v) : '');

export function normalizeSongs(raw: unknown): SongEntry[] {
  return toArray(raw)
    .map(rec)
    .filter((r) => r && str(r.id) && str(r.name))
    .map((r, i) => ({
      id: str(r.id),
      name: str(r.name),
      reading: str(r.reading) || undefined,
      trackNo: str(r.trackNo) ? num(r.trackNo) : undefined,
      albumIds: list(r.albumIds),
      albumNames: list(r.albumNames),
      seriesNames: list(r.seriesNames),
      characters: list(r.characters),
      units: list(r.units),
      composerIds: list(r.composerIds),
      lyricistIds: list(r.lyricistIds),
      arrangerIds: list(r.arrangerIds),
      composerText: str(r.composerText),
      lyricistText: str(r.lyricistText),
      arrangerText: str(r.arrangerText),
      unitCredit: str(r.unitCredit) || undefined,
      solo: bool(r.solo),
      instrumental: bool(r.instrumental) || undefined,
      originalTypes: list(r.originalTypes),
      baseIds: list(r.baseIds),
      groupId: str(r.groupId) || undefined,
      trackType: (str(r.trackType) || undefined) as SongEntry['trackType'],
      isOriginal: bool(r.isOriginal) || undefined,
      allStars: bool(r.allStars) || undefined,
      artistAlias: str(r.artistAlias) || undefined,
      date: str(r.date),
      order: str(r.order) ? num(r.order) : i,
      video: url(r.video) || undefined,
      shop: url(r.shop) || undefined,
    }));
}

export function normalizeAlbums(raw: unknown): AlbumEntry[] {
  return toArray(raw)
    .map(rec)
    .filter((r) => r && str(r.id) && str(r.name))
    .map((r, i) => ({
      id: str(r.id),
      name: str(r.name),
      reading: str(r.reading) || undefined,
      seriesNames: list(r.seriesNames),
      subSeries: str(r.subSeries),
      url: url(r.url),
      date: str(r.date),
      order: str(r.order) ? num(r.order) : i,
      characters: list(r.characters),
      units: list(r.units),
      songIds: list(r.songIds),
      text: str(r.text) || undefined,
      drama: bool(r.drama) || undefined,
      video: url(r.video) || undefined,
      shop: url(r.shop) || undefined,
    }));
}

export function normalizeMusicCreators(raw: unknown): MusicCreatorEntry[] {
  return toArray(raw)
    .map(rec)
    .filter((r) => r && str(r.id) && str(r.name))
    .map((r) => {
      const c = rec(r.counts);
      return {
        id: str(r.id),
        name: str(r.name),
        reading: str(r.reading),
        aliases: list(r.aliases),
        nameChangeDate: str(r.nameChangeDate) || undefined,
        counts: { composer: num(c?.composer), lyricist: num(c?.lyricist), arranger: num(c?.arranger), songs: num(c?.songs) },
      };
    });
}

/** 「2025年7月12日」の形に */
export function dateLabel(d: string): string {
  const m = d.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[1]}年${Number(m[2])}月${Number(m[3])}日` : d;
}

export const ROLE_LABELS = { composer: '作曲', lyricist: '作詞', arranger: '編曲' } as const;
export const TRACK_LABELS: Record<NonNullable<SongEntry['trackType']>, string> = {
  original: '原曲',
  solo_ver: 'ソロ',
  alt_ver: '別Ver',
  instrumental: 'インスト',
  cover: 'カバー',
};
export const trackBadge = (type: SongEntry['trackType']): string => {
  if (!type) return '';
  return `<span class="chip !py-0 !text-[10px]">${TRACK_LABELS[type]}</span>`;
};
export type CreatorRole = keyof typeof ROLE_LABELS;

export interface PreparedSong extends SongEntry {
  haystack: string;
  creatorIds: string[];
}

/** グループの検索用の名前。原曲があればその曲名、無ければグループ内の先頭曲名 */
export function songGroupNames(entries: SongEntry[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const s of entries) if (s.groupId && s.isOriginal) names.set(s.groupId, s.name);
  for (const s of entries) if (s.groupId && !names.has(s.groupId)) names.set(s.groupId, s.name);
  return names;
}

export function prepareSongs(
  entries: SongEntry[],
  creatorNames: Map<string, string> = new Map(),
  extra: { groupNames?: Map<string, string>; creatorAliases?: Map<string, string> } = {},
): PreparedSong[] {
  return entries.map((e) => {
    const creatorIds = [...new Set([...e.composerIds, ...e.lyricistIds, ...e.arrangerIds])];
    const groupName = e.groupId ? extra.groupNames?.get(e.groupId) : '';
    return {
      ...e,
      creatorIds,
      haystack: normalizeText(
        [
          e.name,
          e.reading,
          e.artistAlias,
          groupName,
          e.unitCredit,
          ...e.albumNames,
          ...e.seriesNames,
          ...e.characters,
          ...e.units,
          e.composerText,
          e.lyricistText,
          e.arrangerText,
          ...creatorIds.flatMap((id) => [creatorNames.get(id) ?? '', extra.creatorAliases?.get(id) ?? '']),
        ].join('\n'),
      ),
    };
  });
}

export interface PreparedAlbum extends AlbumEntry {
  haystack: string;
}
export function prepareAlbums(entries: AlbumEntry[]): PreparedAlbum[] {
  return entries.map((e) => ({
    ...e,
    haystack: normalizeText([e.name, e.reading, e.subSeries, ...e.seriesNames, ...e.characters, ...e.units].join('\n')),
  }));
}

export interface PreparedMusicCreator extends MusicCreatorEntry {
  haystack: string;
}
export function prepareMusicCreators(entries: MusicCreatorEntry[]): PreparedMusicCreator[] {
  return entries.map((e) => ({ ...e, haystack: normalizeText([e.name, e.reading, ...(e.aliases ?? [])].join('\n')) }));
}

/** 楽曲のクレジットを「作詞: A / 作曲: B / 編曲: B」にまとめるための材料 (ID があれば名前に解決し、無ければ元DBの表記) */
export function creditsOf(
  s: Pick<SongEntry, 'composerIds' | 'lyricistIds' | 'arrangerIds' | 'composerText' | 'lyricistText' | 'arrangerText'>,
  names: Map<string, string>,
): { role: CreatorRole; label: string; people: { id?: string; name: string }[] }[] {
  const pick = (ids: string[], text: string) => {
    const people = ids.map((id) => ({ id, name: names.get(id) ?? '' })).filter((p) => p.name);
    return people.length > 0 ? people : text ? [{ name: text }] : [];
  };
  return (
    [
      { role: 'lyricist', people: pick(s.lyricistIds, s.lyricistText) },
      { role: 'composer', people: pick(s.composerIds, s.composerText) },
      { role: 'arranger', people: pick(s.arrangerIds, s.arrangerText) },
    ] as { role: CreatorRole; people: { id?: string; name: string }[] }[]
  )
    .filter((c) => c.people.length > 0)
    .map((c) => ({ ...c, label: ROLE_LABELS[c.role] }));
}

// ---- 公開用のサムネイル代わりのリンク (ジャケット画像は個人用のため、公開側では使わない) ----

/** YouTube の動画ID (watch / youtu.be / embed / shorts / live)。取れなければ空文字 */
export function youtubeId(href: string): string {
  try {
    const u = new URL(href);
    const host = u.hostname.replace(/^(www|m|music)\./, '');
    let id = '';
    if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/?#]+)/);
      id = m ? m[1] : (u.searchParams.get('v') ?? '');
    }
    return /^[\w-]{11}$/.test(id) ? id : '';
  } catch {
    return '';
  }
}

export const hostOf = (href: string): string => {
  try {
    return new URL(href).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

export type MusicLinkKind = 'video' | 'shop' | 'official';
export interface MusicLink {
  kind: MusicLinkKind;
  href: string;
  /** サムネイル画像のURL (YouTube の動画IDから作る参照のみ。自サイトにはコピーしない)。無ければアイコン表示 */
  thumb: string;
  label: string;
}

/**
 * サムネイル代わりのリンクを選ぶ。優先順: 視聴動画 → 通販 → 公式の商品ページ (アルバムのURL)。どれも無ければ undefined (既定アイコン)。
 * YouTube のサムネイルは i.ytimg.com の動画ID由来のURLを <img> で参照するだけ (複製・再配布はしない)。
 * PUBLIC_MUSIC_VIDEO_THUMBNAILS=false にすると画像参照をやめ、リンクカード (再生アイコン) 表示にできる。
 */
export function pickLink(src: { video?: string; shop?: string }, officialUrl = ''): MusicLink | undefined {
  if (src.video) {
    const id = youtubeId(src.video);
    return { kind: 'video', href: src.video, thumb: id && siteConfig.musicVideoThumbnails ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : '', label: id ? 'YouTube で視聴' : '動画を見る' };
  }
  if (src.shop) return { kind: 'shop', href: src.shop, thumb: '', label: `通販: ${hostOf(src.shop)}` };
  if (officialUrl) return { kind: 'official', href: officialUrl, thumb: '', label: `公式: ${hostOf(officialUrl)}` };
  return undefined;
}

const SVG = {
  note: '<path d="M9 18V5l12-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zm12-2a3 3 0 11-6 0 3 3 0 016 0z"/>',
  play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
  cart: '<path d="M3 3h2l.4 2M7 13h10l3-8H5.4M7 13L5.4 5M7 13l-2 4h13M9 21a1 1 0 100-2 1 1 0 000 2zm9 0a1 1 0 100-2 1 1 0 000 2z"/>',
  link: '<path d="M10 14a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1M14 10a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1"/>',
};
export const musicIcon = (name: keyof typeof SVG, cls = 'h-6 w-6'): string =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG[name]}</svg>`;

const KIND_ICON: Record<MusicLinkKind, keyof typeof SVG> = { video: 'play', shop: 'cart', official: 'link' };

/**
 * 一覧・詳細で使うサムネイル枠 (HTML)。size は Tailwind のクラス。
 * jacket が渡されたとき (個人用ビルドで R2 個人用の画像が使えるとき) だけジャケット画像を表示する。
 * link がある場合は枠全体が外部リンク (rel=noopener noreferrer) になる。asLink=false なら枠だけ (カード全体が別リンクのとき)。
 */
export function thumbHtml(opts: { link?: MusicLink; jacket?: string; size?: string; esc: (s: string) => string; asLink?: boolean }): string {
  const { link, jacket = '', size = 'h-16 w-16', esc, asLink = true } = opts;
  const box = `relative flex ${size} shrink-0 items-center justify-center overflow-hidden rounded-lg bg-stone-100 text-stone-400`;
  if (jacket) {
    return `<span class="${box}"><img src="${esc(jacket)}" alt="" loading="lazy" decoding="async" data-img-fallback class="h-full w-full object-cover" /></span>`;
  }
  if (!link) return `<span class="${box}">${musicIcon('note', 'h-1/2 w-1/2 opacity-60')}</span>`;
  const inner = link.thumb
    ? `<img src="${esc(link.thumb)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-img-fallback class="h-full w-full object-cover" /><span class="absolute inset-0 flex items-center justify-center text-white/90 drop-shadow">${musicIcon('play', 'h-1/3 w-1/3')}</span>`
    : `<span class="flex flex-col items-center gap-0.5 text-accent-700">${musicIcon(KIND_ICON[link.kind], 'h-1/2 w-1/2')}</span>`;
  if (!asLink) return `<span class="${box}" title="${esc(link.label)}">${inner}</span>`;
  return `<a href="${esc(link.href)}" target="_blank" rel="noopener noreferrer" class="${box} z-10 no-underline hover:ring-2 hover:ring-accent-300" title="${esc(link.label)}" aria-label="${esc(link.label)}(外部サイトが開きます)">${inner}</a>`;
}

const staticUrl = (file: string, version: string): string => `${withBase(`/data/${file}.json`)}?v=${encodeURIComponent(version)}`;

export const loadSongsClient = async (version = '') => {
  const r = await loadClientLazy(siteConfig.songsApiUrl, normalizeSongs, staticUrl('songs', version));
  return { songs: r.items, error: r.error };
};
export const loadAlbumsClient = async (version = '') => {
  const r = await loadClientLazy(siteConfig.albumsApiUrl, normalizeAlbums, staticUrl('albums', version));
  return { albums: r.items, error: r.error };
};
export const loadMusicCreatorsClient = async (version = '') => {
  const r = await loadClientLazy(siteConfig.musicCreatorsApiUrl, normalizeMusicCreators, staticUrl('music-creators', version));
  return { creators: r.items, error: r.error };
};
