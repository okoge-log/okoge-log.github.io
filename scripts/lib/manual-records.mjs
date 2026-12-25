/**
 * 衣装・資料・カード・ライト・楽曲の手元追加と更新。
 * 保存した行は各 JSON に書き、manual-additions.json にも残す。
 * 取り込みスクリプトは同じ id をこのファイルの内容で上書きする。
 */
import path from 'node:path';
import { DATA_DIR, compact, readJson, writeJson } from './notion-import.mjs';
import { MANUAL_ADDITIONS_FILE, applyPublished, newHexId, splitList } from './manual-entry.mjs';
import { nextArchiveCharacterId, prepareArchiveCharacter } from './archive-character.mjs';
import { callPairKey, callsOfPair, preferencesOf, preferenceStrings, replaceCallPair, replacePreferences } from './call-lists.mjs';
import { callThumbFromWeb, callThumbRel, webFromCallThumb } from './call-table-data.mjs';
import { parseNum, sanitizeHttpUrl } from './sheets-csv.mjs';
import { callPeopleOptions, callUnitOptions, peopleByNo, peopleOptions } from './name-picker.mjs';
import { patternChoiceList, splitPatterns } from '../../src/lib/call-table-patterns.ts';
import { CALL_TABLE_PRIMARY_CHARACTER_TYPES } from '../../src/lib/call-table-character-sort.ts';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HEX_ID_RE = /^[0-9a-f]{12}$/;
const ITEM_ID_RE = /^[0-9a-f]{12}-\d{2}$/;
const HEX_COLOR_RE = /^#?[0-9a-fA-F]{6}$/;

const str = (v) => (v === undefined || v === null ? '' : String(v));
const uniq = (list) => [...new Set(list)];

async function listIcons() {
  try {
    const { listCallIcons } = await import('./thumbnails.mjs');
    return await listCallIcons();
  } catch {
    return [];
  }
}

const LIGHT_TYPES = ['ユニット', '個人', '属性', 'ブランド', 'その他'];
const LIGHT_KINDS = ['コンサートライト', 'リングライト', 'バングルライト', 'マルチカラーライト'];
const VARIANT_TYPES = ['ユニット', 'アイドル', '属性', 'その他'];
const COLOR_KINDS = ['ユニット', '個人', '属性', 'ブランド', '天地四心伝', 'その他'];
const COLOR_VARIATION_KINDS = ['ブランド', '天地四心伝', 'その他'];
const MEDIA = ['モバエム', 'エムステ', 'サイスタ', 'ポータル', 'ツアマス', 'その他'];
const PREFERENCE_CATEGORIES = ['好きな食べ物', '好きなもの・こと', '苦手な食べ物', '苦手なもの・こと'];

const CALL_FILE = 'call-table.json';
const CALL_ID = {
  call: { prefix: 'R', width: 5 },
  callCharacter: { prefix: 'C', width: 4 },
  callBrand: { prefix: 'B', width: 2 },
  callUnit: { prefix: 'U', width: 2 },
};

export const RECORD_KINDS = {
  character: { file: 'characters.json', sidecar: 'characters', label: 'キャラクター', href: (id) => `/characters/${id}/` },
  call: { file: CALL_FILE, sidecar: 'calls', label: '呼称', href: () => '/call-table/' },
  callCharacter: { file: CALL_FILE, sidecar: 'callCharacters', label: '呼称のキャラクター', href: () => '/call-table/' },
  callBrand: { file: CALL_FILE, sidecar: 'callBrands', label: '呼称のブランド', href: () => '/call-table/' },
  callUnit: { file: CALL_FILE, sidecar: 'callUnits', label: '呼称のユニット', href: () => '/call-table/' },
  costume: { file: 'costumes.json', sidecar: 'costumes', label: '衣装＆立ち絵', href: (id) => `/costumes/${id}/` },
  costumeType: { file: 'costume-types.json', sidecar: 'costumeTypes', label: '衣装種類', href: (id) => `/costume-types/${id}/` },
  document: { file: 'documents.json', sidecar: 'documents', label: '資料', href: (id) => `/documents/${id}/` },
  card: { file: 'cards.json', sidecar: 'cards', label: 'フォト＆カード', href: (id) => `/cards/${id}/` },
  light: { file: 'lights.json', sidecar: 'lights', label: 'コンサートライト', href: (id) => `/lights/${id}/` },
  lightItem: { file: 'light-items.json', sidecar: 'lightItems', label: 'ライトのバリエーション', href: (row) => `/lights/${row.seriesId}/` },
  song: { file: 'songs.json', sidecar: 'songs', label: '楽曲', href: (id) => `/songs/${id}/` },
  album: { file: 'albums.json', sidecar: 'albums', label: 'アルバム', href: (id) => `/albums/${id}/` },
  creator: { file: 'music-creators.json', sidecar: 'creators', label: '楽曲クリエイター', href: (id) => `/music-creators/${id}/` },
  preference: { file: 'preferences.json', sidecar: 'preferences', label: '好き＆苦手', href: (id) => `/characters/${id}/` },
  color: { file: 'colors.json', sidecar: 'colors', label: 'カラー', href: () => '/edit/?kind=color' },
};

function compactKeep(obj, keepFalse = []) {
  const out = compact(obj);
  for (const key of keepFalse) if (obj[key] === false) out[key] = false;
  return out;
}

function urlOf(raw, label, errors) {
  const text = str(raw).trim();
  if (!text) return '';
  const parsed = sanitizeHttpUrl(text);
  if (parsed.invalid) {
    errors.push(`${label} の URL が不正です`);
    return '';
  }
  return parsed.value;
}

function dateOf(raw, errors, label = '日付') {
  const text = str(raw).trim();
  if (!text) return '';
  if (!DATE_RE.test(text)) errors.push(`${label} は YYYY-MM-DD です`);
  return text;
}

function numOf(raw, errors, label) {
  const text = str(raw).trim();
  if (!text) return null;
  const n = parseNum(text);
  if (n === null) errors.push(`${label} は数値です`);
  return n;
}

function boolOf(value) {
  return value === true || value === 'true' || value === '1' || value === 'on';
}

function namesOf(value) {
  return uniq(splitList(value));
}

function knownNames(list, known, label, errors) {
  const out = namesOf(list);
  for (const name of out) if (!known.has(name)) errors.push(`${label}が見つかりません: ${name}`);
  return out;
}

function unitsFrom(names, unitsOf) {
  return uniq(names.flatMap((name) => unitsOf.get(name) ?? []));
}

function resolveIds(value, rows, label, errors) {
  const ids = [];
  for (const token of namesOf(value)) {
    const byId = rows.find((row) => row.id === token);
    if (byId) {
      if (!ids.includes(byId.id)) ids.push(byId.id);
      continue;
    }
    const byName = rows.filter((row) => row.name === token);
    if (byName.length === 1) {
      if (!ids.includes(byName[0].id)) ids.push(byName[0].id);
    } else if (byName.length > 1) errors.push(`${label}「${token}」が複数あります。id を指定してください`);
    else errors.push(`${label}が見つかりません: ${token}`);
  }
  return ids;
}

