/**
 * 別チェックアウトの新しいシリーズ・楽曲・アルバム・クリエイターを、今の JSON に足す。
 * 同じ id は空欄と日付だけ補い、今ある行は消さない。ストーリーはこちらが新しいので行自体は足さない。
 *
 *   node scripts/merge-newer-archive.mjs /path/to/other/okoge-log.github.io
 */
import path from 'node:path';
import { DATA_DIR, readJson, writeJson } from './lib/notion-import.mjs';

const sourceRoot = path.resolve(process.argv[2] || '');
if (!sourceRoot) {
  console.error('統合元のディレクトリを指定してください');
  process.exit(1);
}
const sourceData = path.join(sourceRoot, 'src/data');

function union(current, incoming) {
  const out = [...(current || [])];
  const seen = new Set(out);
  for (const value of incoming || []) {
    if (seen.has(value)) continue;
    out.push(value);
    seen.add(value);
  }
  return out;
}

function fill(current, incoming) {
  const out = { ...current };
  const incomingDate = String(incoming.date || '');
  const currentDate = String(current.date || '');
  if (incomingDate && incomingDate > currentDate) out.date = incomingDate;
  for (const [key, value] of Object.entries(incoming)) {
    if (key === 'id' || key === 'date') continue;
    if (value == null || value === '' || (Array.isArray(value) && value.length === 0)) continue;
    const prev = out[key];
    if (Array.isArray(value)) {
      out[key] = union(Array.isArray(prev) ? prev : [], value);
      continue;
    }
    if (prev == null || prev === '') out[key] = value;
  }
  return out;
}

function insertByDate(rows, row, direction) {
  const date = row.date || (direction === 'desc' ? '' : '9999-99-99');
  const index = rows.findIndex((item) => {
    const other = item.date || (direction === 'desc' ? '' : '9999-99-99');
    return direction === 'desc' ? other < date : other > date;
  });
  if (index < 0) rows.push(row);
  else rows.splice(index, 0, row);
}

function mergeById(current, incoming, direction) {
  const byId = new Map(current.map((row) => [row.id, row]));
  let added = 0;
  let filled = 0;
  for (const row of incoming) {
    const prev = byId.get(row.id);
    if (!prev) {
      insertByDate(current, row, direction);
      byId.set(row.id, row);
      added += 1;
      continue;
    }
    const next = fill(prev, row);
    if (JSON.stringify(next) !== JSON.stringify(prev)) {
      Object.keys(prev).forEach((key) => delete prev[key]);
      Object.assign(prev, next);
      filled += 1;
    }
  }
  return { added, filled };
}

function linkStories(stories, series) {
  const storyById = new Map(stories.map((story) => [story.id, story]));
  let links = 0;
  for (const row of series) {
    for (const storyId of row.storyIds || []) {
      const story = storyById.get(storyId);
      if (!story) continue;
      const ids = story.seriesIds || [];
      if (ids.includes(row.id)) continue;
      story.seriesIds = [...ids, row.id];
      links += 1;
    }
  }
  return links;
}

function relinkMusic(songs, albums, creators) {
  const albumsById = new Map(albums.map((row) => [row.id, row]));
  const songsById = new Map(songs.map((row) => [row.id, row]));
  const creatorsById = new Map(creators.map((row) => [row.id, row]));
  for (const song of songs) {
    song.albumIds = (song.albumIds || []).filter((id) => albumsById.has(id));
    for (const key of ['composerIds', 'lyricistIds', 'arrangerIds']) {
      song[key] = (song[key] || []).filter((id) => creatorsById.has(id));
    }
  }
  for (const album of albums) {
    const ids = [...(album.songIds || [])];
    const seen = new Set(ids);
    for (const song of songs) {
      if (!(song.albumIds || []).includes(album.id) || seen.has(song.id)) continue;
      ids.push(song.id);
      seen.add(song.id);
    }
    album.songIds = ids.filter((id) => songsById.has(id));
  }
  for (const creator of creators) creator.counts = { composer: 0, lyricist: 0, arranger: 0, songs: 0 };
  for (const song of songs) {
    const seen = new Set();
    for (const [key, role] of [
      ['composerIds', 'composer'],
      ['lyricistIds', 'lyricist'],
      ['arrangerIds', 'arranger'],
    ]) {
      for (const id of song[key] || []) {
        creatorsById.get(id).counts[role] += 1;
        seen.add(id);
      }
    }
    for (const id of seen) creatorsById.get(id).counts.songs += 1;
  }
}

async function main() {
  const stories = await readJson(path.join(DATA_DIR, 'stories.json'), []);
  const series = await readJson(path.join(DATA_DIR, 'series.json'), []);
  const songs = await readJson(path.join(DATA_DIR, 'songs.json'), []);
  const albums = await readJson(path.join(DATA_DIR, 'albums.json'), []);
  const creators = await readJson(path.join(DATA_DIR, 'music-creators.json'), []);

  const sourceStories = await readJson(path.join(sourceData, 'stories.json'), []);
  const sourceSeries = await readJson(path.join(sourceData, 'series.json'), []);
  const sourceSongs = await readJson(path.join(sourceData, 'songs.json'), []);
  const sourceAlbums = await readJson(path.join(sourceData, 'albums.json'), []);
  const sourceCreators = await readJson(path.join(sourceData, 'music-creators.json'), []);

  const seriesResult = mergeById(series, sourceSeries, 'desc');
  const albumResult = mergeById(albums, sourceAlbums, 'asc');
  const songResult = mergeById(songs, sourceSongs, 'asc');
  const creatorResult = mergeById(creators, sourceCreators, 'asc');

  const storyById = new Map(stories.map((story) => [story.id, story]));
  const seriesIds = new Set(series.map((row) => row.id));
  let storyLinks = 0;
  for (const source of sourceStories) {
    const story = storyById.get(source.id);
    if (!story) continue;
    const extra = (source.seriesIds || []).filter((id) => seriesIds.has(id) && !(story.seriesIds || []).includes(id));
    if (!extra.length) continue;
    story.seriesIds = [...(story.seriesIds || []), ...extra];
    storyLinks += extra.length;
  }
  storyLinks += linkStories(stories, series);
  relinkMusic(songs, albums, creators);

  await writeJson(path.join(DATA_DIR, 'series.json'), series);
  await writeJson(path.join(DATA_DIR, 'stories.json'), stories);
  await writeJson(path.join(DATA_DIR, 'albums.json'), albums);
  await writeJson(path.join(DATA_DIR, 'songs.json'), songs);
  await writeJson(path.join(DATA_DIR, 'music-creators.json'), creators);

  const newest = (rows) => rows.reduce((max, row) => ((row.date || '') > max ? row.date : max), '');
  console.log(`シリーズ ${series.length} 件 (追加 ${seriesResult.added} / 補完 ${seriesResult.filled}) 最新 ${newest(series)}`);
  console.log(`楽曲 ${songs.length} 件 (追加 ${songResult.added} / 補完 ${songResult.filled}) 最新 ${newest(songs)}`);
  console.log(`アルバム ${albums.length} 件 (追加 ${albumResult.added} / 補完 ${albumResult.filled}) 最新 ${newest(albums)}`);
  console.log(`クリエイター ${creators.length} 件 (追加 ${creatorResult.added} / 補完 ${creatorResult.filled})`);
  console.log(`ストーリーへ戻したシリーズ参照 ${storyLinks} 件`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
