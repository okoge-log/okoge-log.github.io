#!/usr/bin/env node
/**
 * 個人用 Notion（okoge.notion.site）のアルバム・楽曲・クリエイターを、トークンなしの公開ページから取得して静的 JSON にする。
 * CSV 取り込み（npm run import:music）は残す。こちらは npm run sync:music。
 *
 * 出力:
 *   src/data/songs.json / songs.meta.json
 *   src/data/albums.json / albums.meta.json
 *   src/data/music-creators.json / music-creators.meta.json
 * 歌詞・ジャケット・Notion の添付 URL・ローカル画像パスは書かない。
 *
 * キャラクターは src/data/characters.json と units.json が正。名前のゆれ変換はしない。
 * 九十九 一希と姫野 かのんの日付付き CV 履歴だけ、既存レコードへ足す（表示中の cv / cv2 は変えない）。
 */
import path from 'node:path';
import {
  createNotionClient,
  plainText,
  propChecked,
  propDate,
  propMulti,
  propNumber,
  propRelationIds,
  propText,
} from './lib/notion-public.mjs';
import { describeProperties } from './lib/notion-describe.mjs';
import { DATA_DIR, compact, readJson, schemaKey, shortId, writeJson } from './lib/notion-import.mjs';

const ORIGIN = 'https://okoge.notion.site';
const ALBUM_URL = 'https://okoge.notion.site/d6a20787504f473b983f51e5431089d3?v=3513ac969d674f0ea2b78971dd3a626e';
const SONG_URL = 'https://okoge.notion.site/14b55d39f1ec49c6a207e271db76ab81?v=42f9ada93e8f80d180f7000c450d21c4';
const CREATOR_URL = 'https://okoge.notion.site/2a59ada93e8f801eb7abcf81769c14a2';

/** 単一の原曲を持たない曲名。括弧を除いた基本曲名がこれと一致する曲は同一グループにし、原曲フラグを立てない。 */
const NO_SINGLE_ORIGINAL_TITLES = ['MEET THE WORLD!', 'DRIVE A LIVE'];

const ALLSTARS_CUTOFF = '2021-09-28';
const C_FIRST_UNIT = 'C.FIRST';

const CV_HISTORY = {
  '九十九 一希': [
    { cv: '徳武 竜也', until: '2020-02-19' },
    { cv: '比留間 俊哉', from: '2020-03-06' },
  ],
  '姫野 かのん': [
    { cv: '村瀬 歩', until: '2026-08-26' },
    { cv: '伊能 幸輝', from: '2026-08-27', undated: true },
  ],
};

const SONG_MAP = {
  名前: { status: 'migrated', field: 'name', note: 'タイトル。末尾の Off Vocal / Instrumental だけ表示用に揃える' },
  よみがな: { status: 'migrated', field: 'reading' },
  キャラクター詳細: { status: 'migrated', field: 'characters', note: '既存キャラの name に解決。未一致は警告して結ばない' },
  オリジナルタイプ: { status: 'migrated', field: 'originalTypes' },
  ベースVer: { status: 'migrated', field: 'baseIds', note: '楽曲グループの連結に使う' },
  SideMアルバムDB: { status: 'migrated', field: 'albumIds' },
  Instrumental: { status: 'migrated', field: 'instrumental' },
  作詞家詳細: { status: 'migrated', field: 'lyricistIds' },
  作曲家詳細: { status: 'migrated', field: 'composerIds' },
  編曲家詳細: { status: 'migrated', field: 'arrangerIds' },
  作詞: { status: 'migrated', field: 'lyricistText', note: 'リレーションが空のときの表記。既存画面のクレジット用' },
  作曲: { status: 'migrated', field: 'composerText', note: '同上' },
  編曲: { status: 'migrated', field: 'arrangerText', note: '同上' },
  '歌手名：ユニット表記': { status: 'migrated', field: 'unitCredit' },
  アーティスト別名表記: { status: 'migrated', field: 'artistAlias' },
  楽曲初出: { status: 'ignored', field: '-', note: '初出日は収録アルバムの最古リリース日を使う' },
  配信リンク: { status: 'ignored', field: '-', note: '楽曲側の配信 URL は出さない。視聴・通販はアルバムの URL と music-links.json' },
  Spotify: { status: 'ignored', field: '-' },
  キャラクター: { status: 'derived', field: 'characters', note: 'ロールアップ。キャラクター詳細から解決する' },
  ユニット: { status: 'derived', field: 'units' },
  ユニット詳細: { status: 'derived', field: 'units' },
  アルバム名: { status: 'derived', field: 'albumNames' },
  アルバムシリーズタグ: { status: 'derived', field: 'seriesNames' },
  アルバムシリーズ名: { status: 'derived', field: 'seriesNames' },
  リリース日: { status: 'derived', field: 'date', note: '収録アルバムの最古日' },
  アルバムアートワーク: { status: 'private', field: '-', note: 'ジャケットのロールアップ。公開 JSON に出さない' },
  歌手名表記: { status: 'ignored', field: '-', note: '数式。歌手表記は画面側で組む' },
  '作詞・作曲・編曲': { status: 'ignored', field: '-', note: '数式' },
  キャラタグテスト: { status: 'ignored', field: '-', note: '数式' },
  ロールアップ: { status: 'ignored', field: '-', note: '数式またはロールアップ' },
};