function namesFor(ids, rows) {
  const byId = new Map(rows.map((row) => [row.id, row.name]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

function hexColor(raw, errors, label) {
  const text = str(raw).trim();
  if (!text) return '';
  if (!HEX_COLOR_RE.test(text)) {
    errors.push(`${label} は #rrggbb です`);
    return '';
  }
  return `#${text.replace('#', '').toLowerCase()}`;
}

function parseImages(value, errors) {
  const out = {};
  const lines = Array.isArray(value) ? value : str(value).split('\n');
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

function parseBatteries(value, errors) {
  const out = [];
  const lines = Array.isArray(value) ? value : str(value).split('\n');
  for (const line of lines) {
    const text = str(line).trim();
    if (!text) continue;
    const match = text.match(/^([A-Za-z0-9]+)\s*(?:x|×|\*)\s*(\d+)$/i) || text.match(/^([A-Za-z0-9]+)\s+(\d+)$/);
    if (!match) {
      errors.push(`電池は「CR2016 x 2」の形にしてください: ${text}`);
      continue;
    }
    out.push({ type: match[1].toUpperCase(), count: Number(match[2]) });
  }
  return out;
}

function imageText(images) {
  return Object.entries(images || [])
    .map(([key, imagePath]) => `${key} ${imagePath}`)
    .join('\n');
}

function batteryText(batteries) {
  return (batteries || []).map((battery) => `${battery.type} x ${battery.count}`).join('\n');
}

function choiceList(rows, key) {
  const set = new Set();
  for (const row of rows) {
    const value = row[key];
    if (Array.isArray(value)) for (const item of value) if (item) set.add(item);
    else if (value) set.add(value);
  }
  return [...set].sort((a, b) => String(a).localeCompare(String(b), 'ja'));
}

function lightVariationCatalog(ctx) {
  const hexOf = (name, colorKind) => {
    const hit = (ctx.colors || []).find((row) => row?.name === name && row?.kind === colorKind && row?.hex);
    return hit?.hex || '';
  };
  const option = (type, name, hex) => ({ type, name, ...(hex ? { hex } : {}) });
  return {
    units: peopleByNo(ctx.units).map((row) => ({ ...option('ユニット', row.name, hexOf(row.name, 'ユニット')), no: row.no ?? null, reading: row.reading || '' })),
    idols: peopleByNo(ctx.characters).map((row) => ({ ...option('アイドル', row.name, hexOf(row.name, '個人')), no: row.no ?? null, reading: row.reading || '' })),
    attributes: colorOptions(ctx, '属性'),
    brands: colorOptions(ctx, 'ブランド'),
    clans: colorOptions(ctx, '天地四心伝'),
    named: colorOptions(ctx, 'その他'),
  };
}

function colorOptions(ctx, kind) {
  const option = (type, name, hex) => ({ type, name, ...(hex ? { hex } : {}) });
  return [...(ctx.colors || [])]
    .filter((row) => row?.kind === kind && row?.name)
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || String(a.name).localeCompare(String(b.name), 'ja'))
    .map((row) => option(kind, row.name, row.hex || ''));
}

function variationKeyOf(item, known) {
  const units = Array.isArray(item?.units) ? item.units.filter(Boolean) : [];
  const characters = Array.isArray(item?.characters) ? item.characters.filter(Boolean) : [];
  const attribute = str(item?.attribute).trim();
  if (item?.variantType === 'アイドル' && characters.length === 1 && units.length === 0 && !attribute) return `アイドル\t${characters[0]}`;
  if (item?.variantType === 'ユニット' && units.length === 1 && characters.length === 0 && !attribute) return `ユニット\t${units[0]}`;
  if (item?.variantType === '属性' && attribute && units.length === 0 && characters.length === 0) return `属性\t${attribute}`;
  const label = str(item?.label).trim();
  const many = Array.isArray(item?.colors) && item.colors.filter(Boolean).length > 1;
  if (!many && label && units.length === 0 && characters.length === 0 && !attribute && item?.variantType === 'その他' && known) {
    for (const kindName of COLOR_VARIATION_KINDS) {
      const key = `${kindName}\t${label}`;
      if (known.has(key)) return key;
    }
  }
  return `keep:${item?.id || ''}`;
}

function knownVariationKeys(catalog) {
  const keys = new Map();
  for (const opt of [...(catalog.units || []), ...(catalog.idols || []), ...(catalog.attributes || []), ...(catalog.brands || []), ...(catalog.clans || []), ...(catalog.named || [])]) {
    keys.set(`${opt.type}\t${opt.name}`, opt);
  }
  return keys;
}

function catalogOptions(catalog) {
  return [...(catalog.units || []), ...(catalog.idols || []), ...(catalog.attributes || []), ...(catalog.brands || []), ...(catalog.clans || []), ...(catalog.named || [])];
}

function selectionKeys(item, known, catalog) {
  const direct = variationKeyOf(item, known);
  if (!direct.startsWith('keep:')) return [direct];
  const units = Array.isArray(item?.units) ? item.units.filter(Boolean) : [];
  const characters = Array.isArray(item?.characters) ? item.characters.filter(Boolean) : [];
  const attribute = str(item?.attribute).trim();
  const keys = [];
  const add = (type, name) => {
    const key = `${type}\t${name}`;
    if (known.has(key) && !keys.includes(key)) keys.push(key);
  };
  for (const name of units) add('ユニット', name);
  for (const name of characters) add('アイドル', name);
  if (attribute) add('属性', attribute);
  if (keys.length) return keys;
  const hexes = (Array.isArray(item?.colors) && item.colors.length ? item.colors : item?.color ? [item.color] : []).map((hex) => str(hex).toLowerCase());
  if (!hexes.length) return null;
  const prefs = item?.variantType === 'ユニット'
    ? ['ユニット', 'アイドル', '属性', 'ブランド', '天地四心伝', 'その他']
    : item?.variantType === 'アイドル'
      ? ['アイドル', 'ユニット', '属性', 'ブランド', '天地四心伝', 'その他']
      : item?.variantType === '属性'
        ? ['属性', 'その他', '天地四心伝', 'ブランド', 'ユニット', 'アイドル']
        : ['その他', '天地四心伝', 'ブランド', '属性', 'ユニット', 'アイドル'];
  const used = new Set();
  for (const hex of hexes) {
    let hit = null;
    for (const type of prefs) {
      hit = catalogOptions(catalog).find((opt) => opt.type === type && str(opt.hex).toLowerCase() === hex && !used.has(`${opt.type}\t${opt.name}`));
      if (hit) break;
    }
    if (!hit) return null;
    const key = `${hit.type}\t${hit.name}`;
    used.add(key);
    keys.push(key);
  }
  return keys;
}

function bundleLabel(names) {
  if (names.length <= 1) return names[0] || '';
  if (names.length <= 3) return names.join('、');
  return `${names[0]} ほか${names.length - 1}`;
}

function bundleFrom(opts) {
  const units = opts.filter((opt) => opt.type === 'ユニット').map((opt) => opt.name);
  const characters = opts.filter((opt) => opt.type === 'アイドル').map((opt) => opt.name);
  const attributes = opts.filter((opt) => opt.type === '属性').map((opt) => opt.name);
  const hexes = [...new Set(opts.map((opt) => str(opt.hex).toLowerCase()).filter(Boolean))];
  let variantType = 'その他';
  if (units.length) variantType = 'ユニット';
  else if (characters.length && opts.every((opt) => opt.type === 'アイドル')) variantType = 'アイドル';
  else if (attributes.length && opts.every((opt) => opt.type === '属性')) variantType = '属性';
  return {
    bundle: true,
    label: bundleLabel(opts.map((opt) => opt.name)),
    variantType,
    units,
    characters,
    attribute: attributes.length === 1 && opts.length === 1 ? attributes[0] : '',
    hexes,
  };
}

export function lightVariationState(seriesId, ctx) {
  const catalog = lightVariationCatalog(ctx);
  const known = knownVariationKeys(catalog);
  const selected = [];
  const extras = [];
  const seen = new Set();
  for (const item of (ctx.lightItems || []).filter((row) => row?.seriesId === seriesId)) {
    const keys = selectionKeys(item, known, catalog);
    if (keys && keys.every((key) => known.has(key))) {
      for (const key of keys) {
        if (seen.has(key)) continue;
        seen.add(key);
        selected.push(key);
      }
    } else extras.push({ id: item.id, label: item.label || item.name || item.id });
  }
  return { selected, extras };
}

export function planLightVariations(seriesId, selected, items, catalog, opts = {}) {
  const errors = [];
  const known = knownVariationKeys(catalog);
  const want = new Set((Array.isArray(selected) ? selected : []).map((key) => str(key)));
  const mine = (items || []).filter((row) => row?.seriesId === seriesId);
  const byKey = new Map();
  const extras = [];
  for (const item of mine) {
    const key = variationKeyOf(item, known);
    if (!key.startsWith('keep:') && known.has(key) && !byKey.has(key)) byKey.set(key, item);
    else extras.push(item);
  }
  for (const key of want) {
    if (key.startsWith('keep:')) {
      if (!mine.some((item) => `keep:${item.id}` === key)) errors.push('残すバリエーションが見つかりません');
    } else if (!known.has(key)) errors.push(`バリエーションが不明です: ${key.replace('\t', ' ')}`);
  }
  if (opts.multi) {
    const picked = [];
    const seen = new Set();
    for (const opt of catalogOptions(catalog)) {
      const key = `${opt.type}\t${opt.name}`;
      if (!want.has(key) || seen.has(key)) continue;
      seen.add(key);
      picked.push(opt);
    }
    const keepIds = new Set([...want].filter((key) => key.startsWith('keep:')).map((key) => key.slice(5)));
    const doomed = mine.filter((item) => !keepIds.has(item.id));
    const bundle = picked.length ? bundleFrom(picked) : null;
    const reuse = bundle && doomed.length ? doomed[0] : null;
    return {
      create: bundle ? [{ ...bundle, reuseId: reuse?.id || '' }] : [],
      remove: bundle ? doomed.slice(1) : doomed,
      errors,
      bundled: picked.length > 1,
    };
  }
  const create = [];
  const remove = [];
  for (const [key, opt] of known) {
    if (want.has(key) && !byKey.has(key)) create.push(opt);
    if (!want.has(key) && byKey.has(key)) remove.push(byKey.get(key));
  }
  for (const item of extras) {
    if (!want.has(`keep:${item.id}`)) remove.push(item);
  }
  return { create, remove, errors, bundled: false };
}

function catalog(rows, hint) {
  return rows
    .map((row) => ({
      id: row.id,
      name: row.name || row.label || row.callName || row.id,
      hint: [hint ? hint(row) : row.date || '', row.published === false ? '非公開' : ''].filter(Boolean).join('・'),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ja') || String(a.hint).localeCompare(String(b.hint), 'ja'));
}

function relink(ownerId, nextIds, targets, backField) {
  const want = new Set(nextIds);
  const changed = [];
  for (const target of targets) {
    const list = Array.isArray(target[backField]) ? [...target[backField]] : [];
    const has = list.includes(ownerId);
    if (want.has(target.id) && !has) {
      target[backField] = [...list, ownerId];
      changed.push(target);
    } else if (!want.has(target.id) && has) {
      target[backField] = list.filter((id) => id !== ownerId);
      changed.push(target);
    }
  }
  return changed;
}

export function overlayManual(rows, sidecarKey, manual) {
  const extra = Array.isArray(manual?.[sidecarKey]) ? manual[sidecarKey] : [];
  const counts = { added: 0, replaced: 0, removed: 0 };
  const tombstones = new Set(extra.filter((raw) => raw?.deleted === true && raw.id).map((raw) => raw.id));
  if (tombstones.size > 0) {
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      if (!tombstones.has(rows[i]?.id)) continue;
      rows.splice(i, 1);
      counts.removed += 1;
    }
  }
  const index = new Map(rows.map((row, i) => [row.id, i]));
  for (const raw of extra) {
    if (!raw?.id || raw.deleted === true) continue;
    const copy = { ...raw };
    if (index.has(raw.id)) {
      rows[index.get(raw.id)] = copy;
      counts.replaced += 1;
    } else {
      rows.push(copy);
      index.set(raw.id, rows.length - 1);
      counts.added += 1;
    }
  }
  return counts;
}

export async function keepManual(rowsByKey, opts = {}) {
  const dir = opts.dataDir || DATA_DIR;
  const manual = await readJson(path.join(dir, MANUAL_ADDITIONS_FILE), {});
  const notes = [];
  for (const [key, rows] of Object.entries(rowsByKey)) {
    const counts = overlayManual(rows, key, manual);
    if (counts.added || counts.replaced || counts.removed) notes.push(`${key} 追加${counts.added} 更新${counts.replaced} 削除${counts.removed}`);
  }
  if (notes.length) console.log(`手動編集を維持: ${notes.join(' / ')}`);
  return { changed: notes.length > 0 };
}

/** 楽曲・アルバム・クリエイターの相互参照と担当数を、手動追加を含めて揃える */
export function relinkMusic(songs, albums, creators) {
  const albumById = new Map(albums.map((row) => [row.id, row]));
  const songById = new Map(songs.map((row) => [row.id, row]));
  const creatorById = new Map(creators.map((row) => [row.id, row]));
  for (const song of songs) song.albumIds = (song.albumIds || []).filter((id) => albumById.has(id));
  for (const album of albums) {
    const ids = new Set(album.songIds || []);
    for (const song of songs) if ((song.albumIds || []).includes(album.id)) ids.add(song.id);
    album.songIds = [...ids].filter((id) => songById.has(id));
  }
  for (const creator of creators) creator.counts = { composer: 0, lyricist: 0, arranger: 0, songs: 0 };
  for (const song of songs) {
    const seen = new Set();
    for (const [key, role] of [['composerIds', 'composer'], ['lyricistIds', 'lyricist'], ['arrangerIds', 'arranger']]) {
      song[key] = (song[key] || []).filter((id) => creatorById.has(id));
      for (const id of song[key]) {
        creatorById.get(id).counts[role] += 1;
        seen.add(id);
      }
    }
    for (const id of seen) creatorById.get(id).counts.songs += 1;
  }
}

async function loadJson(dir, file) {
  return readJson(path.join(dir, file), []);
}

async function readCallTable(dir) {
  const own = await readJson(path.join(dir, CALL_FILE), null);
  const data = own || (await readJson(path.join(dir, 'call-table.sample.json'), {}));
  return {
    version: data.version,
    brands: Array.isArray(data.brands) ? data.brands : [],
    units: Array.isArray(data.units) ? data.units : [],
    characters: Array.isArray(data.characters) ? data.characters : [],
    items: Array.isArray(data.items) ? data.items : Array.isArray(data.entries) ? data.entries : [],
    ...(data.updatedAt ? { updatedAt: data.updatedAt } : {}),
  };
}

function nextCallId(rows, prefix, width) {
  let max = 0;
  const re = new RegExp(`^${prefix}(\\d+)$`);
  for (const row of rows) {
    const match = String(row.id || '').match(re);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}${String(max + 1).padStart(width, '0')}`;
}

async function loadContext(kind, opts = {}) {
  const dir = opts.dataDir || DATA_DIR;
  if (CALL_ID[kind]) {
    const callTable = await readCallTable(dir);
    return {
      callTable,
      preferences: await loadJson(dir, 'preferences.json'),
      characters: await loadJson(dir, 'characters.json'),
      units: await loadJson(dir, 'units.json'),
      charNames: new Set(),
      unitNames: new Set(),
      unitsOf: new Map(),
    };
  }
  const characters = await loadJson(dir, 'characters.json');
  const units = await loadJson(dir, 'units.json');
  const need = new Set(['characters', 'units']);
  if (['costume', 'costumeType', 'document', 'card', 'album', 'light'].includes(kind)) need.add('series');
  if (['costume', 'card'].includes(kind)) need.add('costumes');
  if (['costume', 'costumeType', 'card'].includes(kind)) need.add('costumeTypes');
  if (kind === 'card' || kind === 'costume') need.add('cards');
  if (kind === 'document') need.add('documents');
  if (kind === 'light' || kind === 'lightItem') need.add('lights');
  if (kind === 'light' || kind === 'lightItem') need.add('lightItems');
  if (kind === 'song' || kind === 'album') {
    need.add('songs');
    need.add('albums');
    need.add('creators');
  }
  if (kind === 'creator') need.add('creators');
  if (kind === 'preference' || kind === 'character') need.add('preferences');
  const ctx = {
    characters,
    units,
    charNames: new Set(characters.map((row) => row.name)),
    unitNames: new Set(units.map((row) => row.name)),
    unitsOf: new Map(characters.map((row) => [row.name, Array.isArray(row.units) ? row.units : []])),
  };
  if (need.has('series')) ctx.series = await loadJson(dir, 'series.json');
  if (need.has('costumes')) ctx.costumes = await loadJson(dir, 'costumes.json');
  if (need.has('costumeTypes')) ctx.costumeTypes = await loadJson(dir, 'costume-types.json');
  if (need.has('cards')) ctx.cards = await loadJson(dir, 'cards.json');
  if (need.has('documents')) ctx.documents = await loadJson(dir, 'documents.json');
  if (need.has('lights')) ctx.lights = await loadJson(dir, 'lights.json');
  if (need.has('lightItems')) ctx.lightItems = await loadJson(dir, 'light-items.json');
  if (kind === 'light' || kind === 'color') ctx.colors = await loadJson(dir, 'colors.json');
  if (need.has('songs')) ctx.songs = await loadJson(dir, 'songs.json');
  if (need.has('albums')) ctx.albums = await loadJson(dir, 'albums.json');
  if (need.has('creators')) ctx.creators = await loadJson(dir, 'music-creators.json');
  if (need.has('preferences')) {
    ctx.preferences = await loadJson(dir, 'preferences.json');
    ctx.callTable = await readCallTable(dir);
    ctx.callNames = new Set((ctx.callTable?.characters || []).map((row) => row.name));
  }
  ctx.primary = primaryRows(kind, ctx);
  return ctx;
}

function primaryRows(kind, ctx) {
  if (kind === 'character') return ctx.characters || [];
  if (kind === 'call') return ctx.callTable?.items || [];
  if (kind === 'callCharacter') return ctx.callTable?.characters || [];
  if (kind === 'callBrand') return ctx.callTable?.brands || [];
  if (kind === 'callUnit') return ctx.callTable?.units || [];
  if (kind === 'costume') return ctx.costumes;
  if (kind === 'costumeType') return ctx.costumeTypes;
  if (kind === 'document') return ctx.documents;
  if (kind === 'card') return ctx.cards;
  if (kind === 'light') return ctx.lights;
  if (kind === 'lightItem') return ctx.lightItems;
  if (kind === 'song') return ctx.songs;
  if (kind === 'album') return ctx.albums;
  if (kind === 'preference') return ctx.preferences || [];
  if (kind === 'color') return ctx.colors || [];
  return ctx.creators;
}

function field(key, label, type, extra = {}) {
  return { key, label, type, ...extra };
}

function publishedField() {
  return field('published', '公開状態', 'choice', {
    options: [
      ['true', '公開'],
      ['false', '非公開'],
    ],
    help: '非公開は一覧と詳細に出ません。未選択は公開です',
  });
}

function fieldsFor(kind, ctx) {
  if (kind === 'color') return recordFields(kind, ctx);
  return [publishedField(), ...recordFields(kind, ctx)];
}

function recordFields(kind, ctx) {
  if (CALL_ID[kind]) return callFields(kind, ctx);
  const charOptions = peopleOptions(ctx.characters);
  const unitOptions = peopleOptions(ctx.units);
  const seriesOptions = catalog(ctx.series || []);
  const typeOptions = catalog(ctx.costumeTypes || []);
  const costumeOptions = catalog(ctx.costumes || [], (row) => row.character || '');
  const lightOptions = catalog(ctx.lights || []);
  const albumOptions = catalog(ctx.albums || []);
  const songOptions = catalog(ctx.songs || []);
  const creatorOptions = catalog(ctx.creators || []);
  const media = uniq([...MEDIA, ...choiceList(ctx.primary || [], 'media')]);
  if (kind === 'character') {
    return [
      field('name', '名前', 'text', { required: true }),
      field('reading', 'よみがな', 'text'),
      field('romaji', 'ローマ字表記', 'text'),
      field('no', 'No', 'number'),
      field('copy', 'コピー', 'text'),
      field('selfIntro', '自己紹介', 'textarea'),
      field('cv', 'CV', 'text'),
      field('cv2', 'CV2', 'text'),
      field('zodiac', '星座', 'text'),
      field('bloodType', '血液型', 'text'),
      field('birthplace', '出身地', 'text'),
      field('bwh', 'スリーサイズ', 'text'),
      field('hobby', '趣味', 'text'),
      field('skill', '特技', 'text'),
      field('motto', '座右の銘', 'text'),
      field('education', '学歴・職業', 'textarea'),
      field('licenses', '資格', 'text'),
      field('languages', '話せる言語', 'text'),
      field('otherPersonal', 'その他の個人情報', 'textarea'),
      field('otherAffiliation', '315プロ以外の所属先', 'text'),
      field('otherAffiliationNote', '所属先の備考', 'textarea', { help: '詳細ページで所属先にホバーすると表示します。リンクは [文字](URL)' }),
      field('note', '備考', 'textarea'),
      field('callPattern', '呼び方のパターン', 'textarea'),
      field('honorificPattern', '敬語・口調のパターン', 'textarea'),
      field('attribute', '属性', 'text'),
      field('handedness', '利き手', 'text'),
      field('age', '年齢', 'number'),
      field('height', '身長', 'number'),
      field('weight', '体重', 'number'),
      field('shoeSize', '靴のサイズ', 'number'),
      field('birthMonth', '誕生日（月）', 'number'),
      field('birthDay', '誕生日（日）', 'number'),
      field('isUnitLeader', 'ユニットリーダー', 'bool'),
      field('hasIdolNo', 'アイドルNoあり', 'bool'),
      field('units', 'ユニット', 'names', { options: unitOptions, picker: true }),
      field('firstPerson', '一人称', 'text'),
      field('producerCallName', 'Pの呼び方', 'text'),
      field('preferences', '好き＆嫌い', 'preferenceList'),
      field('thumb', 'サムネイル', 'thumb', { help: '画像を選ぶかドロップします。行の保存でデータに残ります' }),
      field('image', 'イメージ画像', 'text'),
      field('icon', 'アイコン', 'text'),
    ];
  }
  if (kind === 'preference') {
    return [
      field('character', 'キャラクター', 'name', { options: [...charOptions, ...[...(ctx.callNames || [])].filter((name) => !ctx.charNames.has(name)).sort((a, b) => a.localeCompare(b, 'ja'))], required: true }),
      field('preferences', '好き＆嫌い', 'preferenceList'),
    ];
  }
  if (kind === 'preference-legacy') {
    return [
      field('character', 'キャラクター', 'name', { options: charOptions, required: true }),
      field('category', 'カテゴリ', 'choice', { options: PREFERENCE_CATEGORIES.map((name) => [name, name]) }),
      field('name', '内容', 'text', { required: true, help: '好き・苦手の項目' }),
      field('note', '備考', 'textarea', { help: '出典や補足。リンクは [文字](URL)' }),
      field('status', '状態', 'choice', {
        options: [
          ['', ''],
          ['保留', '保留'],
        ],
        help: '保留は詳細ページに出しません',
      }),
      field('order', '並び順', 'number'),
    ];
  }
  if (kind === 'costume') {
    return [
      field('name', '名前', 'text', { required: true }),
      field('typeId', '衣装種類', 'one', { options: typeOptions }),
      field('character', 'キャラクター', 'name', { options: charOptions }),
      field('relatedCharacters', '関連キャラクター', 'names', { options: charOptions, picker: true }),
      field('seriesIds', 'シリーズ', 'many', { options: seriesOptions }),
      field('media', 'メディア', 'choices', { options: media }),
      field('kinds', '表示種別', 'choices', { options: choiceList(ctx.costumes || [], 'kinds') }),
      field('variant', '通常/アナザー', 'text'),
      field('role', '役名', 'text'),
      field('photoName', '写真名', 'text'),
      field('date', '初出日', 'date'),
      field('order', '並び順', 'number'),
      field('storyOnly', 'ストーリー専用', 'bool'),
      field('cardIds', '関連カード', 'many', { options: catalog(ctx.cards || []) }),
      field('note', 'メモ', 'textarea'),
      field('wikiUrl', 'Wiki URL', 'url'),
      field('imageCredit', '画像クレジット', 'text'),
      field('publicImages', '公開画像', 'images', { help: 'ファイルをドロップするか選びます。プレビューは個人用と公開用で分かれます。公開にしたものだけ「連番 パス」で保存します' }),
    ];
  }
  if (kind === 'costumeType') {
    return [
      field('name', '名前', 'text', { required: true }),
      field('summary', '要約', 'textarea'),
      field('description', '説明', 'textarea'),
      field('media', 'メディア', 'choices', { options: media }),
      field('tags', 'タグ', 'lines'),
      field('characters', 'キャラクター', 'names', { options: charOptions, picker: true }),
      field('seriesIds', 'シリーズ', 'many', { options: seriesOptions }),
      field('relatedTypeIds', '関連する衣装種類', 'many', { options: typeOptions }),
      field('date', '初出日', 'date'),
      field('order', '並び順', 'number'),
      field('gameLimited', 'ゲーム限定', 'bool'),
      field('note', 'メモ', 'textarea'),
      field('wikiUrl', 'Wiki URL', 'url'),
      field('publicImages', '公開画像', 'images', { help: 'ファイルをドロップするか選びます。プレビューは個人用と公開用で分かれます。公開にしたものだけ「連番 パス」で保存します' }),
    ];
  }
  if (kind === 'document') {
    return [
      field('name', '名前', 'text', { required: true }),
      field('category', '区分', 'text', { help: '称号、LINK など' }),
      field('date', '日付', 'date'),
      field('order', '並び順', 'number'),
      field('tags', 'タグ', 'lines'),
      field('media', 'メディア', 'choices', { options: media }),
      field('characters', 'キャラクター', 'names', { options: charOptions, picker: true }),
      field('relatedCharacters', '関連キャラクター', 'names', { options: charOptions, picker: true }),
      field('seriesIds', 'シリーズ', 'many', { options: seriesOptions }),
      field('costumeName', '衣装名', 'text'),
      field('text', '本文', 'textarea'),
      field('note', 'メモ', 'textarea'),
      field('url', 'URL', 'url'),
      field('imageCredit', '画像クレジット', 'text'),
      field('publicImages', '公開画像', 'images', { help: 'ファイルをドロップするか選びます。プレビューは個人用と公開用で分かれます。公開にしたものだけ「連番 パス」で保存します' }),
    ];
  }
  if (kind === 'card') {
    return [
      field('name', '名前', 'text', { required: true }),
      field('rarity', 'レアリティ', 'text'),
      field('media', 'メディア', 'text'),
      field('date', '日付', 'date'),
      field('order', '並び順', 'number'),
      field('seriesIds', 'シリーズ', 'many', { options: seriesOptions }),
      field('characters', 'キャラクター', 'names', { options: charOptions, picker: true }),
      field('mainCharacters', 'メインキャラクター', 'names', { options: charOptions, picker: true }),
      field('relatedCharacters', '関連キャラクター', 'names', { options: charOptions, picker: true }),
      field('costumeTypeIds', '衣装種類', 'many', { options: typeOptions }),
      field('costumeIds', '衣装＆立ち絵', 'many', { options: costumeOptions }),
      field('costumeName', '衣装名', 'text'),
      field('role', '役名', 'text'),
      field('playScene', '劇中劇', 'bool'),
      field('tourType', 'ツアー種別', 'text'),
      field('tourNo1', 'ツアー番号1', 'text'),
      field('tourNo2', 'ツアー番号2', 'text'),
      field('text', 'テキスト', 'textarea'),
      field('note', 'メモ', 'textarea'),
      field('wikiUrl', 'Wiki URL', 'url'),
      field('gallery', '画像', 'images', { privateOnly: true, help: 'カード画像は個人用です。公開データにはパスを書きません' }),
    ];
  }
  if (kind === 'light') {
    return [
      field('name', '名前', 'text', { required: true }),
      field('shortName', '短い名前', 'text'),
      field('type', 'タイプ', 'choice', { options: LIGHT_TYPES }),
      field('kinds', '種別', 'choices', { options: uniq([...LIGHT_KINDS, ...choiceList(ctx.lights || [], 'kinds')]) }),
      field('colorType', '色の区分', 'text'),
      field('batteries', '電池', 'batteries', { help: '1行に「CR2016 x 2」' }),
      field('needsDriver', 'ドライバー', 'bool'),
      field('hiddenInTable', '一覧から隠す', 'bool'),
      field('event', 'イベント', 'text'),
      field('seriesIds', '関連シリーズ', 'many', { options: seriesOptions, help: '関連イベントに結びつけるシリーズ' }),
      field('date', '日付', 'date'),
      field('image', 'イラスト', 'image', { help: '公開用です。ドロップするかファイルを選びます' }),
      field('imageName', '画像ファイル名', 'text'),
    ];
  }
  if (kind === 'color') {
    return [
      field('name', '名前', 'text', { required: true }),
      field('colorKind', '種別', 'choice', { options: COLOR_KINDS }),
      field('hex', '色', 'text', { required: true, help: '#rrggbb' }),
      field('order', '並び順', 'number'),
    ];
  }
  if (kind === 'lightItem') {
    return [
      field('seriesId', '親ライト', 'one', { options: lightOptions, required: true }),
      field('label', 'ラベル', 'text', { required: true }),
      field('name', '商品名', 'text'),
      field('variantType', '振り分け', 'choice', { options: VARIANT_TYPES }),
      field('units', 'ユニット', 'names', { options: unitOptions, picker: true }),
      field('characters', 'キャラクター', 'names', { options: charOptions, picker: true }),
      field('attribute', '属性', 'text'),
      field('color', '色（1色）', 'text', { help: '#rrggbb' }),
      field('colors', '色（複数）', 'lines', { help: '1行に1色。複数あるときは color よりこちら' }),
      field('batteries', '電池の上書き', 'batteries', { help: '空なら親ライトの電池を使います' }),
      field('needsDriver', 'ドライバー', 'choice', { options: [['inherit', '親に合わせる'], ['yes', '必要'], ['no', '不要']] }),
      field('shopUrl', '商品 URL', 'url'),
      field('note', 'メモ', 'textarea'),
      field('order', '並び順', 'number'),
    ];
  }
  if (kind === 'song') {
    return [
      field('name', '曲名', 'text', { required: true }),
      field('reading', 'よみがな', 'text'),
      field('date', 'リリース日', 'date'),
      field('trackNo', 'トラック番号', 'number'),
      field('order', '並び順', 'number'),
      field('albumIds', 'アルバム', 'many', { options: albumOptions }),
      field('characters', '歌唱キャラクター', 'names', { options: charOptions, picker: true }),
      field('units', 'ユニット', 'names', { options: unitOptions, picker: true }),
      field('unitCredit', 'ユニット名義', 'text'),
      field('composerIds', '作曲', 'many', { options: creatorOptions }),
      field('lyricistIds', '作詞', 'many', { options: creatorOptions }),
      field('arrangerIds', '編曲', 'many', { options: creatorOptions }),
      field('composerText', '作曲（名義）', 'text'),
      field('lyricistText', '作詞（名義）', 'text'),
      field('arrangerText', '編曲（名義）', 'text'),
      field('video', '視聴 URL', 'url'),
      field('shop', '通販 URL', 'url'),
    ];
  }
  if (kind === 'album') {
    return [
      field('name', '名前', 'text', { required: true }),
      field('reading', 'よみがな', 'text'),
      field('subSeries', 'シリーズ！', 'text'),
      field('seriesNames', 'シリーズ名', 'lines'),
      field('date', 'リリース日', 'date'),
      field('order', '並び順', 'number'),
      field('url', '公式 URL', 'url'),
      field('characters', 'キャラクター', 'names', { options: charOptions, picker: true }),
      field('units', 'ユニット', 'names', { options: unitOptions, picker: true }),
      field('songIds', '収録曲', 'many', { options: songOptions }),
      field('video', '視聴 URL', 'url'),
      field('shop', '通販 URL', 'url'),
      field('text', '紹介', 'textarea'),
      field('gallery', 'ジャケット', 'images', { privateOnly: true, help: 'ジャケットは個人用です。新しいファイルを置くと、今のジャケットを置き換えます。公開データにはパスを書きません' }),
    ];
  }
  return [
    field('name', '名前', 'text', { required: true }),
    field('reading', 'よみがな', 'text'),
    field('aliases', '別名義', 'lines'),
  ];
}

function callPatternChoices(table) {
  const used = (key) => {
    const values = [];
    for (const row of [...(table?.items || []), ...(table?.characters || [])]) values.push(...splitPatterns(row?.[key]));
    return values;
  };
  return {
    call: patternChoiceList('call', used('callPattern')),
    honorific: patternChoiceList('honorific', used('honorificPattern')),
    firstPerson: patternChoiceList('firstPerson', used('firstPersonPattern')),
  };
}

function callCharacterTypeChoices(table) {
  const found = [];
  const seen = new Set();
  for (const row of table?.characters || []) {
    const type = str(row?.type).trim();
    if (!type || seen.has(type)) continue;
    seen.add(type);
    found.push(type);
  }
  const extra = found.filter((type) => !CALL_TABLE_PRIMARY_CHARACTER_TYPES.has(type)).sort((a, b) => a.localeCompare(b, 'ja'));
  return [...CALL_TABLE_PRIMARY_CHARACTER_TYPES, ...extra];
}

function callBrandHint(row, table) {
  const names = new Map((table?.brands || []).map((brand) => [brand.id, brand.name]));
  return (row.brandIds || []).map((id) => names.get(id) || id).filter(Boolean).join('・');
}

function callFields(kind, ctx) {
  const table = ctx.callTable;
  const people = callPeopleOptions(table?.characters || [], table, ctx.characters);
  const brands = catalog(table?.brands || []);
  const units = callUnitOptions(table?.units || [], table, ctx.units);
  if (kind === 'call') {
    return [
      field('callerId', '呼ぶ人', 'one', { options: people, required: true }),
      field('targetId', '呼ばれる人', 'one', { options: people }),
      field('targetGroup', 'グループ名', 'text', { help: '複数人への呼び方。呼ばれる人が空のときは必須' }),
      field('targetIds', 'グループのメンバー', 'many', { options: people, picker: true }),
      field('calls', '呼称', 'callList', { help: '既存の呼称は一覧のまま残します。追加した呼称は末尾に入ります。' }),
    ];
  }
  if (kind === 'callCharacter') {
    return [
      field('name', '名前', 'text', { required: true }),
      field('reading', 'よみがな', 'text'),
      field('romaji', 'ローマ字表記', 'text'),
      field('cv', 'CV', 'text'),
      field('relatedIds', '関連キャラクター', 'many', { options: people, picker: true }),
      field('type', 'キャラクタータイプ', 'text'),
      field('brandIds', 'ブランド', 'many', { options: brands }),
      field('unitIds', 'ユニット', 'many', { options: units, picker: true }),
      field('handedness', '利き手', 'text'),
      field('ageLabel', '年齢特殊', 'text'),
      field('age', '年齢', 'number'),
      field('bloodType', '血液型', 'text'),
      field('birthMonth', '誕生日（月）', 'number'),
      field('birthDay', '誕生日（日）', 'number'),
      field('height', '身長', 'number'),
      field('weight', '体重', 'number'),
      field('bust', 'スリーサイズ(B)', 'number'),
      field('waist', 'スリーサイズ(W)', 'number'),
      field('hip', 'スリーサイズ(H)', 'number'),
      field('birthplace', '出身地', 'text'),
      field('hobby', '趣味', 'text'),
      field('skill', '特技', 'text'),
      field('affiliation', '所属', 'text'),
      field('otherAffiliation', '所属（その他）', 'text'),
      field('grade', '学年', 'number'),
      field('color', '個人カラーコード', 'text', { help: '#rrggbb' }),
      field('note', '備考', 'textarea'),
      field('officialUrl', '公式紹介ページ', 'url'),
      field('weightLabel', '体重（特殊表記）', 'text'),
      field('bustLabel', 'スリーサイズ(B)(特殊表記）', 'text'),
      field('waistLabel', 'スリーサイズ(W)(特殊表記）', 'text'),
      field('hipLabel', 'スリーサイズ(H)(特殊表記）', 'text'),
      field('zodiacLabel', '星座(特殊表記）', 'text'),
      field('no', 'No', 'number'),
      field('attribute', '属性', 'text'),
      field('callPattern', '呼称パターン', 'text'),
      field('honorificPattern', '敬称パターン', 'text'),
      field('thumb', 'サムネイル', 'thumb', { help: '画像をドロップすると、ブランドと No から sidem/1.webp のようなパスで保存します。行の保存でデータに残ります' }),
    ];
  }
  if (kind === 'callBrand') {
    return [
      field('name', '名前', 'text', { required: true }),
      field('shortName', '略称', 'text'),
      field('color', '色', 'text', { help: '#rrggbb' }),
      field('no', 'No', 'number'),
    ];
  }
  return [
    field('name', '名前', 'text', { required: true }),
    field('color', '色', 'text', { help: '#rrggbb' }),
    field('no', 'No', 'number'),
    field('brandIds', 'ブランド', 'many', { options: brands }),
  ];
}

function recordHint(kind, row, ctx) {
  if (kind === 'call') return [row.caller, row.target || row.targetGroup].filter(Boolean).join(' → ');
  if (kind === 'callCharacter') return callBrandHint(row, ctx.callTable);
  if (kind === 'costume') return row.character || '';
  if (kind === 'lightItem') return (ctx.lights || []).find((light) => light.id === row.seriesId)?.name || row.seriesId || '';
  if (kind === 'color') return row.kind || '';
  if (kind === 'card') return row.rarity || row.date || '';
  if (kind === 'document') return row.category || '';
  if (kind === 'preference') return [row.character, row.category].filter(Boolean).join(' / ');
  return row.date || '';
}

export function valuesOf(kind, row) {
  const images = imageText(row.publicImages);
  const batteries = batteryText(row.batteries);
  const driver = row.needsDriver === true ? 'yes' : row.needsDriver === false ? 'no' : 'inherit';
  return {
    ...row,
    tags: (row.tags || []).join('\n'),
    seriesNames: (row.seriesNames || []).join('\n'),
    aliases: (row.aliases || []).join('\n'),
    colors: (row.colors || []).join('\n'),
    publicImages: images,
    batteries,
    needsDriver: kind === 'lightItem' ? driver : row.needsDriver === true,
    published: row.published === false ? 'false' : 'true',
    ...(kind === 'color' ? { colorKind: row.kind || '' } : {}),
  };
}

function assignId(kind, input, rows, errors) {
  const requested = str(input.id).trim();
  if (kind === 'character') {
    if (requested) {
      if (!rows.some((row) => String(row.id) === requested)) errors.push('指定した id の行がありません');
      return requested;
    }
    return nextArchiveCharacterId(rows);
  }
  if (CALL_ID[kind]) {
    const { prefix, width } = CALL_ID[kind];
    if (requested) {
      if (!new RegExp(`^${prefix}\\d{${width}}$`).test(requested)) errors.push('id の形式が不正です');
      else if (!rows.some((row) => row.id === requested)) errors.push('指定した id の行がありません');
      return requested;
    }
    return nextCallId(rows, prefix, width);
  }
  if (requested) {
    const ok = kind === 'lightItem' ? ITEM_ID_RE.test(requested) : HEX_ID_RE.test(requested);
    if (!ok) errors.push('id の形式が不正です');
    return requested;
  }
  if (kind === 'lightItem') {
    const parent = str(input.seriesId).trim();
    const used = rows
      .map((row) => (String(row.id).startsWith(`${parent}-`) ? Number(String(row.id).slice(parent.length + 1)) : 0))
      .filter((n) => Number.isInteger(n));
    const next = Math.max(0, ...used) + 1;
    return `${parent}-${String(next).padStart(2, '0')}`;
  }
  return newHexId(new Set(rows.map((row) => row.id)));
}

export function planManualRecord(kind, input, ctx) {
  const spec = RECORD_KINDS[kind];
  const errors = [];
  const warnings = [];
  if (!spec) {
    errors.push('種別が不明です');
    return { ok: false, errors, warnings, id: '', href: '', record: null, sidecar: [] };
  }
  const rows = primaryRows(kind, ctx) || [];
  const existing = str(input?.id).trim() ? rows.find((row) => row.id === str(input.id).trim()) : null;
  const name = str(input?.name).trim();
  if (kind !== 'lightItem' && kind !== 'call' && kind !== 'preference' && !name) errors.push('名前は必須です');
  if (kind === 'preference' && !str(input?.character).trim()) errors.push('キャラクターは必須です');
  if (kind === 'lightItem' && !str(input?.label).trim()) errors.push('ラベルは必須です');
  const date = dateOf(input?.date, errors);
  const order = numOf(input?.order, errors, '並び順');
  const trackNo = numOf(input?.trackNo, errors, 'トラック番号');
  const characters = knownNames(input?.characters, ctx.charNames, 'キャラクター', errors);
  const relatedCharacters = knownNames(input?.relatedCharacters, ctx.charNames, '関連キャラクター', errors);
  const mainCharacters = knownNames(input?.mainCharacters, ctx.charNames, 'メインキャラクター', errors);
  const explicitUnits = knownNames(input?.units, ctx.unitNames, 'ユニット', errors);
  const derivedUnits = unitsFrom(characters.length ? characters : [str(input?.character).trim()].filter(Boolean), ctx.unitsOf);
  const units = uniq([...explicitUnits, ...derivedUnits]);
  const seriesIds = ctx.series ? resolveIds(input?.seriesIds ?? input?.series, ctx.series, 'シリーズ', errors) : [];
  const publicImages = ['costume', 'costumeType', 'document'].includes(kind) ? parseImages(input?.publicImages, errors) : null;
  const batteries = ['light', 'lightItem'].includes(kind) ? parseBatteries(input?.batteries, errors) : null;
  const image = str(input?.image).trim();
  if (image && (image.startsWith('private/') || image.includes('..'))) errors.push('公開画像に個人用パスは書けません');

  let record = existing ? { ...existing } : {};

  if (kind === 'character') {
    const prepared = prepareArchiveCharacter({ ...input, id: existing?.id || '', thumbnail: webFromCallThumb(callThumbRel(input?.thumb)) || str(input?.thumbnail || '').trim() }, rows);
    if (!prepared.ok) errors.push(prepared.message);
    else {
      record = prepared.character;
      input._previousName = prepared.previousName || record.name;
      if (Array.isArray(input?.preferences)) Object.assign(record, preferenceStrings(input.preferences));
      delete record.thumb;
    }
  } else if (kind === 'call' && Array.isArray(input?.calls)) {
    const people = ctx.callTable?.characters || [];
    const callerId = resolveIds(input?.callerId, people, '呼ぶ人', errors)[0] || '';
    const targetId = resolveIds(input?.targetId, people, '呼ばれる人', errors)[0] || '';
    const targetIds = resolveIds(input?.targetIds, people, 'メンバー', errors);
    const targetGroup = str(input?.targetGroup).trim();
    if (!callerId) errors.push('呼ぶ人は必須です');
    if (!targetId && !targetGroup) errors.push('呼ばれる人か、グループ名が必要です');
    const byId = new Map(people.map((row) => [row.id, row.name]));
    if (!errors.length) {
      const pair = {
        callerId,
        caller: byId.get(callerId) || '',
        targetId,
        target: targetId ? byId.get(targetId) || '' : targetGroup,
        targetGroup,
        targetIds,
        targetMembers: targetIds.map((id) => byId.get(id)).filter(Boolean),
        isSelf: Boolean(callerId && targetId && callerId === targetId),
      };
      const items = replaceCallPair(rows, pair, input.calls);
      const calls = callsOfPair(items, callPairKey(pair));
      record = calls[0] ? { ...calls[0] } : { ...pair, callName: '' };
      input._calls = items;
    }
  } else if (kind === 'call') {
    const people = ctx.callTable?.characters || [];
    const callerId = resolveIds(input?.callerId, people, '呼ぶ人', errors)[0] || '';
    const targetId = resolveIds(input?.targetId, people, '呼ばれる人', errors)[0] || '';
    const targetIds = resolveIds(input?.targetIds, people, 'メンバー', errors);
    const callName = str(input?.callName || input?.name).trim();
    const targetGroup = str(input?.targetGroup).trim();
    if (!callName) errors.push('呼称は必須です');
    if (!callerId) errors.push('呼ぶ人は必須です');
    if (!targetId && !targetGroup) errors.push('呼ばれる人か、グループ名が必要です');
    const byId = new Map(people.map((row) => [row.id, row.name]));
    if (!errors.length) {
      record = {
        ...record,
        callerId,
        caller: byId.get(callerId) || '',
        targetId,
        target: targetId ? byId.get(targetId) || '' : '',
        targetGroup,
        targetIds,
        targetMembers: targetIds.map((id) => byId.get(id)).filter(Boolean),
        callName,
        firstPerson: str(input?.firstPerson).trim(),
        priority: numOf(input?.priority, errors, '順番'),
        callPattern: str(input?.callPattern).trim(),
        honorificPattern: str(input?.honorificPattern).trim(),
        firstPersonPattern: str(input?.firstPersonPattern).trim(),
        callerIsGroup: boolOf(input?.callerIsGroup),
        isSelf: Boolean(callerId && targetId && callerId === targetId),
        note: str(input?.note).trim(),
      };
    }
  } else if (kind === 'callCharacter') {
    const brandIds = resolveIds(input?.brandIds, ctx.callTable?.brands || [], 'ブランド', errors);
    const unitIds = resolveIds(input?.unitIds, ctx.callTable?.units || [], 'ユニット', errors);
    const rawThumb = str(input?.thumb).trim();
    const thumb = callThumbRel(rawThumb);
    if (rawThumb && !thumb) errors.push('サムネイルは sidem/1.webp のような相対パスです');
    const relatedIds = resolveIds(input?.relatedIds, ctx.callTable?.characters || [], '関連キャラクター', errors).filter((id) => id !== str(input?.id).trim());
    const color = hexColor(input?.color, errors, '個人カラーコード');
    const officialUrl = urlOf(input?.officialUrl, '公式紹介ページ', errors);
    if (!errors.length) {
      record = {
        ...record,
        name,
        reading: str(input?.reading).trim(),
        romaji: str(input?.romaji).trim(),
        cv: str(input?.cv).trim(),
        relatedIds,
        type: str(input?.type).trim(),
        brandIds,
        unitIds,
        handedness: str(input?.handedness).trim(),
        ageLabel: str(input?.ageLabel).trim(),
        age: numOf(input?.age, errors, '年齢'),
        bloodType: str(input?.bloodType).trim(),
        birthMonth: numOf(input?.birthMonth, errors, '誕生日（月）'),
        birthDay: numOf(input?.birthDay, errors, '誕生日（日）'),
        height: numOf(input?.height, errors, '身長'),
        weight: numOf(input?.weight, errors, '体重'),
        bust: numOf(input?.bust, errors, 'スリーサイズ(B)'),
        waist: numOf(input?.waist, errors, 'スリーサイズ(W)'),
        hip: numOf(input?.hip, errors, 'スリーサイズ(H)'),
        birthplace: str(input?.birthplace).trim(),
        hobby: str(input?.hobby).trim(),
        skill: str(input?.skill).trim(),
        likes: Object.prototype.hasOwnProperty.call(input || {}, 'likes') ? str(input.likes).trim() : str(existing?.likes).trim(),
        affiliation: str(input?.affiliation).trim(),
        otherAffiliation: str(input?.otherAffiliation).trim(),
        grade: numOf(input?.grade, errors, '学年'),
        color,
        note: str(input?.note).trim(),
        officialUrl,
        weightLabel: str(input?.weightLabel).trim(),
        bustLabel: str(input?.bustLabel).trim(),
        waistLabel: str(input?.waistLabel).trim(),
        hipLabel: str(input?.hipLabel).trim(),
        zodiacLabel: str(input?.zodiacLabel).trim(),
        no: numOf(input?.no, errors, 'No'),
        attribute: str(input?.attribute).trim(),
        callPattern: str(input?.callPattern).trim(),
        honorificPattern: str(input?.honorificPattern).trim(),
        thumb,
      };
      input._previousName = existing?.name || name;
    }
  } else if (kind === 'callBrand' || kind === 'callUnit') {
    const color = hexColor(input?.color, errors, '色');
    const brandIds = kind === 'callUnit' ? resolveIds(input?.brandIds, ctx.callTable?.brands || [], 'ブランド', errors) : [];
    if (!errors.length) {
      record = {
        ...record,
        name,
        shortName: str(input?.shortName).trim(),
        color,
        no: numOf(input?.no, errors, 'No'),
        ...(kind === 'callUnit' ? { brandIds } : {}),
      };
    }
  } else if (kind === 'preference' && Array.isArray(input?.preferences)) {
    const character = str(input?.character).trim();
    const known = ctx.charNames.has(character) || (ctx.callTable?.characters || []).some((row) => row.name === character);
    if (!known) errors.push(`キャラクターが見つかりません: ${character || '（空）'}`);
    if (!errors.length) {
      const characterId = String((ctx.characters || []).find((row) => row.name === character)?.id || existing?.characterId || '');
      const preferences = replacePreferences(ctx.preferences || [], character, input.preferences, { characterId });
      const own = preferencesOf(preferences, character);
      record = own[0] ? { ...own[0] } : { characterId, character, category: '', name: '', note: '', order: 0 };
      input._preferences = preferences;
      input._character = character;
    }
  } else if (kind === 'preference') {
    const character = str(input?.character).trim();
    if (!ctx.charNames.has(character)) errors.push(`キャラクターが見つかりません: ${character || '（空）'}`);
    const category = str(input?.category).trim();
    if (!PREFERENCE_CATEGORIES.includes(category)) errors.push('カテゴリが不正です');
    const status = str(input?.status).trim();
    if (status && status !== '保留') errors.push('状態は空か「保留」です');
    const characterId = String((ctx.characters || []).find((row) => row.name === character)?.id || existing?.characterId || '');
    if (!errors.length) {
      record = {
        ...record,
        characterId,
        character,
        category,
        name,
        note: str(input?.note).trim(),
        order: order ?? existing?.order ?? 0,
      };
      if (status) record.status = status;
      else delete record.status;
    }
  } else if (kind === 'costume') {
    const character = str(input?.character).trim();
    if (character && !ctx.charNames.has(character)) errors.push(`キャラクターが見つかりません: ${character}`);
    const typeId = ctx.costumeTypes ? resolveIds(input?.typeId, ctx.costumeTypes, '衣装種類', errors)[0] || '' : '';
    if (!typeId) warnings.push('衣装種類が空です');
    const cardIds = ctx.cards ? resolveIds(input?.cardIds, ctx.cards, 'カード', errors) : [];
    if (!errors.length) {
      record = {
        ...record,
        name,
        typeId,
        character,
        relatedCharacters,
        units: character ? unitsFrom([character], ctx.unitsOf) : [],
        seriesIds,
        seriesNames: namesFor(seriesIds, ctx.series || []),
        cardIds,
        media: namesOf(input?.media),
        kinds: namesOf(input?.kinds),
        variant: str(input?.variant).trim(),
        role: str(input?.role).trim(),
        photoName: str(input?.photoName).trim(),
        note: str(input?.note).trim(),
        imageCredit: str(input?.imageCredit).trim(),
        wikiUrl: urlOf(input?.wikiUrl, 'Wiki', errors),
        order,
        date,
        storyOnly: boolOf(input?.storyOnly),
        publicImages,
      };
    }
  } else if (kind === 'costumeType') {
    const relatedTypeIds = resolveIds(input?.relatedTypeIds, ctx.costumeTypes || [], '衣装種類', errors);
    if (!errors.length) {
      record = {
        ...record,
        name,
        summary: str(input?.summary).trim(),
        description: str(input?.description).trim(),
        note: str(input?.note).trim(),
        media: namesOf(input?.media),
        tags: namesOf(input?.tags),
        characters,
        seriesIds,
        seriesNames: namesFor(seriesIds, ctx.series || []),
        relatedTypeIds,
        wikiUrl: urlOf(input?.wikiUrl, 'Wiki', errors),
        order,
        date,
        gameLimited: boolOf(input?.gameLimited),
        publicImages,
      };
    }
  } else if (kind === 'document') {
    if (!errors.length) {
      record = {
        ...record,
        name,
        category: str(input?.category).trim(),
        seriesIds,
        tags: namesOf(input?.tags),
        media: namesOf(input?.media),
        characters,
        units: unitsFrom(characters, ctx.unitsOf),
        relatedCharacters,
        costumeName: str(input?.costumeName).trim(),
        text: str(input?.text).trim(),
        note: str(input?.note).trim(),
        url: urlOf(input?.url, 'URL', errors),
        imageCredit: str(input?.imageCredit).trim(),
        order,
        date,
        publicImages,
      };
    }
  } else if (kind === 'card') {
    const costumeTypeIds = resolveIds(input?.costumeTypeIds, ctx.costumeTypes || [], '衣装種類', errors);
    const costumeIds = resolveIds(input?.costumeIds, ctx.costumes || [], '衣装', errors);
    if (!errors.length) {
      record = {
        ...record,
        name,
        rarity: str(input?.rarity).trim(),
        media: str(input?.media).trim(),
        seriesIds,
        seriesNames: namesFor(seriesIds, ctx.series || []),
        characters,
        mainCharacters,
        units,
        relatedCharacters,
        costumeTypeIds,
        costumeIds,
        costumeName: str(input?.costumeName).trim(),
        role: str(input?.role).trim(),
        playScene: boolOf(input?.playScene),
        tourType: str(input?.tourType).trim(),
        tourNo1: str(input?.tourNo1).trim(),
        tourNo2: str(input?.tourNo2).trim(),
        text: str(input?.text).trim(),
        note: str(input?.note).trim(),
        wikiUrl: urlOf(input?.wikiUrl, 'Wiki', errors),
        date,
        order,
      };
    }
  } else if (kind === 'light') {
    const type = str(input?.type).trim();
    if (type && !LIGHT_TYPES.includes(type)) errors.push('ライトのタイプが不正です');
    const kinds = namesOf(input?.kinds);
    for (const item of kinds) if (!LIGHT_KINDS.includes(item)) errors.push(`ライト種別が不正です: ${item}`);
    const lightSeriesIds = input && Object.prototype.hasOwnProperty.call(input, 'seriesIds')
      ? seriesIds
      : Array.isArray(existing?.seriesIds) ? existing.seriesIds : [];
    if (!errors.length) {
      record = {
        ...record,
        name,
        shortName: str(input?.shortName).trim(),
        kinds,
        colorType: str(input?.colorType).trim(),
        type,
        batteries,
        needsDriver: boolOf(input?.needsDriver),
        hiddenInTable: boolOf(input?.hiddenInTable),
        event: str(input?.event).trim(),
        seriesIds: lightSeriesIds,
        date,
        image,
        imageName: str(input?.imageName).trim(),
      };
    }
  } else if (kind === 'color') {
    const colorKind = str(input?.colorKind).trim();
    if (!COLOR_KINDS.includes(colorKind)) errors.push('種別が不正です');
    const hex = hexColor(input?.hex, errors, '色');
    if (!hex) errors.push('色は必須です');
    if (!errors.length) {
      record = {
        id: record.id,
        name,
        kind: colorKind,
        hex,
        ...(order === null || order === undefined ? {} : { order }),
      };
    }
  } else if (kind === 'lightItem') {
    const seriesId = resolveIds(input?.seriesId, ctx.lights || [], '親ライト', errors)[0] || '';
    if (!seriesId) errors.push('親ライトは必須です');
    const variantType = str(input?.variantType).trim();
    if (variantType && !VARIANT_TYPES.includes(variantType)) errors.push('振り分けが不正です');
    const color = hexColor(input?.color, errors, '色');
    const colors = namesOf(input?.colors).map((item) => hexColor(item, errors, '色'));
    const driver = str(input?.needsDriver).trim();
    if (!errors.length) {
      record = {
        ...record,
        seriesId,
        label: str(input?.label).trim(),
        name,
        variantType,
        units: explicitUnits.length ? explicitUnits : unitsFrom(characters, ctx.unitsOf),
        characters,
        attribute: str(input?.attribute).trim(),
        shopUrl: urlOf(input?.shopUrl, '商品', errors),
        note: str(input?.note).trim(),
        order,
      };
      delete record.color;
      delete record.colors;
      const picked = colors.filter(Boolean);
      if (picked.length > 1) record.colors = picked;
      else if (color || picked[0]) record.color = color || picked[0];
      if (batteries.length) record.batteries = batteries;
      else delete record.batteries;
      if (driver === 'yes') record.needsDriver = true;
      else if (driver === 'no') record.needsDriver = false;
      else delete record.needsDriver;
    }
  } else if (kind === 'song') {
    const albumIds = resolveIds(input?.albumIds, ctx.albums || [], 'アルバム', errors);
    const composerIds = resolveIds(input?.composerIds, ctx.creators || [], '作曲者', errors);
    const lyricistIds = resolveIds(input?.lyricistIds, ctx.creators || [], '作詞者', errors);
    const arrangerIds = resolveIds(input?.arrangerIds, ctx.creators || [], '編曲者', errors);
    if (!errors.length) {
      record = {
        ...record,
        name,
        reading: str(input?.reading).trim(),
        trackNo,
        albumIds,
        albumNames: namesFor(albumIds, ctx.albums || []),
        characters,
        units,
        composerIds,
        lyricistIds,
        arrangerIds,
        composerText: str(input?.composerText).trim(),
        lyricistText: str(input?.lyricistText).trim(),
        arrangerText: str(input?.arrangerText).trim(),
        date,
        order,
        video: urlOf(input?.video, '視聴', errors),
        shop: urlOf(input?.shop, '通販', errors),
        unitCredit: str(input?.unitCredit).trim(),
        solo: characters.length === 1,
      };
    }
  } else if (kind === 'album') {
    const songIds = resolveIds(input?.songIds, ctx.songs || [], '楽曲', errors);
    if (!errors.length) {
      record = {
        ...record,
        name,
        reading: str(input?.reading).trim(),
        seriesNames: namesOf(input?.seriesNames),
        subSeries: str(input?.subSeries).trim(),
        url: urlOf(input?.url, '公式', errors),
        date,
        order,
        characters,
        units,
        songIds,
        video: urlOf(input?.video, '視聴', errors),
        shop: urlOf(input?.shop, '通販', errors),
        text: str(input?.text).trim(),
      };
    }
  } else if (kind === 'creator') {
    if (!errors.length) {
      record = {
        ...record,
        name,
        reading: str(input?.reading).trim(),
        aliases: namesOf(input?.aliases),
        counts: existing?.counts || { composer: 0, lyricist: 0, arranger: 0, songs: 0 },
      };
    }
  }

  if (errors.length) return { ok: false, errors, warnings, id: '', href: '', record: null, sidecar: [] };

  const id = existing ? existing.id : assignId(kind, { ...input, seriesId: record.seriesId }, rows, errors);
  if (errors.length) return { ok: false, errors, warnings, id: '', href: '', record: null, sidecar: [] };
  record.id = id;
  if (kind === 'preference') {
    if (
      rows.some(
        (row) => row.id !== id && row.character === record.character && row.category === record.category && row.name === name,
      )
    ) {
      warnings.push('同じキャラクター・カテゴリ・内容が既にあります');
    }
  } else if (kind === 'color' && rows.some((row) => row.id !== id && row.name === name && row.kind === record.kind)) warnings.push('同じ種別・名前の色が既にあります');
  else if (kind !== 'color' && name && rows.some((row) => row.id !== id && row.name === name)) warnings.push('同じ名前の行が既にあります');
  if (
    kind === 'call' &&
    rows.some(
      (row) =>
        row.id !== id &&
        row.callerId === record.callerId &&
        (row.targetId || '') === (record.targetId || '') &&
        (row.targetGroup || '') === (record.targetGroup || '') &&
        row.callName === record.callName,
    )
  ) {
    warnings.push('同じ呼ぶ人・呼ばれる側・呼称が既にあります');
  }
  if (kind === 'lightItem' && existing && record.seriesId && !String(existing.id).startsWith(`${record.seriesId}-`)) {
    warnings.push('親ライトを変えても id はそのままです');
  }
  const keepFalse = kind === 'lightItem' && record.needsDriver === false ? ['needsDriver'] : [];
  if (kind !== 'character') record = compactKeep(record, keepFalse);
  applyPublished(record, input);
  let variationPlan = null;
  if (kind === 'light' && Array.isArray(input?.variations)) {
    const multi = (record.kinds || []).includes('マルチカラーライト');
    variationPlan = planLightVariations(id, input.variations, ctx.lightItems || [], lightVariationCatalog(ctx), { multi });
    errors.push(...variationPlan.errors);
    if (variationPlan.bundled) warnings.push('バリエーションを1行にまとめます');
    else if (variationPlan.create.length) warnings.push(`バリエーションを ${variationPlan.create.length} 件足します`);
    if (variationPlan.remove.length) warnings.push(`バリエーションを ${variationPlan.remove.length} 件外します`);
  }
  if (errors.length) return { ok: false, errors, warnings, id: '', href: '', record: null, sidecar: [] };
  const href = kind === 'lightItem' ? spec.href(record) : kind === 'preference' ? `/characters/${record.characterId}/` : spec.href(id);
  const sidecar = [{ key: spec.sidecar, row: record }];
  const linked = [];
  if (kind === 'costume') linked.push(...relink(id, record.cardIds || [], ctx.cards || [], 'costumeIds').map((row) => ({ key: 'cards', file: 'cards.json', row })));
  if (kind === 'card') linked.push(...relink(id, record.costumeIds || [], ctx.costumes || [], 'cardIds').map((row) => ({ key: 'costumes', file: 'costumes.json', row })));
  if (kind === 'song') linked.push(...relink(id, record.albumIds || [], ctx.albums || [], 'songIds').map((row) => ({ key: 'albums', file: 'albums.json', row })));
  if (kind === 'album') linked.push(...relink(id, record.songIds || [], ctx.songs || [], 'albumIds').map((row) => ({ key: 'songs', file: 'songs.json', row })));
  for (const item of linked) sidecar.push({ key: item.key, row: compact(item.row) });
  return { ok: true, errors, warnings, id, href, record, updated: Boolean(existing), sidecar, linked, variationPlan };
}

function upsert(list, row) {
  const index = list.findIndex((item) => item.id === row.id);
  if (index >= 0) list[index] = row;
  else list.push(row);
}

function tombstone(manual, key, id) {
  const prev = (Array.isArray(manual[key]) ? manual[key] : []).filter((row) => row?.id !== id);
  prev.push({ id, deleted: true });
  manual[key] = prev;
}

/** 既存行を各 JSON から外す。manual-additions には削除印を残し、取り込みで戻さない */
export async function deleteManualRecord(kind, id, opts = {}) {
  const spec = RECORD_KINDS[kind];
  if (!spec) return { ok: false, errors: ['種別が不明です'], warnings: [] };
  const target = str(id).trim();
  if (!target) return { ok: false, errors: ['削除する行を選んでください'], warnings: [] };
  const ctx = await loadContext(kind, opts);
  const rows = primaryRows(kind, ctx) || [];
  const index = rows.findIndex((row) => row?.id === target);
  if (index < 0) return { ok: false, errors: ['行が見つかりません'], warnings: [] };
  const removed = rows[index];
  if (opts.dryRun) return { ok: true, errors: [], warnings: [], id: target, deleted: true, dryRun: true, name: removed.name || removed.label || removed.callName || target };

  rows.splice(index, 1);
  const dir = opts.dataDir || DATA_DIR;
  if (ctx.callTable && CALL_ID[kind]) {
    ctx.callTable.updatedAt = new Date().toISOString();
    await writeJson(path.join(dir, CALL_FILE), ctx.callTable, { pretty: true });
    return { ok: true, errors: [], warnings: [], id: target, deleted: true, dryRun: false, name: removed.name || removed.callName || target };
  }

  const manual = await readJson(path.join(dir, MANUAL_ADDITIONS_FILE), {});
  tombstone(manual, spec.sidecar, target);
  const linked = [];
  if (kind === 'costume') linked.push(...relink(target, [], ctx.cards || [], 'costumeIds').map((row) => ({ key: 'cards', file: 'cards.json', row })));
  if (kind === 'card') linked.push(...relink(target, [], ctx.costumes || [], 'cardIds').map((row) => ({ key: 'costumes', file: 'costumes.json', row })));
  if (kind === 'song') linked.push(...relink(target, [], ctx.albums || [], 'songIds').map((row) => ({ key: 'albums', file: 'albums.json', row })));
  if (kind === 'album') linked.push(...relink(target, [], ctx.songs || [], 'albumIds').map((row) => ({ key: 'songs', file: 'songs.json', row })));
  for (const item of linked) {
    const prev = Array.isArray(manual[item.key]) ? manual[item.key] : [];
    upsert(prev, item.row);
    manual[item.key] = prev;
  }
  if (kind === 'light') {
    const items = await loadJson(dir, 'light-items.json');
    const gone = items.filter((item) => item.seriesId === target);
    if (gone.length > 0) {
      await writeJson(path.join(dir, 'light-items.json'), items.filter((item) => item.seriesId !== target));
      for (const item of gone) tombstone(manual, 'lightItems', item.id);
    }
  }

  await writeJson(path.join(dir, spec.file), rows);
  const written = new Set([spec.file]);
  for (const item of linked) {
    if (written.has(item.file)) continue;
    const fileRows = item.file === 'cards.json' ? ctx.cards : item.file === 'costumes.json' ? ctx.costumes : item.file === 'albums.json' ? ctx.albums : ctx.songs;
    await writeJson(path.join(dir, item.file), fileRows);
    written.add(item.file);
  }
  if (['song', 'album', 'creator'].includes(kind) && ctx.songs && ctx.creators) {
    recomputeCreatorCounts(ctx.songs, ctx.creators);
    await writeJson(path.join(dir, 'music-creators.json'), ctx.creators);
  }
  await writeJson(path.join(dir, MANUAL_ADDITIONS_FILE), manual, { pretty: true });
  return { ok: true, errors: [], warnings: [], id: target, deleted: true, dryRun: false, name: removed.name || removed.label || target };
}

export async function readManualList(kind, params, opts = {}) {
  const ctx = await loadContext(kind, opts);
  if (kind === 'call') {
    const pair = {
      callerId: str(params.get('callerId')).trim(),
      targetId: str(params.get('targetId')).trim(),
      targetGroup: str(params.get('targetGroup')).trim(),
    };
    pair.isSelf = Boolean(pair.callerId && pair.callerId === pair.targetId && !pair.targetGroup);
    return { ok: true, items: callsOfPair(ctx.callTable?.items || [], callPairKey(pair)) };
  }
  const character = str(params.get('character')).trim();
  return { ok: true, items: preferencesOf(ctx.preferences || [], character) };
}

export async function listRecordOptions(kind, opts = {}) {
  const spec = RECORD_KINDS[kind];
  if (!spec) return { error: '種別が不明です' };
  const ctx = await loadContext(kind, opts);
  const rows = primaryRows(kind, ctx) || [];
  return {
    kind,
    label: spec.label,
    records: catalog(rows, (row) => recordHint(kind, row, ctx)),
    fields: fieldsFor(kind, ctx),
    ...(kind === 'call' || kind === 'callCharacter' ? { patternChoices: callPatternChoices(ctx.callTable) } : {}),
    ...(kind === 'callCharacter' ? { typeChoices: callCharacterTypeChoices(ctx.callTable) } : {}),
    ...(kind === 'light' ? { variationCatalog: lightVariationCatalog(ctx) } : {}),
    ...(kind === 'character' || kind === 'callCharacter' ? { icons: await listIcons() } : {}),
  };
}

export async function readManualRecord(kind, id, opts = {}) {
  const listed = await listRecordOptions(kind, opts);
  if (listed.error) return listed;
  const ctx = await loadContext(kind, opts);
  const row = (primaryRows(kind, ctx) || []).find((item) => item.id === id);
  if (!row) return { ok: false, errors: ['行が見つかりません'] };
  const values = valuesOf(kind, row);
  if (kind === 'call') {
    values.calls = callsOfPair(ctx.callTable?.items || [], callPairKey(row));
  }
  if (kind === 'character' || kind === 'preference') {
    const preferences = ctx.preferences || (await loadJson(opts.dataDir || DATA_DIR, 'preferences.json'));
    values.preferences = preferencesOf(preferences, kind === 'preference' ? row.character : row.name);
  }
  if (kind === 'callCharacter' || kind === 'character') {
    values.thumb = kind === 'character' ? callThumbFromWeb(row.thumbnail || '') || '' : row.thumb || callThumbFromWeb(row.thumbnail || '') || '';
    if (kind === 'callCharacter' && !values.thumb) {
      const map = await readJson(path.join(opts.dataDir || DATA_DIR, 'character-thumbnails.json'), {});
      values.thumb = callThumbFromWeb(map[row.name] || '');
    }
  }
  return {
    ok: true,
    kind,
    id,
    values,
    fields: listed.fields,
    ...(kind === 'light' ? { variationState: lightVariationState(id, ctx) } : {}),
  };
}

export async function commitManualRecord(input, opts = {}) {
  const kind = input?.kind;
  const spec = RECORD_KINDS[kind];
  if (!spec) return { ok: false, errors: ['種別が不明です'], warnings: [] };
  const ctx = await loadContext(kind, opts);
  const plan = planManualRecord(kind, input, ctx);
  if (!plan.ok || opts.dryRun) return { ...plan, dryRun: Boolean(opts.dryRun) };

  const dir = opts.dataDir || DATA_DIR;
  const rows = primaryRows(kind, ctx);
  if (kind === 'call' && Array.isArray(input?.calls)) {
    ctx.callTable.items = input._calls || rows;
    ctx.callTable.updatedAt = new Date().toISOString();
    await writeJson(path.join(dir, CALL_FILE), ctx.callTable, { pretty: true });
    return { ...plan, dryRun: false };
  }
  if (kind === 'preference' && Array.isArray(input?._preferences)) {
    await writeJson(path.join(dir, 'preferences.json'), input._preferences, { pretty: true });
    const character = input._character;
    const own = preferencesOf(input._preferences, character);
    const strings = preferenceStrings(own);
    const archive = (ctx.characters || []).find((row) => row.name === character);
    if (archive) {
      Object.assign(archive, strings);
      await writeJson(path.join(dir, 'characters.json'), ctx.characters, { pretty: true });
    }
    const callChar = (ctx.callTable?.characters || []).find((row) => row.name === character);
    if (callChar) {
      const likes = [strings.likesFood, strings.likes].filter(Boolean).join('、');
      if (likes) callChar.likes = likes;
      else delete callChar.likes;
      await writeJson(path.join(dir, CALL_FILE), ctx.callTable, { pretty: true });
    }
    return { ...plan, dryRun: false };
  }
  if (kind === 'character' && Array.isArray(input?.preferences)) {
    const previousName = input._previousName || plan.record.name;
    const base = (ctx.preferences || []).map((row) => (row.character === previousName ? { ...row, character: plan.record.name } : row));
    const preferences = replacePreferences(base, plan.record.name, input.preferences, {
      characterId: plan.record.id,
    });
    ctx.preferences = preferences;
    await writeJson(path.join(dir, 'preferences.json'), preferences, { pretty: true });
    const strings = preferenceStrings(preferencesOf(preferences, plan.record.name));
    const likes = [strings.likesFood, strings.likes].filter(Boolean).join('、');
    if (likes) plan.record.likes = likes;
    else delete plan.record.likes;
    const mapFile = path.join(dir, 'character-thumbnails.json');
    const map = await readJson(mapFile, {});
    if (previousName && previousName !== plan.record.name) delete map[previousName];
    const web = webFromCallThumb(callThumbRel(plan.record.thumb || plan.record.thumbnail || '') || plan.record.thumb || plan.record.thumbnail || '');
    if (web) map[plan.record.name] = web;
    else delete map[plan.record.name];
    await writeJson(mapFile, map, { pretty: true });
    const callTable = await readCallTable(dir);
    const callChar = (callTable.characters || []).find((row) => row.name === previousName || row.name === plan.record.name);
    if (callChar) {
      callChar.name = plan.record.name;
      const thumb = callThumbRel(plan.record.thumb || '') || callThumbFromWeb(plan.record.thumbnail || '');
      if (thumb) callChar.thumb = thumb;
      else delete callChar.thumb;
      if (likes) callChar.likes = likes;
      else delete callChar.likes;
      callTable.updatedAt = new Date().toISOString();
      await writeJson(path.join(dir, CALL_FILE), callTable, { pretty: true });
    }
  }
  if (kind === 'callCharacter') {
    const previousName = input._previousName || plan.record.name;
    if (previousName && previousName !== plan.record.name) {
      const preferences = (ctx.preferences || []).map((row) => (row.character === previousName ? { ...row, character: plan.record.name } : row));
      ctx.preferences = preferences;
      await writeJson(path.join(dir, 'preferences.json'), preferences, { pretty: true });
      if (ctx.characters) {
        const archive = ctx.characters.find((row) => row.name === previousName);
        if (archive && archive.name !== plan.record.name) {
          archive.name = plan.record.name;
          await writeJson(path.join(dir, 'characters.json'), ctx.characters, { pretty: true });
        }
      }
    }
    const mapFile = path.join(dir, 'character-thumbnails.json');
    const map = await readJson(mapFile, {});
    if (previousName && previousName !== plan.record.name) delete map[previousName];
    const web = webFromCallThumb(callThumbRel(plan.record.thumb || '') || plan.record.thumb || '');
    if (web) map[plan.record.name] = web;
    else delete map[plan.record.name];
    await writeJson(mapFile, map, { pretty: true });
  }
  upsert(rows, plan.record);
  if (ctx.callTable && CALL_ID[kind]) {
    ctx.callTable.updatedAt = new Date().toISOString();
    await writeJson(path.join(dir, CALL_FILE), ctx.callTable, { pretty: true });
    return { ...plan, dryRun: false };
  }
  const manual = await readJson(path.join(dir, MANUAL_ADDITIONS_FILE), { stories: [], series: [] });
  const groups = new Map();
  for (const item of plan.sidecar) {
    if (!groups.has(item.key)) groups.set(item.key, []);
    upsert(groups.get(item.key), item.row);
  }
  for (const [key, list] of groups) {
    const prev = Array.isArray(manual[key]) ? manual[key] : [];
    for (const row of list) upsert(prev, row);
    manual[key] = prev;
  }
  await writeJson(path.join(dir, spec.file), rows, { pretty: kind === 'character' || kind === 'preference' });
  const written = new Set([spec.file]);
  for (const item of plan.linked) {
    if (written.has(item.file)) continue;
    const fileRows = item.file === 'cards.json' ? ctx.cards : item.file === 'costumes.json' ? ctx.costumes : item.file === 'albums.json' ? ctx.albums : ctx.songs;
    await writeJson(path.join(dir, item.file), fileRows);
    written.add(item.file);
  }
  if (['song', 'album', 'creator'].includes(kind) && ctx.songs && ctx.creators) {
    recomputeCreatorCounts(ctx.songs, ctx.creators);
    await writeJson(path.join(dir, 'music-creators.json'), ctx.creators);
  }
  if (kind === 'light' && plan.variationPlan && (plan.variationPlan.create.length || plan.variationPlan.remove.length)) {
    const items = ctx.lightItems || [];
    const seriesId = plan.record.id;
    let nextOrder = items.filter((row) => row.seriesId === seriesId).reduce((max, row) => Math.max(max, Number(row.order) || 0), 0);
    const idErrors = [];
    for (const opt of plan.variationPlan.create) {
      const itemId = opt.reuseId || assignId('lightItem', { seriesId }, items, idErrors);
      if (!opt.reuseId) nextOrder += 1;
      const order = opt.reuseId ? items.find((row) => row.id === itemId)?.order || nextOrder : nextOrder;
      const row = opt.bundle
        ? {
            id: itemId,
            seriesId,
            label: opt.label,
            variantType: opt.variantType,
            units: opt.units,
            characters: opt.characters,
            attribute: opt.attribute,
            order,
            ...(opt.hexes.length > 1 ? { colors: opt.hexes } : opt.hexes.length === 1 ? { color: opt.hexes[0] } : {}),
          }
        : {
            id: itemId,
            seriesId,
            label: opt.name,
            variantType: ['ユニット', 'アイドル', '属性'].includes(opt.type) ? opt.type : 'その他',
            units: opt.type === 'ユニット' ? [opt.name] : [],
            characters: opt.type === 'アイドル' ? [opt.name] : [],
            attribute: opt.type === '属性' ? opt.name : '',
            order,
            ...(opt.hex ? { color: opt.hex } : {}),
          };
      if (opt.reuseId) {
        const index = items.findIndex((row) => row.id === itemId);
        if (index >= 0) items[index] = row;
        else items.push(row);
      } else items.push(row);
      const prev = Array.isArray(manual.lightItems) ? manual.lightItems : [];
      upsert(prev, row);
      manual.lightItems = prev;
    }
    const removeIds = new Set(plan.variationPlan.remove.map((row) => row.id));
    ctx.lightItems = items.filter((row) => !removeIds.has(row.id));
    for (const itemId of removeIds) tombstone(manual, 'lightItems', itemId);
    await writeJson(path.join(dir, 'light-items.json'), ctx.lightItems);
  }
  await writeJson(path.join(dir, MANUAL_ADDITIONS_FILE), manual, { pretty: true });
  return { ...plan, dryRun: false };
}

function recomputeCreatorCounts(songs, creators) {
  const byId = new Map(creators.map((creator) => [creator.id, creator]));
  for (const creator of creators) creator.counts = { composer: 0, lyricist: 0, arranger: 0, songs: 0 };
  for (const song of songs) {
    const seen = new Set();
    for (const [key, role] of [['composerIds', 'composer'], ['lyricistIds', 'lyricist'], ['arrangerIds', 'arranger']]) {
      for (const id of song[key] || []) {
        const creator = byId.get(id);
        if (!creator) continue;
        creator.counts[role] += 1;
        seen.add(id);
      }
    }
    for (const id of seen) byId.get(id).counts.songs += 1;
  }
}
