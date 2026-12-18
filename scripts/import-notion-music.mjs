#!/usr/bin/env node
/**
 * 楽曲DB・アルバムDB・楽曲クリエイターDB を取り込み、静的データとして書き出す。
 *
 * 入力:
 *   楽曲DB             CSV (必須) + 公開ビュー (任意。行の Notion ID を得るために使う。--no-public で無効)
 *   アルバムDB         CSV のみ (Notion の公開ページではない)
 *   楽曲クリエイターDB CSV のみ (同上)
 *
 * 出力:
 *   src/data/songs.json / songs.meta.json
 *   src/data/albums.json / albums.meta.json
 *   src/data/music-creators.json / music-creators.meta.json
 *
 * 使い方:
 *   node scripts/import-notion-music.mjs --songs-csv <楽曲DB.csv> --albums-csv <アルバムDB.csv> --creators-csv <クリエイターDB.csv>
 *   (--songs-url <公開ビューURL> / --no-public)
 *
 * 方針:
 *   - 数式列は取り込まない。ロールアップ列はリレーション先から再計算する (キャラクター・ユニット・リリース日・曲数など)。
 *   - リレーションは Notion ページ URL の ID (末尾12桁) で正規化する。アルバム・クリエイターは自分自身の ID が CSV に無いため、
 *     楽曲CSVのリレーション列 (「名前 (URL)」) から 名前→ID を引く。引けないものは `x` + ハッシュの仮IDにする。
 *   - **歌詞・ジャケット(アートワーク)は公開データに一切含めない**。CSV のアートワーク列は読み捨てる (ジャケットは images:albums で個人用に出力)。
 *   - 通販・視聴動画のリンクは src/data/music-links.json (手で編集。キーは楽曲ID/アルバムID) から songs.json / albums.json の video / shop に反映する。
 */
import crypto from 'node:crypto';
import path from 'node:path';
import { createNotionClient, plainText, propRelationIds, propText } from './lib/notion-public.mjs';
import { DATA_DIR, compact, parseArgs, readJson, shortId, writeJson } from './lib/notion-import.mjs';
import { keepManual, relinkMusic } from './lib/manual-records.mjs';
import { csvDate, csvList, describeCsvColumns, readCsv, relationIds, relationPairs } from './lib/csv.mjs';

const { option, flag } = parseArgs();
const OPT = {
  songsCsv: option('--songs-csv', ''),
  albumsCsv: option('--albums-csv', ''),
  creatorsCsv: option('--creators-csv', ''),
  songsUrl: option('--songs-url', 'https://okoge-p.notion.site/14b55d39f1ec49c6a207e271db76ab81'),
  noPublic: flag('--no-public'),
};
if (!OPT.songsCsv || !OPT.albumsCsv || !OPT.creatorsCsv) {
  console.error('使い方: node scripts/import-notion-music.mjs --songs-csv <楽曲DB.csv> --albums-csv <アルバムDB.csv> --creators-csv <クリエイターDB.csv>');
  process.exit(1);
}