const ALBUM_MAP = {
  名前: { status: 'migrated', field: 'name' },
  アルバム名: { status: 'derived', field: 'name', note: '数式。名前と両方空の行だけ除外判定に使う' },
  よみがな: { status: 'migrated', field: 'reading' },
  order: { status: 'migrated', field: 'order' },
  シリーズタグ: { status: 'migrated', field: 'seriesNames' },
  シリーズ名: { status: 'derived', field: 'seriesNames', note: '数式。シリーズタグを使う' },
  ドラマパート: { status: 'migrated', field: 'drama' },
  リリース日: { status: 'migrated', field: 'date' },
  収録楽曲: { status: 'migrated', field: 'songIds', note: '配列順をトラック順にする。トラック番号指定列は無い' },
  総合配信リンク: { status: 'migrated', field: 'shop' },
  視聴URL: { status: 'migrated', field: 'video', note: 'https:// が無ければ補完する' },
  詳細URL: { status: 'migrated', field: 'url' },
  Spotify: { status: 'ignored', field: '-' },
  ジャケット: { status: 'private', field: '-', note: '添付。公開 JSON に出さない' },
  テキスト: { status: 'ignored', field: '-', note: '仕様どおり除外' },
  参加キャラクター詳細: { status: 'ignored', field: 'characters', note: 'ロールアップ。収録楽曲から導出する' },
  ロールアップ: { status: 'derived', field: '-', note: '収録曲数。songIds の件数' },
  'ロールアップ 1': { status: 'ignored', field: '-', note: '数式' },
};

const CREATOR_MAP = {
  名前: { status: 'migrated', field: 'name' },
  クリエーター名: { status: 'derived', field: 'name', note: '数式' },
  よみがな: { status: 'migrated', field: 'reading' },
  別名義: { status: 'migrated', field: 'aliases', note: 'この DB ではテキスト。リレーションではないので ID の双方向連結はしない' },
  表記変更開始日付: { status: 'migrated', field: 'nameChangeDate' },
  '担当楽曲（作詞）': { status: 'ignored', field: '-', note: '逆引き。楽曲側のクレジットを正とする' },
  '担当楽曲（作曲）': { status: 'ignored', field: '-', note: '逆引き' },
  '🎼 SideM楽曲DB': { status: 'ignored', field: '-', note: '逆引き' },
};

const FORBIDDEN_KEY = /^(lyrics?|lyricsText|jacket|jacketImage|jacketPath|artwork|albumArtwork|artworkPath|cover|coverImage|coverPath)$/i;
const NOTION_FILE = /prod-files-secure|file\.notion\.so|s3\.us-west-2\.amazonaws\.com\/secure\.notion|notion\.(so|site)\//i;

const warnings = [];
const warn = (m) => {
  warnings.push(m);
  console.warn(`警告: ${m}`);
};

const trim = (s) => String(s ?? '').trim();
/** 照合用。前後の空白を除き、全角・半角スペースだけを消す。 */
const matchKey = (s) => trim(s).replace(/[ \u3000]/g, '');
const isoDate = (props, key) => {
  const start = propDate(props, key)?.start || '';
  return /^\d{4}-\d{2}-\d{2}/.test(start) ? start.slice(0, 10) : '';
};
const unique = (ids) => relationRefs(ids).map((ref) => ref.short);

