import { siteConfig } from '../config/site';
import albumsJson from '../data/albums.json';
import albumsMeta from '../data/albums.meta.json';
import creatorsJson from '../data/music-creators.json';
import creatorsMeta from '../data/music-creators.meta.json';
import songsJson from '../data/songs.json';
import songsMeta from '../data/songs.meta.json';
import { loadFromApi } from './data-source';
import { normalizeAlbums, normalizeMusicCreators, normalizeSongs } from './music';
import type { AlbumEntry, MusicCreatorEntry, SongEntry } from './types';

/** ビルド時 (Astro サーバー側) 専用。クライアントのバンドルには含めない */
const SONGS = normalizeSongs(songsJson);
const ALBUMS = normalizeAlbums(albumsJson);
const CREATORS = normalizeMusicCreators(creatorsJson);

const fetchedAt = (m: unknown): string => (m as { fetchedAt?: string }).fetchedAt ?? '';
export const songsVersion = (): string => fetchedAt(songsMeta);
export const albumsVersion = (): string => fetchedAt(albumsMeta);
export const creatorsVersion = (): string => fetchedAt(creatorsMeta);

export const loadSongsAtBuild = (): Promise<SongEntry[]> => loadFromApi(siteConfig.songsApiUrl, normalizeSongs, SONGS, '楽曲');
export const loadAlbumsAtBuild = (): Promise<AlbumEntry[]> => loadFromApi(siteConfig.albumsApiUrl, normalizeAlbums, ALBUMS, 'アルバム');
export const loadMusicCreatorsAtBuild = (): Promise<MusicCreatorEntry[]> =>
  loadFromApi(siteConfig.musicCreatorsApiUrl, normalizeMusicCreators, CREATORS, '楽曲クリエイター');