const SONG_MAP = {
  名前: { status: 'migrated', field: 'name', note: 'タイトル列' },
  よみがな: { status: 'migrated', field: 'reading' },
  trackNo: { status: 'migrated', field: 'trackNo', note: '収録順 (入力のある曲のみ)' },
  SideMアルバムDB: { status: 'migrated', field: 'albumIds / albumNames', note: 'リレーション → アルバムDB (短ID)' },
  キャラクター詳細: { status: 'migrated', field: 'characters', note: 'リレーション → キャラクターDB (名前で保持)' },
  作曲: { status: 'migrated', field: 'composerText', note: 'テキスト。クリエイターDBに紐づかない表記の補い' },
  作詞: { status: 'migrated', field: 'lyricistText', note: 'テキスト' },
  編曲: { status: 'migrated', field: 'arrangerText', note: 'テキスト' },
  作曲家詳細: { status: 'migrated', field: 'composerIds', note: 'リレーション → 楽曲クリエイターDB (短ID)' },
  作詞家詳細: { status: 'migrated', field: 'lyricistIds', note: 'リレーション → 楽曲クリエイターDB (短ID)' },
  編曲家詳細: { status: 'migrated', field: 'arrangerIds', note: 'リレーション → 楽曲クリエイターDB (短ID)' },
  '歌手名：ユニット表記': { status: 'migrated', field: 'unitCredit', note: 'checkbox (歌唱表記をユニット名で行う曲)' },
  アートワーク: { status: 'private', field: '-', note: '楽曲固有の画像 (ジャケット扱い)。公開データに含めない' },
  アルバムアートワーク: { status: 'private', field: '-', note: 'ロールアップ (アルバムのジャケット)。公開データに含めない。個人用画像は images:albums で別出力' },
  RandomID: { status: 'ignored', field: '-', note: '数式 (ランダム表示用の乱数)' },
  ランダム表示: { status: 'ignored', field: '-', note: '数式' },
  ソロ楽曲: { status: 'ignored', field: 'solo', note: '数式。キャラクターが1人の曲として再計算 (CSVと一致)' },
  歌手名表記: { status: 'ignored', field: '-', note: '数式 (キャラ名+CV表記の連結)。キャラクターDBから表示側で組み立てる' },
  キャラタグテスト: { status: 'ignored', field: '-', note: '数式 (検証用)' },
  '作詞・作曲・編曲': { status: 'ignored', field: '-', note: '数式 (クレジット文字列)。リレーション・テキスト列から表示側で組み立てる' },
  ID抽出用: { status: 'ignored', field: '-', note: 'ID 取り出し用の補助リレーション (中身は固定のページ)' },
  アルバムシリーズタグ: { status: 'derived', field: 'seriesNames', note: 'ロールアップ。アルバムの「シリーズ名」から' },
  アルバムシリーズ名: { status: 'derived', field: 'seriesNames', note: 'ロールアップ。アルバムの「シリーズ名」から' },
  アルバム名: { status: 'derived', field: 'albumNames', note: 'ロールアップ。リレーション先のアルバム名' },
  キャラクター: { status: 'derived', field: 'characters', note: 'ロールアップ。キャラクター詳細から' },
  ユニット: { status: 'derived', field: 'units', note: 'ロールアップ。キャラクターのユニットから再計算' },
  ユニット詳細: { status: 'derived', field: 'units', note: 'ロールアップ (ユニットのページURL)' },
  リリース日: { status: 'derived', field: 'date', note: 'ロールアップ。アルバムのリリース日の最古から再計算' },
};

const ALBUM_MAP = {
  名前: { status: 'migrated', field: 'name', note: 'タイトル列' },
  アルバム名: { status: 'derived', field: 'name', note: '名前と同じ (1件のみ末尾の空白が異なる)' },
  よみがな: { status: 'migrated', field: 'reading', note: '入力のあるアルバムのみ' },
  URL: { status: 'migrated', field: 'url', note: '公式の商品・リリース情報ページ (外部サイト)。公開側ではジャケットの代わりにリンクカードで表示' },
  order: { status: 'migrated', field: 'order', note: 'シリーズ内の並び' },
  シリーズタグ: { status: 'migrated', field: 'seriesNames', note: '音楽シリーズ名 (ストーリーDBのシリーズとは別。カンマ区切り)' },
  シリーズ名: { status: 'derived', field: 'seriesNames', note: 'シリーズタグと同じ値' },
  'シリーズ！': { status: 'migrated', field: 'subSeries', note: '商品ラインのシリーズ名 (6種のみ)' },
  テキスト: { status: 'migrated', field: 'text', note: '商品紹介文 (入力は6件)' },
  リリース日: { status: 'migrated', field: 'date', note: 'リリース日' },
  参加キャラクター詳細: { status: 'migrated', field: 'characters', note: 'リレーション → キャラクターDB (名前で保持)' },
  '参加キャラクター詳細 (1)': { status: 'derived', field: 'characters', note: '参加キャラクター詳細と同じ値' },
  収録楽曲: { status: 'migrated', field: 'songIds', note: 'リレーション → 楽曲DB。楽曲側のアルバム参照と突き合わせて収録順に並べる' },
  ロールアップ: { status: 'derived', field: '-', note: 'ロールアップ (収録曲数)。songIds の件数から再計算' },
  'ロールアップ 1': { status: 'derived', field: '-', note: 'ロールアップ (全行空)' },
  アートワーク: { status: 'private', field: '-', note: '添付ファイル (ジャケット)。公開データに含めない' },
  ジャケット: { status: 'private', field: '-', note: 'ジャケット画像の保存パス。公開データに含めない (個人用は images:albums で出力)' },
  タグ: { status: 'ignored', field: '-', note: '全行空' },
  'SideM楽曲整理用DB (1)とのリレーション（SideMアルバムDB）': {
    status: 'ignored',
    field: '-',
    note: '個人の楽曲まとめDB (SideM楽曲整理用DB) へのリレーション。全行空のため紐づけ不能 (構成が分かれば対応)',
  },
};

