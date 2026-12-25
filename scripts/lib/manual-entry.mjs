/**
 * ストーリーDB / シリーズDB への手元追加と更新。
 * 保存した行は stories.json / series.json にすぐ載せ、manual-additions.json にも残す。
 * シート取り込みはファイルを置き換えたあと、このファイルの同じ id を手元の内容で戻す。
 */
import crypto from 'node:crypto';
import path from 'node:path';
import { canonicalCategoryName } from '../../src/lib/story-categories.ts';
import { normalizeXPostUrl } from '../../src/lib/x-post.ts';
import { DATA_DIR, compact, readJson, writeJson } from './notion-import.mjs';
import { parseNum, sanitizeHttpUrl } from './sheets-csv.mjs';
import { namesByNo, peopleOptions } from './name-picker.mjs';

export const MANUAL_ADDITIONS_FILE = 'manual-additions.json';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HEX_ID_RE = /^[0-9a-f]{12}$/;

const str = (v) => (v === undefined || v === null ? '' : String(v));

export function splitList(value) {
  if (Array.isArray(value)) {
    return value.flatMap((item) => splitList(item));
  }
  return str(value)
    .split(/[,、\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const uniq = (list) => [...new Set(list)];

export function newHexId(used) {
  for (let i = 0; i < 32; i++) {
    const id = crypto.randomBytes(6).toString('hex');
    if (!used.has(id)) return id;
  }
  throw new Error('新しい ID を作れませんでした');
}

function parsePublicImages(value, errors) {
  const out = {};
  const lines = Array.isArray(value)
    ? value
    : value && typeof value === 'object'
      ? Object.entries(value).map(([n, imagePath]) => `${n} ${imagePath}`)
      : str(value).split('\n');
  for (const line of lines) {
    const text = str(line).trim();
    if (!text) continue;
    const match = text.match(/^(\d+)\s+(\S.*)$/);
    if (!match) {
      errors.push(`公開画像は「連番 パス」の行にしてください: ${text}`);
      continue;
    }
    const imagePath = match[2].trim();
    if (imagePath.startsWith('private/') || imagePath.includes('..') || imagePath.startsWith('/')) {
      errors.push(`公開画像に個人用パスや絶対パスは書けません: ${imagePath}`);
      continue;
    }
    out[match[1]] = imagePath;
  }
  return out;
}

function publicImagesText(images) {
  return Object.entries(images || {})
    .map(([key, imagePath]) => `${key} ${imagePath}`)
    .join('\n');
}

function resolveByIdOrName(token, rows, label) {
  const hitById = rows.find((r) => r.id === token);
  if (hitById) return { row: hitById };
  const byName = rows.filter((r) => r.name === token);
  if (byName.length === 1) return { row: byName[0] };
  if (byName.length > 1) return { error: `${label}「${token}」が複数あります。id を指定してください` };
  return { error: `${label}が見つかりません: ${token}` };
}

function urlOf(input, key, label, errors) {
  const raw = str(input[key]).trim();
  if (!raw) return '';
  const parsed = sanitizeHttpUrl(raw);
  if (parsed.invalid) {
    errors.push(`${label} の URL が不正です`);
    return '';
  }
  return parsed.value;
}

function boolOf(value) {
  return value === true || value === 'true' || value === '1' || value === 'on';
}

function hasKey(input, key) {
  return input != null && Object.prototype.hasOwnProperty.call(input, key);
}

export function applyPublished(record, input) {
  const value = input?.published;
  const text = str(value).trim().toLowerCase();
  const hidden = value === false || value === 0 || text === 'false' || text === '0' || text === 'no' || text === '非公開';
  if (hidden) record.published = false;
  else delete record.published;
  return record;
}

function textField(input, existing, key) {
  if (hasKey(input, key)) return str(input[key]).trim();
  return existing && existing[key] != null ? str(existing[key]).trim() : '';
}

function boolField(input, existing, key) {
  if (hasKey(input, key)) return boolOf(input[key]);
  return Boolean(existing?.[key]);
}

function numField(input, existing, key, label, errors) {
  if (!hasKey(input, key)) return existing && existing[key] != null ? existing[key] : null;
  const text = str(input[key]).trim();
  if (!text) return null;
  const n = parseNum(text);
  if (n === null) errors.push(`${label}は数値です`);
  return n;
}

function urlField(input, existing, key, label, errors) {
  if (!hasKey(input, key)) return existing ? str(existing[key]).trim() : '';
  return urlOf(input, key, label, errors);
}

function listField(input, existing, key) {
  if (hasKey(input, key)) return uniq(splitList(input[key]));
  return Array.isArray(existing?.[key]) ? [...existing[key]] : [];
}

/** フォームの songs / albums、または songIds / albumIds。未送信なら既存を残す */
function linkedIds(input, existing, keys, storedKey, rows, label, errors) {
  const key = keys.find((name) => hasKey(input, name));
  if (!key) return Array.isArray(existing?.[storedKey]) ? [...existing[storedKey]] : [];
  const out = [];
  for (const token of uniq(splitList(input[key]))) {
    const hit = resolveByIdOrName(token, rows, label);
    if (hit.error) errors.push(hit.error);
    else if (!out.includes(hit.row.id)) out.push(hit.row.id);
  }
  return out;
}

/**
 * 入力と既存配列から、追加または上書きする1件とリンク先を決める。配列は変更しない。
 * 渡していない項目は、既存行があるときその値を残す。
 * ctx: { stories, series, characters, songs, albums }
 */
export function planManualEntry(input, ctx) {
  const errors = [];
  const warnings = [];
  const stories = Array.isArray(ctx?.stories) ? ctx.stories : [];
  const series = Array.isArray(ctx?.series) ? ctx.series : [];
  const characters = Array.isArray(ctx?.characters) ? ctx.characters : [];
  const songs = Array.isArray(ctx?.songs) ? ctx.songs : [];
  const albums = Array.isArray(ctx?.albums) ? ctx.albums : [];
  const kind = input?.kind === 'story' || input?.kind === 'series' ? input.kind : '';
  if (!kind) errors.push('種別は story か series です');

  const requested = str(input?.id).trim();
  const pool = kind === 'story' ? stories : series;
  const other = kind === 'story' ? series : stories;
  const existing = requested ? pool.find((row) => row.id === requested) : null;
  if (requested && other.some((row) => row.id === requested)) errors.push('この id は別の種別で使われています');

  const name = textField(input, existing, 'name');
  if (!name) errors.push('名前は必須です');

  const date = textField(input, existing, 'date');
  if (kind === 'story' && !date) errors.push('ストーリーの初出日は必須です');
  if (date && !DATE_RE.test(date)) errors.push('初出日は YYYY-MM-DD です');

  const charNames = new Set(characters.map((c) => c.name));
  const unitsOf = new Map(characters.map((c) => [c.name, Array.isArray(c.units) ? c.units : []]));
  const charList = listField(input, existing, 'characters');
  for (const n of charList) {
    if (!charNames.has(n)) errors.push(`キャラクターが見つかりません: ${n}`);
  }
  const pickup = listField(input, existing, 'pickupCharacters');
  for (const n of pickup) {
    if (!charNames.has(n)) errors.push(`ピックアップのキャラクターが見つかりません: ${n}`);
  }
  const units = hasKey(input, 'characters') || !existing
    ? uniq(charList.flatMap((n) => unitsOf.get(n) ?? []))
    : [...(existing.units || [])];

  const seriesTouched = hasKey(input, 'series') || hasKey(input, 'seriesIds');
  const storyTouched = hasKey(input, 'stories') || hasKey(input, 'storyIds');
  const seriesIds = [];
  if (kind === 'story' && (seriesTouched || !existing)) {
    for (const token of uniq(splitList(seriesTouched ? (input.series ?? input.seriesIds) : []))) {
      const hit = resolveByIdOrName(token, series, 'シリーズ');
      if (hit.error) errors.push(hit.error);
      else if (!seriesIds.includes(hit.row.id)) seriesIds.push(hit.row.id);
    }
  } else if (existing) {
    seriesIds.push(...(existing.seriesIds || []));
  }
  const storyIds = [];
  if (kind === 'series' && (storyTouched || !existing)) {
    for (const token of uniq(splitList(storyTouched ? (input.stories ?? input.storyIds) : []))) {
      const hit = resolveByIdOrName(token, stories, 'ストーリー');
      if (hit.error) errors.push(hit.error);
      else if (!storyIds.includes(hit.row.id)) storyIds.push(hit.row.id);
    }
  } else if (existing) {
    storyIds.push(...(existing.storyIds || []));
  }

  const mediaTouched = hasKey(input, 'media') || !existing;
  const mediaList = mediaTouched ? uniq(splitList(input?.media)) : kind === 'story' ? (existing?.media ? [existing.media] : []) : [...(existing?.media || [])];
  let media = '';
  if (kind === 'story') {
    media = mediaList[0] || '';
    if (mediaList.length > 1) warnings.push('ストーリーのメディアは1つだけ保存します');
    if (!media) warnings.push('メディアが空です');
  }
  if (kind === 'series' && mediaList.length === 0) warnings.push('メディアが空です');

  const songIds = linkedIds(input, existing, ['songs', 'songIds'], 'songIds', songs, '楽曲', errors);
  const albumIds = linkedIds(input, existing, ['albums', 'albumIds'], 'albumIds', albums, 'アルバム', errors);

  const categories = uniq(listField(input, existing, 'categories').map(canonicalCategoryName));
  if (categories.length === 0) warnings.push('カテゴリが空です');
  if (charList.length === 0) warnings.push('キャラクターが空です');

  const officialUrl = urlField(input, existing, 'officialUrl', '公式', errors);
  const otherUrl = urlField(input, existing, 'otherUrl', 'その他', errors);
  const wikiUrl = urlField(input, existing, 'wikiUrl', 'Wiki', errors);
  const archiveUrl = urlField(input, existing, 'archiveUrl', 'アーカイブ', errors);
  const realEventSeries = kind === 'series' && categories.includes('リアルイベント');
  const seriesOfficialUrl = !realEventSeries
    ? ''
    : hasKey(input, 'officialUrl') || hasKey(input, 'archiveUrl')
      ? officialUrl || archiveUrl
      : str(existing?.officialUrl || existing?.archiveUrl).trim();
  const seriesArchiveUrl = realEventSeries ? '' : archiveUrl;
  let xPostUrl = '';
  if (hasKey(input, 'xPostUrl') || !existing) {
    const xRaw = str(input?.xPostUrl).trim();
    if (xRaw) {
      xPostUrl = normalizeXPostUrl(xRaw);
      if (!xPostUrl) errors.push('X の URL は https://x.com/ユーザー/status/数字 の形式です');
    }
  } else {
    xPostUrl = str(existing?.xPostUrl).trim();
  }

  const episodeNo = numField(input, existing, 'episodeNo', '話数', errors);
  const episodeCount = numField(input, existing, 'episodeCount', 'エピソード数', errors);
  const stillCount = numField(input, existing, 'stillCount', 'スチル枚数', errors);
  const videoStart = numField(input, existing, 'videoStart', '動画の開始位置', errors);
  const order = numField(input, existing, 'order', '並び順', errors);
  const hasVoice = hasKey(input, 'voiceWatchable')
    ? boolOf(input.hasVoice) || boolOf(input.voiceWatchable)
    : boolField(input, existing, 'hasVoice');
  const voiceMissing = hasKey(input, 'voiceWatchable')
    ? hasVoice && !boolOf(input.voiceWatchable)
    : boolField(input, existing, 'voiceMissing');

  if (kind === 'story' && name && date && stories.some((s) => s.id !== existing?.id && s.name === name && s.date === date)) {
    warnings.push('同じ名前・同じ初出日のストーリーが既にあります');
  }
  if (kind === 'series' && name && series.some((s) => s.id !== existing?.id && s.name === name)) {
    warnings.push('同じ名前のシリーズが既にあります');
  }

  const seriesPublicImages =
    kind === 'series' ? (hasKey(input, 'publicImages') || !existing ? parsePublicImages(input?.publicImages, errors) : existing.publicImages) : null;

  if (!kind || errors.length > 0) {
    return { ok: false, errors, warnings, id: '', href: '', story: null, series: null, seriesIds: [], storyIds: [], updated: false };
  }

  const used = new Set([...stories, ...series].map((r) => r.id).filter(Boolean));
  const id = existing ? existing.id : HEX_ID_RE.test(requested) && !used.has(requested) ? requested : newHexId(used);

  const publish = (record) => {
    if (hasKey(input, 'published') || !existing) applyPublished(record, input);
    else if (existing.published === false) record.published = false;
    return record;
  };

  if (kind === 'story') {
    const story = publish(compact({
      ...(existing || {}),
      id,
      name,
      date,
      media,
      categories,
      seriesIds,
      characters: charList,
      pickupCharacters: pickup,
      units,
      paidTypes: listField(input, existing, 'paidTypes'),
      tags: listField(input, existing, 'tags'),
      synopsis: textField(input, existing, 'synopsis'),
      note: textField(input, existing, 'note'),
      altNames: listField(input, existing, 'altNames'),
      episodeNo,
      episodeCount,
      episodeLabel: textField(input, existing, 'episodeLabel'),
      stillCount,
      hasVoice,
      voiceMissing,
      isEpisode: boolField(input, existing, 'isEpisode') || episodeNo !== null,
      isMulti: boolField(input, existing, 'isMulti'),
      timelineHidden: boolField(input, existing, 'timelineHidden'),
      timelineOnly: boolField(input, existing, 'timelineOnly'),
      order,
      relatedIds: listField(input, existing, 'relatedIds'),
      songIds,
      albumIds,
      sourceId: textField(input, existing, 'sourceId'),
      videoId: textField(input, existing, 'videoId'),
      videoStart,
      archiveMissing: boolField(input, existing, 'archiveMissing'),
      officialUrl,
      otherUrl,
      xPostUrl,
      magazineId: textField(input, existing, 'magazineId'),
    }));
    return { ok: true, errors, warnings, id, href: `/stories/${id}/`, story, series: null, seriesIds, storyIds: [], updated: Boolean(existing) };
  }

  const refsTouched = hasKey(input, 'refCards') || hasKey(input, 'refCostumes') || hasKey(input, 'refManga');
  const seriesRow = publish(compact({
    ...(existing || {}),
    id,
    name,
    date,
    media: mediaList,
    categories,
    characters: charList,
    units,
    storyIds,
    relatedIds: listField(input, existing, 'relatedIds'),
    songIds,
    albumIds,
    wikiUrl,
    officialUrl: seriesOfficialUrl,
    archiveUrl: seriesArchiveUrl,
    otherUrl,
    text: textField(input, existing, 'text'),
    note: textField(input, existing, 'note'),
    altNames: listField(input, existing, 'altNames'),
    portalId: textField(input, existing, 'portalId'),
    isSerial: boolField(input, existing, 'isSerial'),
    order,
    publicImages: seriesPublicImages,
    refs: refsTouched || !existing
      ? {
          cards: uniq(splitList(input?.refCards)),
          costumes: uniq(splitList(input?.refCostumes)),
          manga: uniq(splitList(input?.refManga)),
        }
      : existing.refs,
  }));
  return { ok: true, errors, warnings, id, href: `/series/${id}/`, story: null, series: seriesRow, seriesIds: [], storyIds, updated: Boolean(existing) };
}

function upsert(list, row) {
  const index = list.findIndex((item) => item?.id === row.id);
  if (index >= 0) list[index] = row;
  else list.push(row);
}

/** nextIds に含まれる行へ ownerId を足し、外れた行からは外す */
function relink(rows, ownerId, field, nextIds) {
  const want = new Set(nextIds);
  for (const row of rows) {
    if (!row?.id || row.deleted === true) continue;
    const list = Array.isArray(row[field]) ? [...row[field]] : [];
    const has = list.includes(ownerId);
    if (want.has(row.id) && !has) row[field] = [...list, ownerId];
    else if (!want.has(row.id) && has) row[field] = list.filter((id) => id !== ownerId);
  }
}

function tombstone(manual, key, id) {
  const prev = (Array.isArray(manual[key]) ? manual[key] : []).filter((row) => row?.id !== id);
  prev.push({ id, deleted: true });
  manual[key] = prev;
}

function cloneStory(raw) {
  return {
    ...raw,
    categories: [...(raw.categories || [])],
    seriesIds: [...(raw.seriesIds || [])],
    characters: [...(raw.characters || [])],
    pickupCharacters: [...(raw.pickupCharacters || [])],
    units: [...(raw.units || [])],
    paidTypes: [...(raw.paidTypes || [])],
    tags: [...(raw.tags || [])],
    altNames: [...(raw.altNames || [])],
    relatedIds: [...(raw.relatedIds || [])],
    songIds: [...(raw.songIds || [])],
    albumIds: [...(raw.albumIds || [])],
  };
}

function cloneSeries(raw) {
  return {
    ...raw,
    categories: [...(raw.categories || [])],
    media: [...(raw.media || [])],
    altNames: [...(raw.altNames || [])],
    characters: [...(raw.characters || [])],
    units: [...(raw.units || [])],
    storyIds: [...(raw.storyIds || [])],
    relatedIds: [...(raw.relatedIds || [])],
    songIds: [...(raw.songIds || [])],
    albumIds: [...(raw.albumIds || [])],
    refs: {
      cards: [...(raw.refs?.cards || [])],
      costumes: [...(raw.refs?.costumes || [])],
      manga: [...(raw.refs?.manga || [])],
    },
  };
}

function applyManualRows(rows, extra, clone, { requireDate = false } = {}) {
  const counts = { added: 0, replaced: 0, removed: 0 };
  const latest = new Map();
  for (const raw of extra || []) if (raw?.id) latest.set(raw.id, raw);
  for (const raw of latest.values()) {
    const index = rows.findIndex((row) => row?.id === raw.id);
    if (raw.deleted === true) {
      if (index >= 0) {
        rows.splice(index, 1);
        counts.removed += 1;
      }
      continue;
    }
    if (!raw.name || (requireDate && !raw.date)) continue;
    const copy = clone(raw);
    if (index >= 0) {
      rows[index] = copy;
      counts.replaced += 1;
    } else {
      rows.push(copy);
      counts.added += 1;
    }
  }
  return counts;
}

/**
 * シート取り込みの結果に、手元の追加・更新・削除を戻す。
 * 同じ id は手元の内容で置き換える。呼び出し側の双方向リンク処理より前に使う。
 */
export function mergeManualAdditions(seriesOut, storiesOut, manual) {
  const stories = applyManualRows(storiesOut, manual?.stories, cloneStory, { requireDate: true });
  const series = applyManualRows(seriesOut, manual?.series, cloneSeries);
  return {
    stories: stories.added,
    series: series.added,
    replacedStories: stories.replaced,
    replacedSeries: series.replaced,
    removedStories: stories.removed,
    removedSeries: series.removed,
  };
}

/** 削除印の無い手元 id。取り込みのリンク和集合で、この行のリンク一覧を正にする */
export function manualOwnedIds(manual) {
  const ids = (list) => new Set((list || []).filter((row) => row?.id && row.deleted !== true).map((row) => row.id));
  return { stories: ids(manual?.stories), series: ids(manual?.series) };
}

function emptyManual() {
  return { stories: [], series: [] };
}

export async function listManualOptions(opts = {}) {
  const dir = opts.dataDir || DATA_DIR;
  const [stories, series, characters, categoriesFile, songs, albums] = await Promise.all([
    readJson(path.join(dir, 'stories.json'), []),
    readJson(path.join(dir, 'series.json'), []),
    readJson(path.join(dir, 'characters.json'), []),
    readJson(path.join(dir, 'story-categories.json'), { categories: [] }),
    readJson(path.join(dir, 'songs.json'), []),
    readJson(path.join(dir, 'albums.json'), []),
  ]);
  const media = new Set(['モバエム', 'エムステ', 'サイスタ', 'ポータル', 'ツアマス', 'その他']);
  for (const row of stories) if (row.media) media.add(row.media);
  for (const row of series) for (const m of row.media || []) if (m) media.add(m);
  const categories = new Set((categoriesFile.categories || []).map((c) => canonicalCategoryName(c.name)).filter(Boolean));
  for (const row of stories) for (const c of row.categories || []) if (c) categories.add(canonicalCategoryName(c));
  for (const row of series) for (const c of row.categories || []) if (c) categories.add(canonicalCategoryName(c));
  const byName = (a, b) => a.name.localeCompare(b.name, 'ja');
  const searchText = (...parts) => parts.flat().filter(Boolean).join('\n');
  return {
    characters: namesByNo(characters),
    characterCatalog: peopleOptions(characters),
    media: [...media],
    categories: [...categories].sort((a, b) => a.localeCompare(b, 'ja')),
    series: series
      .map((s) => ({
        id: s.id,
        name: s.name,
        date: s.date || '',
        text: searchText(s.altNames, s.text, s.note, s.media, s.categories, s.characters, s.units),
      }))
      .sort(byName),
    stories: stories
      .map((s) => ({
        id: s.id,
        name: s.name,
        date: s.date || '',
        text: searchText(s.altNames, s.synopsis, s.note, s.media, s.categories, s.characters, s.units, s.tags, s.episodeLabel),
      }))
      .sort(byName),
    songs: songs
      .map((s) => ({ id: s.id, name: s.name, date: s.date || '' }))
      .sort(byName),
    albums: albums
      .map((s) => ({ id: s.id, name: s.name, date: s.date || '' }))
      .sort(byName),
  };
}

export async function commitManualEntry(input, opts = {}) {
  const dir = opts.dataDir || DATA_DIR;
  const [stories, series, characters, songs, albums, manualRaw] = await Promise.all([
    readJson(path.join(dir, 'stories.json'), []),
    readJson(path.join(dir, 'series.json'), []),
    readJson(path.join(dir, 'characters.json'), []),
    readJson(path.join(dir, 'songs.json'), []),
    readJson(path.join(dir, 'albums.json'), []),
    readJson(path.join(dir, MANUAL_ADDITIONS_FILE), emptyManual()),
  ]);
  const plan = planManualEntry(input, { stories, series, characters, songs, albums });
  if (!plan.ok) return { ...plan, dryRun: Boolean(opts.dryRun) };
  if (opts.dryRun) return { ...plan, dryRun: true };

  const manual = {
    ...(manualRaw && typeof manualRaw === 'object' ? manualRaw : {}),
    stories: Array.isArray(manualRaw?.stories) ? manualRaw.stories : [],
    series: Array.isArray(manualRaw?.series) ? manualRaw.series : [],
  };

  if (plan.story) {
    upsert(stories, plan.story);
    upsert(manual.stories, plan.story);
    relink(series, plan.id, 'storyIds', plan.seriesIds);
    relink(manual.series, plan.id, 'storyIds', plan.seriesIds);
  } else if (plan.series) {
    upsert(series, plan.series);
    upsert(manual.series, plan.series);
    relink(stories, plan.id, 'seriesIds', plan.storyIds);
    relink(manual.stories, plan.id, 'seriesIds', plan.storyIds);
  }

  await writeJson(path.join(dir, 'stories.json'), stories);
  await writeJson(path.join(dir, 'series.json'), series);
  await writeJson(path.join(dir, MANUAL_ADDITIONS_FILE), manual, { pretty: true });
  return { ...plan, dryRun: false };
}

function entryValues(kind, row) {
  const common = {
    name: row.name || '',
    date: row.date || '',
    media: kind === 'story' ? (row.media ? [row.media] : []) : [...(row.media || [])],
    categories: [...(row.categories || [])].map(canonicalCategoryName),
    characters: [...(row.characters || [])],
    note: row.note || '',
    published: row.published !== false,
  };
  if (kind === 'story') {
    return {
      ...common,
      seriesIds: [...(row.seriesIds || [])],
      songIds: [...(row.songIds || [])],
      albumIds: [...(row.albumIds || [])],
      synopsis: row.synopsis || '',
      officialUrl: row.officialUrl || '',
      otherUrl: row.otherUrl || '',
      xPostUrl: row.xPostUrl || '',
      isEpisode: Boolean(row.isEpisode),
      episodeNo: row.episodeNo ?? '',
      episodeCount: row.episodeCount ?? '',
      episodeLabel: row.episodeLabel || '',
      stillCount: row.stillCount ?? '',
      hasVoice: Boolean(row.hasVoice),
      voiceWatchable: Boolean(row.hasVoice) && !row.voiceMissing,
      sourceId: row.sourceId || '',
      videoId: row.videoId || '',
      order: row.order ?? '',
    };
  }
  return {
    ...common,
    storyIds: [...(row.storyIds || [])],
    songIds: [...(row.songIds || [])],
    albumIds: [...(row.albumIds || [])],
    text: row.text || '',
    wikiUrl: row.wikiUrl || '',
    officialUrl: row.officialUrl || ((row.categories || []).includes('リアルイベント') ? row.archiveUrl || '' : ''),
    archiveUrl: (row.categories || []).includes('リアルイベント') ? '' : row.archiveUrl || '',
    otherUrl: row.otherUrl || '',
    isSerial: Boolean(row.isSerial),
    publicImages: publicImagesText(row.publicImages),
  };
}

export async function readManualEntry(kind, id, opts = {}) {
  if (kind !== 'story' && kind !== 'series') return { ok: false, errors: ['種別は story か series です'] };
  const target = str(id).trim();
  if (!target) return { ok: false, errors: ['行を選んでください'] };
  const dir = opts.dataDir || DATA_DIR;
  const rows = await readJson(path.join(dir, kind === 'story' ? 'stories.json' : 'series.json'), []);
  const row = rows.find((item) => item?.id === target);
  if (!row) return { ok: false, errors: ['行が見つかりません'] };
  return { ok: true, kind, id: target, values: entryValues(kind, row) };
}

/** 既存行を JSON から外す。manual-additions には削除印を残し、取り込みで戻さない */
export async function deleteManualEntry(kind, id, opts = {}) {
  if (kind !== 'story' && kind !== 'series') return { ok: false, errors: ['種別は story か series です'], warnings: [] };
  const target = str(id).trim();
  if (!target) return { ok: false, errors: ['削除する行を選んでください'], warnings: [] };
  const dir = opts.dataDir || DATA_DIR;
  const [stories, series, manualRaw] = await Promise.all([
    readJson(path.join(dir, 'stories.json'), []),
    readJson(path.join(dir, 'series.json'), []),
    readJson(path.join(dir, MANUAL_ADDITIONS_FILE), emptyManual()),
  ]);
  const rows = kind === 'story' ? stories : series;
  const index = rows.findIndex((row) => row?.id === target);
  if (index < 0) return { ok: false, errors: ['行が見つかりません'], warnings: [] };
  const removed = rows[index];
  if (opts.dryRun) return { ok: true, errors: [], warnings: [], id: target, deleted: true, dryRun: true, name: removed.name || target };

  rows.splice(index, 1);
  const manual = {
    ...(manualRaw && typeof manualRaw === 'object' ? manualRaw : {}),
    stories: Array.isArray(manualRaw?.stories) ? manualRaw.stories : [],
    series: Array.isArray(manualRaw?.series) ? manualRaw.series : [],
  };
  if (kind === 'story') {
    relink(series, target, 'storyIds', []);
    relink(manual.series, target, 'storyIds', []);
    tombstone(manual, 'stories', target);
  } else {
    relink(stories, target, 'seriesIds', []);
    relink(manual.stories, target, 'seriesIds', []);
    tombstone(manual, 'series', target);
  }
  await writeJson(path.join(dir, 'stories.json'), stories);
  await writeJson(path.join(dir, 'series.json'), series);
  await writeJson(path.join(dir, MANUAL_ADDITIONS_FILE), manual, { pretty: true });
  return { ok: true, errors: [], warnings: [], id: target, deleted: true, dryRun: false, name: removed.name || target };
}