function pointerId(id) {
  const hex = String(id).replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) return String(id);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function relationRefs(ids) {
  const out = [];
  const seen = new Set();
  for (const id of ids) {
    const s = shortId(id);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push({ short: s, full: pointerId(id) });
  }
  return out;
}

function publicUrl(raw, { complete = false } = {}) {
  let s = trim(raw);
  if (!s) return '';
  if (complete && !/^https?:\/\//i.test(s)) s = `https://${s.replace(/^\/+/, '')}`;
  if (!/^https?:\/\//i.test(s)) return '';
  if (NOTION_FILE.test(s)) return '';
  return s;
}

/** 曲名の末尾だけ。キャラ名には使わない。 */
function normalizeSongTitle(name) {
  const trimmed = trim(name);
  const m = trimmed.match(/^(.*?)(\s*[（(\[][^（(\[]*?[）)\]])\s*$/);
  if (!m) return trimmed;
  const inner = m[2].normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  if (/^[([]\s*off vocal\s*[)\]]$/.test(inner)) return `${m[1].trimEnd()} (Off Vocal)`;
  if (/^[([]\s*instrumental\s*[)\]]$/.test(inner)) return `${m[1].trimEnd()} (Instrumental)`;
  return trimmed;
}

/** 括弧を除いた基本曲名。NO_SINGLE_ORIGINAL_TITLES の結合にだけ使う。 */
function baseTitle(name) {
  let s = trim(name);
  let prev;
  do {
    prev = s;
    s = s.replace(/\s*[（(][^（()）]*[）)]\s*/g, ' ');
  } while (s !== prev);
  return s.replace(/[ \t\u3000]+/g, ' ').trim();
}

function createUf(ids) {
  const parent = new Map(ids.map((id) => [id, id]));
  const find = (x) => {
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root);
    let cur = x;
    while (parent.get(cur) !== root) {
      const next = parent.get(cur);
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  return { find, union };
}

function cvFor(history, date) {
  if (!date) {
    const undated = history.find((span) => span.undated);
    return undated ? { cv: undated.cv, reason: '発売日未定' } : { cv: '', reason: '発売日なし・履歴に未定の指定がない' };
  }
  for (const span of history) {
    if (span.until && date <= span.until) return { cv: span.cv, reason: `${span.until} 以前` };
  }
  const froms = history.filter((span) => span.from && date >= span.from).sort((a, b) => b.from.localeCompare(a.from));
  if (froms[0]) return { cv: froms[0].cv, reason: `${froms[0].from} 以降` };
  return { cv: '', reason: '日付が履歴の隙間' };
}

function assertPublic(rows, label) {
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (FORBIDDEN_KEY.test(key)) throw new Error(`${label} に禁止キー ${key}`);
    }
    const blob = JSON.stringify(row);
    if (NOTION_FILE.test(blob)) throw new Error(`${label} ${row.id} に Notion の添付 URL`);
    if (/image-out\/private|\/\d+\.webp/.test(blob) && /private/.test(blob)) throw new Error(`${label} ${row.id} に個人用画像パス`);
  }
}

async function main() {
  const characters = await readJson(path.join(DATA_DIR, 'characters.json'), []);
  const units = await readJson(path.join(DATA_DIR, 'units.json'), []);
  if (characters.length === 0 || units.length === 0) throw new Error('characters.json と units.json が必要です');
  const links = await readJson(path.join(DATA_DIR, 'music-links.json'), {});

  const unitsOfChar = new Map(characters.map((c) => [c.name, c.units || []]));
  const charsByKey = new Map();
  for (const c of characters) {
    const key = matchKey(c.name);
    charsByKey.set(key, [...(charsByKey.get(key) || []), c]);
  }
  const idolUnits = units.filter((u) => u.name !== '315プロダクション');
  const roster49 = idolUnits.flatMap((u) => u.members || []);
  const cfirst = new Set(units.find((u) => u.name === C_FIRST_UNIT)?.members || []);
  const roster46 = roster49.filter((name) => !cfirst.has(name));
  if (new Set(roster49).size !== roster49.length) warn('アイドル名簿に同名がいます');
  if (roster49.length !== 49 || roster46.length !== 46) {
    warn(`315 ALLSTARS の名簿が 49/46 名ではありません（${roster49.length}/${roster46.length}）。全体曲フラグは立てません`);
  }
  const allStarsEnabled = roster49.length === 49 && roster46.length === 46;

  const client = createNotionClient(ORIGIN);
  console.log(`アルバムDB: ${ALBUM_URL}`);
  const albumsDb = await client.openDatabase(ALBUM_URL);
  console.log(`  ${plainText(albumsDb.collection.name)} / ${albumsDb.rows.length} 行`);
  console.log(`楽曲DB: ${SONG_URL}`);
  const songsDb = await client.openDatabase(SONG_URL);
  console.log(`  ${plainText(songsDb.collection.name)} / ${songsDb.rows.length} 行`);
  console.log(`クリエイターDB: ${CREATOR_URL}`);
  const creatorsDb = await client.openDatabase(CREATOR_URL);
  console.log(`  ${plainText(creatorsDb.collection.name)} / ${creatorsDb.rows.length} 行 / view ${creatorsDb.viewId}`);

  const ak = (n) => schemaKey(albumsDb.schema, n);
  const sk = (n) => schemaKey(songsDb.schema, n);
  const ck = (n) => schemaKey(creatorsDb.schema, n);

  /* --- クリエイター --- */
  const creators = [];
  const creatorSeen = new Set();
  for (const r of creatorsDb.rows) {
    const name = trim(propText(r.properties, 'title') || propText(r.properties, ck('名前')));
    if (!name) continue;
    const id = shortId(r.id);
    if (creatorSeen.has(id)) continue;
    creatorSeen.add(id);
    const alias = trim(propText(r.properties, ck('別名義')));
    creators.push({
      id,
      name,
      reading: trim(propText(r.properties, ck('よみがな'))),
      aliases: alias ? [alias] : [],
      nameChangeDate: isoDate(r.properties, ck('表記変更開始日付')),
      counts: { composer: 0, lyricist: 0, arranger: 0, songs: 0 },
    });
  }
  const creatorById = new Map(creators.map((c) => [c.id, c]));

  /* --- アルバム（曲の解決前。収録曲は後で絞る） --- */
  const excludedAlbums = [];
  const albums = [];
  for (const r of albumsDb.rows) {
    const p = r.properties;
    const name = trim(propText(p, 'title') || propText(p, ak('名前')));
    const formulaName = trim(propText(p, ak('アルバム名')));
    if (!name && !formulaName) {
      excludedAlbums.push(shortId(r.id));
      continue;
    }
    const listenRaw = trim(propText(p, ak('視聴URL')));
    const detailRaw = trim(propText(p, ak('詳細URL')));
    const shopRaw = trim(propText(p, ak('総合配信リンク')));
    const video = publicUrl(listenRaw, { complete: true });
    const url = publicUrl(detailRaw);
    const shop = publicUrl(shopRaw);
    if (listenRaw && !/^https?:\/\//i.test(listenRaw)) warn(`視聴URL に https:// を補完: ${name || formulaName}`);
    if ((listenRaw && !video) || (detailRaw && !url) || (shopRaw && !shop)) warn(`公開しない URL を外しました: ${name || formulaName}`);
    albums.push({
      id: shortId(r.id),
      name: name || formulaName,
      reading: trim(propText(p, ak('よみがな'))),
      seriesNames: propMulti(p, ak('シリーズタグ')),
      url,
      shop,
      video,
      date: isoDate(p, ak('リリース日')),
      order: propNumber(p, ak('order')) ?? undefined,
      drama: propChecked(p, ak('ドラマパート')),
      _songIds: unique(propRelationIds(p, ak('収録楽曲'))),
    });
  }
  const albumById = new Map(albums.map((a) => [a.id, a]));

  /* --- 楽曲 --- */
  const excludedDrafts = [];
  const songs = [];
  const titleChanges = [];
  let debutMismatch = 0;
  for (const r of songsDb.rows) {
    const p = r.properties;
    const rawName = trim(propText(p, 'title') || propText(p, sk('名前')));
    if (!rawName) {
      excludedDrafts.push({ id: shortId(r.id), name: '', reason: '名前なし' });
      continue;
    }
    const albumIds = unique(propRelationIds(p, sk('SideMアルバムDB'))).filter((id) => albumById.has(id));
    const charRefs = relationRefs(propRelationIds(p, sk('キャラクター詳細')));
    const composerIds = unique(propRelationIds(p, sk('作曲家詳細')));
    const lyricistIds = unique(propRelationIds(p, sk('作詞家詳細')));
    const arrangerIds = unique(propRelationIds(p, sk('編曲家詳細')));
    if (!charRefs.length && !albumIds.length && !composerIds.length && !lyricistIds.length && !arrangerIds.length) {
      excludedDrafts.push({ id: shortId(r.id), name: rawName, reason: '名前以外の関係が空' });
      continue;
    }
    const name = normalizeSongTitle(rawName);
    if (name !== rawName) titleChanges.push(`${rawName} → ${name}`);
    const debut = isoDate(p, sk('楽曲初出'));
    songs.push({
      id: shortId(r.id),
      name,
      reading: trim(propText(p, sk('よみがな'))),
      albumIds,
      _charRefs: charRefs,
      characters: [],
      units: [],
      instrumental: propChecked(p, sk('Instrumental')),
      originalTypes: propMulti(p, sk('オリジナルタイプ')),
      baseIds: unique(propRelationIds(p, sk('ベースVer'))),
      composerIds,
      lyricistIds,
      arrangerIds,
      composerText: trim(propText(p, sk('作曲'))),
      lyricistText: trim(propText(p, sk('作詞'))),
      arrangerText: trim(propText(p, sk('編曲'))),
      unitCredit: propChecked(p, sk('歌手名：ユニット表記')),
      artistAlias: trim(propText(p, sk('アーティスト別名表記'))),
      _debut: debut,
    });
  }
  const songById = new Map(songs.map((s) => [s.id, s]));

  const refByShort = new Map();
  for (const s of songs) for (const ref of s._charRefs) refByShort.set(ref.short, ref.full);
  const titleByShort = new Map();
  if (refByShort.size) {
    try {
      const blocks = await client.fetchRecords('block', [...refByShort.values()]);
      for (const [id, rec] of Object.entries(blocks)) {
        const val = rec?.value?.value || rec?.value;
        const title = trim(plainText(val?.properties?.title));
        if (title) titleByShort.set(shortId(id), title);
      }
    } catch (e) {
      warn(`キャラクター詳細のページ名を取得できませんでした: ${e.message}`);
    }
  }
  const unmatchedNames = [];
  const unmatchedSeen = new Set();
  const rememberUnmatched = (label) => {
    if (unmatchedSeen.has(label)) return;
    unmatchedSeen.add(label);
    unmatchedNames.push(label);
  };
  for (const s of songs) {
    const charNames = [];
    for (const ref of s._charRefs) {
      const title = titleByShort.get(ref.short) || '';
      const hits = title ? charsByKey.get(matchKey(title)) || [] : [];
      if (hits.length === 1) {
        if (!charNames.includes(hits[0].name)) charNames.push(hits[0].name);
      } else if (hits.length > 1) rememberUnmatched(`${title} (${ref.short}) が複数のキャラに一致`);
      else rememberUnmatched(title ? `${title} (${ref.short})` : ref.short);
    }
    s.characters = charNames;
    s.units = [...new Set(charNames.flatMap((n) => unitsOfChar.get(n) || []))];
    s.solo = charNames.length === 1;
    delete s._charRefs;
  }
  if (unmatchedNames.length) warn(`キャラクターマスタに無い参照 ${unmatchedNames.length} 件: ${unmatchedNames.join(', ')}`);

  /* --- 収録順と初出日 --- */
  let droppedSongRefs = 0;
  for (const a of albums) {
    const songIds = [];
    for (const id of a._songIds) {
      if (!songById.has(id)) {
        droppedSongRefs++;
        continue;
      }
      songIds.push(id);
    }
    a.songIds = songIds;
    delete a._songIds;
  }
  if (droppedSongRefs) warn(`アルバムの収録楽曲のうち、取り込み対象外の参照 ${droppedSongRefs} 件を外しました`);

  for (const s of songs) {
    s.albumIds = s.albumIds.filter((id) => albumById.has(id));
    const albs = s.albumIds.map((id) => albumById.get(id));
    s.albumNames = albs.map((a) => a.name);
    s.seriesNames = [...new Set(albs.flatMap((a) => a.seriesNames))];
    const dates = albs.map((a) => a.date).filter(Boolean).sort();
    s.date = dates[0] || '';
    if (s._debut && s.date && s._debut !== s.date) debutMismatch++;
    const dated = albs.filter((a) => a.date).sort((a, b) => a.date.localeCompare(b.date));
    const host = dated[0] || albs[0];
    const index = host ? host.songIds.indexOf(s.id) : -1;
    if (index >= 0) s.trackNo = index + 1;
    delete s._debut;
    const l = links[s.id];
    if (typeof l?.video === 'string' && /^https?:\/\//i.test(l.video)) s.video = l.video;
    if (typeof l?.shop === 'string' && /^https?:\/\//i.test(l.shop)) s.shop = l.shop;
  }
  for (const a of albums) {
    const names = [];
    for (const id of a.songIds) for (const n of songById.get(id).characters) if (!names.includes(n)) names.push(n);
    a.characters = names;
    a.units = [...new Set(names.flatMap((n) => unitsOfChar.get(n) || []))];
    const l = links[a.id];
    if (typeof l?.video === 'string' && /^https?:\/\//i.test(l.video)) a.video = l.video;
    if (typeof l?.shop === 'string' && /^https?:\/\//i.test(l.shop)) a.shop = l.shop;
  }

  let unknownCreators = 0;
  for (const s of songs) {
    const all = new Set();
    for (const [key, role] of [
      ['composerIds', 'composer'],
      ['lyricistIds', 'lyricist'],
      ['arrangerIds', 'arranger'],
    ]) {
      s[key] = s[key].filter((id) => {
        const c = creatorById.get(id);
        if (!c) {
          unknownCreators++;
          return false;
        }
        c.counts[role]++;
        all.add(id);
        return true;
      });
    }
    for (const id of all) creatorById.get(id).counts.songs++;
  }
  if (unknownCreators) warn(`クリエイターDBに無い参照 ${unknownCreators} 件を外しました`);

  /* --- 楽曲グループ --- */
  const uf = createUf(songs.map((s) => s.id));
  let danglingBase = 0;
  for (const s of songs) {
    const kept = [];
    for (const id of s.baseIds) {
      if (id === s.id) continue;
      if (!songById.has(id)) {
        danglingBase++;
        continue;
      }
      kept.push(id);
      uf.union(s.id, id);
    }
    s.baseIds = kept;
  }
  if (danglingBase) warn(`ベースVer が取り込み対象外または不明 ${danglingBase} 件`);

  const byBaseTitle = new Map();
  for (const s of songs) {
    const key = baseTitle(s.name);
    if (!NO_SINGLE_ORIGINAL_TITLES.includes(key)) continue;
    byBaseTitle.set(key, [...(byBaseTitle.get(key) || []), s]);
  }
  for (const group of byBaseTitle.values()) {
    for (const s of group.slice(1)) uf.union(group[0].id, s.id);
  }

  const membersByRoot = new Map();
  for (const s of songs) {
    const root = uf.find(s.id);
    membersByRoot.set(root, [...(membersByRoot.get(root) || []), s]);
  }
  const songGroups = [];
  let multiOriginalGroups = 0;
  for (const members of membersByRoot.values()) {
    const hasSingleOriginal = !members.some((s) => NO_SINGLE_ORIGINAL_TITLES.includes(baseTitle(s.name)));
    const groupId = [...members].map((s) => s.id).sort()[0];
    // ベースVer は双方向なので、相手の ID が入っているだけでは親曲にしない。
    // オリジナルタイプ「オリジナル」を優先し、それが無いグループだけ被参照数の最多を親曲にする。
    const tagged = members.filter((s) => (s.originalTypes || []).includes('オリジナル') && !s.instrumental);
    const incoming = new Map(members.map((s) => [s.id, 0]));
    for (const s of members) for (const id of s.baseIds) if (incoming.has(id)) incoming.set(id, incoming.get(id) + 1);
    let parentIds = new Set();
    if (hasSingleOriginal && tagged.length) parentIds = new Set(tagged.map((s) => s.id));
    else if (hasSingleOriginal) {
      const max = Math.max(0, ...incoming.values());
      if (max > 0) parentIds = new Set([...incoming.entries()].filter(([, n]) => n === max).map(([id]) => id));
    }
    for (const s of members) {
      const types = s.originalTypes || [];
      let trackType = 'alt_ver';
      let isOriginal = false;
      if (s.instrumental) trackType = 'instrumental';
      else if (types.includes('カバー')) trackType = 'cover';
      else if (parentIds.has(s.id)) {
        trackType = 'original';
        isOriginal = true;
      } else if (hasSingleOriginal && s.characters.length === 1) trackType = 'solo_ver';
      s.groupId = groupId;
      s.trackType = trackType;
      s.isOriginal = isOriginal;
      if (allStarsEnabled) {
        const cast = new Set(s.characters);
        const need = !s.date || s.date > ALLSTARS_CUTOFF ? roster49 : roster46;
        s.allStars = need.every((name) => cast.has(name));
      }
    }
    members.sort((a, b) => (a.date || '9999-99-99').localeCompare(b.date || '9999-99-99') || a.name.localeCompare(b.name, 'ja') || a.id.localeCompare(b.id));
    if (members.filter((s) => s.isOriginal).length > 1) multiOriginalGroups++;
    songGroups.push({
      id: groupId,
      hasSingleOriginal,
      songIds: members.map((s) => s.id),
    });
  }
  songGroups.sort((a, b) => b.songIds.length - a.songIds.length || a.id.localeCompare(b.id));
  if (multiOriginalGroups) warn(`原曲フラグが複数立っているグループ ${multiOriginalGroups} 件`);

  const sortSongs = [...songs].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.name.localeCompare(b.name, 'ja'));
  const order = new Map(sortSongs.map((s, i) => [s.id, i]));
  for (const s of songs) s.order = order.get(s.id);
  songs.sort((a, b) => a.order - b.order);
  albums.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name, 'ja'));
  creators.sort((a, b) => b.counts.songs - a.counts.songs || a.name.localeCompare(b.name, 'ja'));

  /* --- CV 履歴と判定一覧 --- */
  let cvPatched = 0;
  for (const c of characters) {
    const history = CV_HISTORY[c.name];
    if (!history) continue;
    c.cvHistory = history;
    cvPatched++;
  }
  if (cvPatched !== 2) throw new Error(`CV 履歴を足せたキャラが ${cvPatched} 人です`);

  const cvLists = {};
  for (const [name, history] of Object.entries(CV_HISTORY)) {
    const rows = songs
      .filter((s) => s.characters.includes(name))
      .map((s) => {
        const decided = cvFor(history, s.date);
        return { id: s.id, name: s.name, date: s.date || '', cv: decided.cv, reason: decided.reason, albums: s.albumNames };
      })
      .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.name.localeCompare(b.name, 'ja'));
    cvLists[name] = rows;
  }

  const multiGroups = songGroups.filter((g) => g.songIds.length >= 2);
  const noSingleGroups = songGroups.filter((g) => !g.hasSingleOriginal);
  const examples = ['リトルハピネス', 'Red Hot', 'MEET THE WORLD!', 'DRIVE A LIVE'];
  const exampleHits = examples.map((needle) => ({
    needle,
    songs: songs.filter((s) => s.name.includes(needle)).map((s) => ({ id: s.id, name: s.name, trackType: s.trackType, isOriginal: !!s.isOriginal, groupId: s.groupId })),
    excluded: excludedDrafts.filter((s) => s.name.includes(needle)),
  }));

  const fetchedAt = new Date().toISOString();
  const songsOut = songs.map(compact);
  const albumsOut = albums.map(compact);
  const creatorsOut = creators.map(compact);
  assertPublic(songsOut, 'songs');
  assertPublic(albumsOut, 'albums');
  assertPublic(creatorsOut, 'creators');

  const songColumns = describeProperties(songsDb, SONG_MAP, warn);
  const albumColumns = describeProperties(albumsDb, ALBUM_MAP, warn);
  const creatorColumns = describeProperties(creatorsDb, CREATOR_MAP, warn);
  const reviewWarnings = [...warnings];

  const songsMeta = {
    source: { url: SONG_URL, pageId: songsDb.pageId, viewId: songsDb.viewId, collectionId: songsDb.collectionId, origin: ORIGIN },
    fetchedAt,
    counts: {
      queried: songsDb.rows.length,
      songs: songs.length,
      excludedDrafts: excludedDrafts.length,
      titleNormalized: titleChanges.length,
      groups: multiGroups.length,
      components: songGroups.length,
      noSingleOriginalGroups: noSingleGroups.length,
      multiOriginalGroups,
      allStars: songs.filter((s) => s.allStars).length,
      instrumental: songs.filter((s) => s.instrumental).length,
      debutMismatch,
      unmatchedCharacters: unmatchedNames.length,
    },
    excludedDrafts,
    unmatchedCharacters: unmatchedNames,
    noSingleOriginalGroups: noSingleGroups.map((g) => ({
      id: g.id,
      songIds: g.songIds,
      names: g.songIds.map((id) => songById.get(id).name),
      originals: g.songIds.filter((id) => songById.get(id).isOriginal),
    })),
    largestGroups: multiGroups.slice(0, 15).map((g) => ({
      id: g.id,
      size: g.songIds.length,
      hasSingleOriginal: g.hasSingleOriginal,
      names: g.songIds.slice(0, 8).map((id) => songById.get(id).name),
    })),
    cv: cvLists,
    examples: exampleHits,
    columns: songColumns,
    warnings: reviewWarnings,
  };
  const albumsMeta = {
    source: { url: ALBUM_URL, pageId: albumsDb.pageId, viewId: albumsDb.viewId, collectionId: albumsDb.collectionId, origin: ORIGIN },
    fetchedAt,
    counts: {
      queried: albumsDb.rows.length,
      albums: albums.length,
      excludedEmpty: excludedAlbums.length,
      withSongs: albums.filter((a) => a.songIds.length).length,
      drama: albums.filter((a) => a.drama).length,
    },
    excludedEmpty: excludedAlbums,
    note: 'トラック番号指定プロパティはスキーマに無い。収録楽曲の配列順をトラック順にした。',
    columns: albumColumns,
  };
  const creatorsMeta = {
    source: { url: CREATOR_URL, pageId: creatorsDb.pageId, viewId: creatorsDb.viewId, collectionId: creatorsDb.collectionId, origin: ORIGIN },
    fetchedAt,
    counts: {
      queried: creatorsDb.rows.length,
      creators: creators.length,
      withAlias: creators.filter((c) => c.aliases.length).length,
      withNameChangeDate: creators.filter((c) => c.nameChangeDate).length,
    },
    note: '別名義はテキスト列だった。リレーション ID の双方向連結はしていない。',
    columns: creatorColumns,
  };

  await writeJson(path.join(DATA_DIR, 'songs.json'), songsOut);
  await writeJson(path.join(DATA_DIR, 'songs.meta.json'), songsMeta, { pretty: true });
  await writeJson(path.join(DATA_DIR, 'albums.json'), albumsOut);
  await writeJson(path.join(DATA_DIR, 'albums.meta.json'), albumsMeta, { pretty: true });
  await writeJson(path.join(DATA_DIR, 'music-creators.json'), creatorsOut);
  await writeJson(path.join(DATA_DIR, 'music-creators.meta.json'), creatorsMeta, { pretty: true });
  await writeJson(path.join(DATA_DIR, 'characters.json'), characters, { pretty: true });

  console.log('\n--- 検証 ---');
  console.log(`除外した書きかけ: ${excludedDrafts.length} 件`);
  for (const row of excludedDrafts) console.log(`  ${row.id} ${row.name || '(名前なし)'} (${row.reason})`);
  console.log(`空のアルバム: ${excludedAlbums.length} 件 ${excludedAlbums.join(', ')}`);
  console.log(`楽曲 ${songs.length} / アルバム ${albums.length} / クリエイター ${creators.length}`);
  console.log(`楽曲グループ（2曲以上）: ${multiGroups.length} / 成分（単独含む）: ${songGroups.length} / 原曲なしグループ: ${noSingleGroups.length}`);
  console.log(`原曲が複数のグループ: ${multiOriginalGroups} / 全体曲: ${songs.filter((s) => s.allStars).length} / タイトル揃え: ${titleChanges.length} / 楽曲初出とアルバム最古日の不一致: ${debutMismatch}`);
  console.log(`キャラ未一致: ${unmatchedNames.length ? unmatchedNames.join(', ') : 'なし'}`);
  for (const [name, rows] of Object.entries(cvLists)) {
    const tally = new Map();
    for (const row of rows) tally.set(row.cv || '未判定', (tally.get(row.cv || '未判定') || 0) + 1);
    console.log(`\nCV ${name} (${rows.length} 曲) ${[...tally.entries()].map(([k, n]) => `${k} ${n}`).join(' / ')}`);
    for (const row of rows) console.log(`  ${row.date || '未定'}\t${row.cv || '未判定'}\t${row.reason}\t${row.name}`);
  }
  for (const hit of exampleHits) {
    console.log(`\n例「${hit.needle}」取り込み ${hit.songs.length} / 除外 ${hit.excluded.length}`);
    for (const s of hit.songs) console.log(`  ${s.trackType}${s.isOriginal ? ' original' : ''} ${s.name}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