const CREATOR_MAP = {
  名前: { status: 'migrated', field: 'name', note: 'タイトル列' },
  よみがな: { status: 'migrated', field: 'reading', note: '入力のあるクリエイターのみ' },
  クリエーター名: { status: 'derived', field: 'name', note: '名前と同じ値' },
  別名義: { status: 'migrated', field: 'aliases', note: '別名義 (テキスト)' },
  '担当楽曲（作曲）': { status: 'derived', field: 'counts.composer', note: 'リレーション (逆参照)。楽曲側の作曲家詳細から再計算' },
  '担当楽曲（作詞）': { status: 'derived', field: 'counts.lyricist', note: 'リレーション (逆参照)。楽曲側の作詞家詳細から再計算' },
  '🎼 SideM楽曲DB': { status: 'derived', field: 'counts.songs', note: 'リレーション (逆参照)。楽曲側のクリエイター参照から再計算' },
  日付: { status: 'ignored', field: '-', note: '全行空' },
};

const warnings = [];
const warn = (m) => {
  warnings.push(m);
  console.warn(`警告: ${m}`);
};

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const hash = (s) => `x${crypto.createHash('sha1').update(s).digest('hex').slice(0, 11)}`;
const jpNum = (v) => (v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);

async function main() {
  const characters = await readJson(path.join(DATA_DIR, 'characters.json'), []);
  if (characters.length === 0) throw new Error('先に npm run import:characters を実行してください');
  const charByShort = new Map(characters.map((c) => [shortId(c.notionId), c]));
  const charByName = new Map(characters.map((c) => [norm(c.name), c]));
  const unitsOfChar = new Map(characters.map((c) => [c.name, c.units || []]));
  const links = await readJson(path.join(DATA_DIR, 'music-links.json'), {});

  const isUrl = (v) => /^https?:\/\//i.test(String(v ?? ''));
  const applyLinks = (row) => {
    const l = links[row.id];
    if (isUrl(l?.video)) row.video = l.video;
    if (isUrl(l?.shop)) row.shop = l.shop;
  };

  const songCsv = readCsv(OPT.songsCsv);
  const albumCsv = readCsv(OPT.albumsCsv);
  const creatorCsv = readCsv(OPT.creatorsCsv);
  console.log(`CSV: 楽曲 ${songCsv.length} / アルバム ${albumCsv.length} / クリエイター ${creatorCsv.length}`);

  /* --- 名前 → ID (楽曲CSVのリレーション列から) --- */
  const albumIdByName = new Map();
  const creatorIdByName = new Map();
  const add = (map, name, id) => {
    const key = norm(name);
    if (!key) return;
    if (map.has(key) && map.get(key) !== id) warn(`同名で異なるID: ${key}`);
    map.set(key, id);
  };
  for (const r of songCsv) {
    for (const p of relationPairs(r['SideMアルバムDB'])) add(albumIdByName, p.name, p.id);
    for (const col of ['作曲家詳細', '作詞家詳細', '編曲家詳細']) for (const p of relationPairs(r[col])) add(creatorIdByName, p.name, p.id);
  }

  /* --- 楽曲の Notion ID (公開ビュー優先。無い行はアルバム・クリエイターCSVのリレーションから、それも無ければ仮ID) --- */
  const songKey = (name, albumIds) => `${norm(name)}|${[...albumIds].sort().join(',')}`;
  const publicQueue = new Map();
  let publicInfo = { used: false, url: OPT.songsUrl, rows: 0, matched: 0 };
  if (!OPT.noPublic) {
    try {
      console.log(`楽曲DB 公開ビュー: ${OPT.songsUrl}`);
      const client = createNotionClient(new URL(OPT.songsUrl).origin);
      const db = await client.openDatabase(OPT.songsUrl);
      const albumKey = Object.entries(db.schema).find(([, s]) => s.name === 'SideMアルバムDB')?.[0];
      const rows = db.rows.filter((r) => r.properties?.title);
      publicInfo = { used: true, url: OPT.songsUrl, title: plainText(db.collection.name), rows: rows.length, matched: 0 };
      for (const r of rows) {
        const key = songKey(propText(r.properties, 'title'), propRelationIds(r.properties, albumKey).map(shortId));
        publicQueue.set(key, [...(publicQueue.get(key) ?? []), shortId(r.id)]);
      }
      console.log(`  ${rows.length} 行`);
    } catch (e) {
      warn(`公開ビューを取得できませんでした (CSV のみで続行): ${e.message}`);
    }
  }
  const idsFromRelations = new Map();
  const addSongPairs = (pairs) => {
    for (const p of pairs) idsFromRelations.set(norm(p.name), new Set([...(idsFromRelations.get(norm(p.name)) ?? []), p.id]));
  };
  for (const r of albumCsv) addSongPairs(relationPairs(r['収録楽曲']));
  for (const r of creatorCsv) for (const col of ['担当楽曲（作曲）', '担当楽曲（作詞）', '🎼 SideM楽曲DB']) addSongPairs(relationPairs(r[col]));

  /* --- 楽曲 --- */
  const usedIds = new Set();
  const dupSeen = new Map();
  const fromRelations = { count: 0 };
  const missingChars = new Set();
  const songs = songCsv
    .filter((r) => norm(r['名前']))
    .map((r) => {
      const name = norm(r['名前']);
      const albumIds = relationPairs(r['SideMアルバムDB']).map((p) => p.id);
      const key = songKey(name, albumIds);
      let id = publicQueue.get(key)?.shift();
      if (id) publicInfo.matched++;
      if (!id) {
        const cand = [...(idsFromRelations.get(name) ?? [])].filter((x) => !usedIds.has(x));
        if (cand.length === 1) {
          id = cand[0];
          fromRelations.count++;
        }
      }
      if (!id) {
        const n = dupSeen.get(name) ?? 0;
        dupSeen.set(name, n + 1);
        id = hash(`${name}#${n}#${albumIds.join(',')}`);
      }
      usedIds.add(id);

      const pairs = relationPairs(r['キャラクター詳細']);
      const charNames = [];
      for (const p of pairs) {
        const c = charByShort.get(p.id) ?? charByName.get(norm(p.name));
        if (!c) missingChars.add(`${p.name}(${p.id})`);
        else if (!charNames.includes(c.name)) charNames.push(c.name);
      }
      const creatorIds = (col) => [...new Set(relationPairs(r[col]).map((p) => p.id))];
      return {
        id,
        name,
        reading: norm(r['よみがな']),
        trackNo: jpNum(r.trackNo),
        albumIds: [...new Set(albumIds)],
        characters: charNames,
        units: [...new Set(charNames.flatMap((n) => unitsOfChar.get(n) ?? []))],
        solo: charNames.length === 1,
        unitCredit: r['歌手名：ユニット表記'] === 'Yes',
        composerIds: creatorIds('作曲家詳細'),
        lyricistIds: creatorIds('作詞家詳細'),
        arrangerIds: creatorIds('編曲家詳細'),
        composerText: norm(r['作曲']),
        lyricistText: norm(r['作詞']),
        arrangerText: norm(r['編曲']),
        csvDate: [...String(r['リリース日']).matchAll(/\d{4}年\d{1,2}月\d{1,2}日/g)].map((m) => csvDate(m[0])).sort()[0] ?? '',
      };
    });
  if (missingChars.size) warn(`キャラクターDBに無いキャラクター参照: ${[...missingChars].slice(0, 10).join(', ')}`);
  const songById = new Map(songs.map((s) => [s.id, s]));

  /* --- アルバム --- */
  const albumsRaw = albumCsv
    .filter((r) => norm(r['名前']))
    .map((r) => {
      const name = norm(r['名前']);
      const listed = relationPairs(r['収録楽曲']);
      return { r, name, listed };
    });
  const albums = albumsRaw.map(({ r, name, listed }) => {
    const id = albumIdByName.get(name) ?? hash(`album:${name}`);
    const chars = [
      ...new Set(
        relationIds(r['参加キャラクター詳細'])
          .map((cid) => charByShort.get(cid)?.name)
          .filter(Boolean),
      ),
    ];
    return {
      id,
      name,
      reading: norm(r['よみがな']),
      seriesNames: csvList(r['シリーズタグ'] || r['シリーズ名']),
      subSeries: norm(r['シリーズ！']),
      url: r.URL,
      text: r['テキスト'],
      date: csvDate(r['リリース日']),
      order: jpNum(r.order),
      characters: chars,
      units: [...new Set(chars.flatMap((n) => unitsOfChar.get(n) ?? []))],
      _listedIds: listed.map((p) => p.id),
    };
  });
  const albumById = new Map(albums.map((a) => [a.id, a]));
  const xAlbums = albums.filter((a) => a.id.startsWith('x')).map((a) => a.name);

  // 収録曲: 楽曲側のアルバム参照を正とし、trackNo → アルバムCSVの列挙順 → 名前順で並べる
  for (const a of albums) {
    const listedIndex = new Map(a._listedIds.map((sid, i) => [sid, i]));
    const mine = songs.filter((s) => s.albumIds.includes(a.id));
    mine.sort((x, y) => (x.trackNo ?? 999) - (y.trackNo ?? 999) || (listedIndex.get(x.id) ?? 999) - (listedIndex.get(y.id) ?? 999) || x.name.localeCompare(y.name, 'ja'));
    a.songIds = mine.map((s) => s.id);
    const missing = a._listedIds.filter((sid) => !songById.has(sid));
    if (missing.length) warn(`アルバム「${a.name}」の収録楽曲のうち楽曲CSVに無いID: ${missing.length} 件`);
    delete a._listedIds;
  }

  /* --- 楽曲クリエイター --- */
  const creatorRows = creatorCsv
    .filter((r) => norm(r['名前']))
    .map((r) => {
      const name = norm(r['名前']);
      return {
        id: creatorIdByName.get(name) ?? hash(`creator:${name}`),
        name,
        reading: norm(r['よみがな']),
        aliases: csvList(r['別名義'].replace(/、/g, ',')),
      };
    });
  // CSV に同名の行が重複しているとき (同じ名前→同じID) は1件にまとめる
  const creators = [...new Map(creatorRows.map((c) => [c.id, c])).values()];
  if (creators.length < creatorRows.length) warn(`同名で重複していたクリエイター行を統合: ${creatorRows.length - creators.length} 件`);
  const creatorById = new Map(creators.map((c) => [c.id, c]));
  const xCreators = creators.filter((c) => c.id.startsWith('x')).map((c) => c.name);
  for (const c of creators) c.counts = { composer: 0, lyricist: 0, arranger: 0, songs: 0 };
  for (const s of songs) {
    const all = new Set();
    for (const [key, role] of [['composerIds', 'composer'], ['lyricistIds', 'lyricist'], ['arrangerIds', 'arranger']]) {
      s[key] = s[key].filter((cid) => {
        const c = creatorById.get(cid);
        if (!c) {
          warn(`クリエイターDBに無い参照: ${cid} (楽曲「${s.name}」)`);
          return false;
        }
        c.counts[role]++;
        all.add(cid);
        return true;
      });
    }
    for (const cid of all) creatorById.get(cid).counts.songs++;
  }

  /* --- 楽曲に派生値を付与 --- */
  let dateMismatch = 0;
  let dayShift = 0;
  let noCredit = 0;
  for (const s of songs) {
    const albs = s.albumIds.map((id) => albumById.get(id)).filter(Boolean);
    s.albumIds = albs.map((a) => a.id);
    s.albumNames = albs.map((a) => a.name);
    s.seriesNames = [...new Set(albs.flatMap((a) => a.seriesNames))];
    const dates = albs.map((a) => a.date).filter(Boolean).sort();
    s.date = dates[0] || s.csvDate || '';
    if (s.csvDate && dates[0] && Math.abs(Date.parse(s.csvDate) - Date.parse(dates[0])) > 86400000) dateMismatch++;
    if (s.csvDate && dates[0] && s.csvDate !== dates[0]) dayShift++;
    delete s.csvDate;
    if (!s.composerIds.length && !s.lyricistIds.length && !s.arrangerIds.length && !s.composerText && !s.lyricistText && !s.arrangerText) noCredit++;
    applyLinks(s);
  }
  if (dateMismatch) warn(`リリース日がCSVの値とアルバムの最古日で2日以上異なる楽曲: ${dateMismatch} 件 (アルバムの日付を採用)`);
  console.log(`  リリース日: 楽曲CSVのロールアップはアルバム日付と1日ずれる行が ${dayShift} 件 (タイムゾーン差。アルバムの日付を採用)`);
  for (const a of albums) {
    applyLinks(a);
    const sg = a.songIds.map((id) => songById.get(id));
    if (!a.characters.length) {
      a.characters = [...new Set(sg.flatMap((s) => s.characters))];
      a.units = [...new Set(a.characters.flatMap((n) => unitsOfChar.get(n) ?? []))];
    }
  }

  const sortSongs = [...songs].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.name.localeCompare(b.name, 'ja'));
  const order = new Map(sortSongs.map((s, i) => [s.id, i]));
  for (const s of songs) s.order = order.get(s.id);
  songs.sort((a, b) => a.order - b.order);
  albums.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name, 'ja'));
  creators.sort((a, b) => (b.counts.songs - a.counts.songs) || a.name.localeCompare(b.name, 'ja'));
  const keptMusic = await keepManual({ songs, albums, creators });
  if (keptMusic.changed) relinkMusic(songs, albums, creators);

  const fetchedAt = new Date().toISOString();
  const csvFiles = { songs: path.basename(OPT.songsCsv), albums: path.basename(OPT.albumsCsv), creators: path.basename(OPT.creatorsCsv) };
  const songsMeta = {
    source: { csv: csvFiles.songs, publicView: publicInfo },
    fetchedAt,
    counts: {
      songs: songs.length,
      idFromPublicView: publicInfo.matched,
      idFromRelations: fromRelations.count,
      idTemporary: songs.filter((s) => s.id.startsWith('x')).length,
      withAlbum: songs.filter((s) => s.albumIds.length).length,
      withCharacters: songs.filter((s) => s.characters.length).length,
      solo: songs.filter((s) => s.solo).length,
      withCredit: songs.length - noCredit,
      withVideo: songs.filter((s) => s.video).length,
      withShop: songs.filter((s) => s.shop).length,
    },
    columns: describeCsvColumns(songCsv, SONG_MAP, warn),
    warnings,
  };
  const albumsMeta = {
    source: { csv: csvFiles.albums },
    fetchedAt,
    counts: {
      albums: albums.length,
      withUrl: albums.filter((a) => /^https?:\/\//.test(a.url)).length,
      withSongs: albums.filter((a) => a.songIds.length).length,
      idTemporary: xAlbums.length,
      idTemporaryNames: xAlbums,
    },
    columns: describeCsvColumns(albumCsv, ALBUM_MAP, warn),
  };
  const creatorsMeta = {
    source: { csv: csvFiles.creators },
    fetchedAt,
    counts: { creators: creators.length, idTemporary: xCreators.length, idTemporaryNames: xCreators, withAlias: creators.filter((c) => c.aliases.length).length },
    columns: describeCsvColumns(creatorCsv, CREATOR_MAP, warn),
  };

  await writeJson(path.join(DATA_DIR, 'songs.json'), songs.map(compact));
  await writeJson(path.join(DATA_DIR, 'songs.meta.json'), songsMeta, { pretty: true });
  await writeJson(path.join(DATA_DIR, 'albums.json'), albums.map(compact));
  await writeJson(path.join(DATA_DIR, 'albums.meta.json'), albumsMeta, { pretty: true });
  await writeJson(path.join(DATA_DIR, 'music-creators.json'), creators.map(compact));
  await writeJson(path.join(DATA_DIR, 'music-creators.meta.json'), creatorsMeta, { pretty: true });
  console.log(
    `\n楽曲 ${songs.length} / アルバム ${albums.length} (仮ID ${xAlbums.length}) / クリエイター ${creators.length} (仮ID ${xCreators.length}) / 警告 ${warnings.length} 件`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
