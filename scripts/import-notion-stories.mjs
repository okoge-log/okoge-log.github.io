#!/usr/bin/env node
/**
 * 公開 Notion データベース「ストーリーDB (ポータルストーリー＆イベントDB)」「シリーズDB」を取得し、静的データとして書き出す。
 * トークン不要・公開ページ専用 (共通処理は scripts/lib/notion-public.mjs / notion-import.mjs)。
 * 2つのDBは相互にリレーションで繋がっているため、1回の実行で両方を取り込む。
 *
 * 出力:
 *   src/data/stories.json        ストーリーの一覧 (配列。GAS API のレスポンスと同じ形)
 *   src/data/series.json         シリーズ一覧 (配列)
 *   src/data/stories.meta.json   列の扱い一覧 (移植/派生/無視)・件数・取得日時・除外した行
 *
 * 使い方:
 *   node scripts/import-notion-stories.mjs
 *   node scripts/import-notion-stories.mjs --stories-url <公開URL> --series-url <公開URL>
 *
 * 方針:
 *   - 数式の表示用列 (タイトル・説明・リンクボタン等) は取り込まず、素のプロパティから表示側で整形する。
 *   - リンク (詳細・再生・公式・Wiki 等) は、Notion の数式 (詳細URL / エピソード再生URL / 非公式まとめURL / 一覧表示リンク)
 *     の組み立て規則を buildStoryLinks() で再現して生成する。識別ID・動画ID等の素の値は残す。
 *   - キャラクターは名前 (キャラクターDBと同じ結合キー)、シリーズ・関連ストーリーは短いID (Notion ページIDの末尾12桁) で保持。
 *   - Notion のビューと同じく「編集作業中」の行、初出日が空の行は除外する。初出日が未来の行も除外するが、
 *     取り込んだ行の「関連ストーリー＆イベント」から指されている未来の行は残す (除外件数は meta に記録)。
 */

import path from 'node:path';
import {
  createNotionClient,
  getVal,
  plainText,
  propChecked,
  propDate,
  propMulti,
  propNumber,
  propRelationIds,
  propRich,
  propText,
} from './lib/notion-public.mjs';
import { buildStoryLinks } from '../src/lib/story-links.ts';
import { compareStoriesNewest, seriesOrderOf } from '../src/lib/story-sort.ts';
import { normalizeXPostUrl } from '../src/lib/x-post.ts';
import { DATA_DIR, describeProperties, parseArgs, preserveFieldById, readJson, schemaKey, shortId, writeJson } from './lib/notion-import.mjs';

const { option } = parseArgs();
const OPT = {
  storiesUrl: option(
    '--stories-url',
    'https://okoge-p.notion.site/189b0b837a5b80b2aef2d1cf184513dc?v=192b0b837a5b803b925e000c5bd012fa',
  ),
  seriesUrl: option(
    '--series-url',
    'https://okoge-p.notion.site/c17929aae7df4fdaa53de91be3edeac3?v=c1010277e4ce4d4190c10deeacc695e6',
  ),
};

const todayJst = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

const STORY_MAP = {
  名前: { status: 'migrated', field: 'name', note: 'タイトル列' },
  初出: { status: 'migrated', field: 'date', note: '日付。並び順の第1キー' },
  order: { status: 'migrated', field: 'order', note: '並び順 (第4キー)。値が無い行は空のまま保持' },
  識別ID: { status: 'migrated', field: 'sourceId', note: 'リンク生成の元 (asobistory のID)' },
  あらすじ: { status: 'migrated', field: 'synopsis' },
  '解説＆備考': { status: 'migrated', field: 'note' },
  エピソード数: { status: 'migrated', field: 'episodeCount' },
  エピソード番号: { status: 'migrated', field: 'episodeNo', note: '再生URL生成にも使用。並び順の第5キー' },
  スチル枚数: { status: 'migrated', field: 'stillCount' },
  エピソード数表示オプション: { status: 'migrated', field: 'episodeLabel', note: '「◯日目」などの単位表示' },
  タグ: { status: 'migrated', field: 'tags' },
  有償タイプ: { status: 'migrated', field: 'paidTypes' },
  ボイス: { status: 'migrated', field: 'hasVoice' },
  個別エピソード: { status: 'migrated', field: 'isEpisode' },
  複数エピソード: { status: 'migrated', field: 'isMulti' },
  タイムライン非表示: { status: 'migrated', field: 'timelineHidden' },
  タイムラインのみ表示: { status: 'migrated', field: 'timelineOnly' },
  アーカイブ未収録: { status: 'migrated', field: 'archiveMissing', note: 'リンク生成に使用 (true なら詳細URLなし)' },
  ボイスアーカイブ未収録: { status: 'migrated', field: 'voiceMissing' },
  公式ページURL: { status: 'migrated', field: 'links[kind=official]' },
  その他ページURL: { status: 'migrated', field: 'links[kind=other] / otherUrl' },
  '関連ポスト（X）': { status: 'migrated', field: 'xPostUrl', note: 'X の投稿 URL。指定がある行だけ詳細ページに埋め込む。空の行は既存 JSON の xPostUrl を引き継ぐ' },
  動画ID: { status: 'migrated', field: 'videoId', note: 'YouTube の動画ID (リンク生成用)' },
  '動画開始時間（秒）': { status: 'migrated', field: 'videoStart' },
  関連雑誌ページ識別ID: { status: 'migrated', field: 'magazineId', note: '雑誌ページのリンク生成用' },
  '名前（略称）': { status: 'migrated', field: 'altNames', note: '検索用' },
  '名前（ﾓﾊﾞｴﾑ）': { status: 'migrated', field: 'altNames', note: '検索用' },
  検索用補足ワード: { status: 'migrated', field: 'altNames', note: '検索用' },
  '関連ストーリー＆イベント': { status: 'migrated', field: 'relatedIds', note: '自己リレーション。短いIDの配列に正規化' },
  キャラクター詳細: { status: 'migrated', field: 'characters', note: 'キャラクターDBへのリレーション。名前の配列に正規化 (結合キー=キャラクター名)' },
  ピックアップ対象アイドル詳細: { status: 'migrated', field: 'pickupCharacters', note: 'キャラクターDBへのリレーション。名前の配列に正規化' },
  シリーズ詳細: { status: 'migrated', field: 'seriesIds', note: 'シリーズDBへのリレーション。短いIDの配列に正規化' },
  カテゴリ詳細: { status: 'migrated', field: 'categories', note: 'カテゴリDBへのリレーション。カテゴリ名の配列に正規化' },
  '関連ストーリー＆イベント（入力用）': { status: 'ignored', field: '-', note: '入力用の補助列 (全行空)' },
  'キャラクター（入力用）': { status: 'ignored', field: '-', note: '入力用の補助列。キャラクター詳細リレーションを正とする' },
  ストーリーメモ: { status: 'ignored', field: '-', note: '作業メモ (全行空)' },
  編集作業中: { status: 'derived', field: '-', note: '行の除外条件にのみ使用 (チェック済みの行は取り込まない)' },
  画像設定済み: { status: 'ignored', field: '-', note: '作業用チェック' },
  キャラクター: { status: 'derived', field: 'characters', note: 'ロールアップ。キャラクター詳細リレーションから再計算' },
  ユニット: { status: 'derived', field: 'units', note: 'ロールアップ。キャラクターの所属ユニットから再計算' },
  登場キャラクター: { status: 'ignored', field: '-', note: 'ロールアップ (キャラクター画像)。キャラクターDBのサムネイルを参照' },
  登場ユニット: { status: 'ignored', field: '-', note: 'ロールアップ (ユニット画像)' },
  登場ユニット詳細: { status: 'derived', field: 'units', note: 'ロールアップ。キャラクターの所属ユニットから再計算' },
  ピックアップアイドル: { status: 'ignored', field: '-', note: 'ロールアップ (画像)' },
  ピックアップ対象アイドル: { status: 'derived', field: 'pickupCharacters', note: 'ロールアップ。リレーションから再計算' },
  ピックアップ対象ユニット: { status: 'ignored', field: '-', note: 'ロールアップ。ピックアップ対象アイドルから算出できる' },
  カテゴリ: { status: 'derived', field: 'categories', note: 'ロールアップ。カテゴリ詳細リレーションから再計算' },
  '初出メディア': { status: 'derived', field: 'media', note: 'ロールアップ。カテゴリDBの初出メディアから再計算 (並び順の第2キー)' },
  'カテゴリ（詳細）': { status: 'ignored', field: '-', note: 'ロールアップ (カテゴリ名の重複)' },
  'order（カテゴリ）': { status: 'ignored', field: '-', note: 'ロールアップ (カテゴリDBの並び順。メディア/カテゴリの並びは meta に保持)' },
  'order（キャラクター） ': { status: 'ignored', field: '-', note: 'ロールアップ (キャラクターの並び順)' },
  'order（シリーズ）': { status: 'derived', field: 'seriesOrder', note: 'ロールアップ。先頭シリーズの order から再計算 (並び順の第3キー)' },
  'order（タイムライン）': { status: 'ignored', field: '-', note: 'ロールアップ (タイムライン用の並び順)' },
  'シリーズ名（検索用）': { status: 'ignored', field: '-', note: 'ロールアップ (シリーズ名 + 補足ワード)。シリーズDBを参照' },
  '初出（シリーズ）': { status: 'ignored', field: '-', note: 'ロールアップ (シリーズの初出)。シリーズDBを参照' },
};

const SERIES_MAP = {
  名前: { status: 'migrated', field: 'name', note: 'タイトル列' },
  'ｼﾘｰｽﾞ名（ﾓﾊﾞｴﾑ）': { status: 'migrated', field: 'altNames', note: '検索用' },
  検索用補足ワード: { status: 'migrated', field: 'altNames', note: '検索用' },
  初出: { status: 'migrated', field: 'date' },
  order: { status: 'migrated', field: 'order' },
  カテゴリ: { status: 'migrated', field: 'categories' },
  メディア: { status: 'migrated', field: 'media' },
  ストーリー: { status: 'migrated', field: 'hasStories', note: 'チェックボックス (ストーリーを持つシリーズ)' },
  シリーズ連作: { status: 'migrated', field: 'isSerial' },
  ポータル識別ID: { status: 'migrated', field: 'portalId' },
  'Wiki URL': { status: 'migrated', field: 'wikiUrl', note: '非公式まとめ (第三者サイト)' },
  アーカイブURL: { status: 'migrated', field: 'archiveUrl' },
  その他URL: { status: 'migrated', field: 'otherUrl' },
  テキスト: { status: 'migrated', field: 'text' },
  備考: { status: 'migrated', field: 'note' },
  キャラクター詳細: { status: 'migrated', field: 'characters', note: 'キャラクターDBへのリレーション。名前の配列に正規化' },
  関連ストーリー: { status: 'migrated', field: 'storyIds', note: 'ストーリーDBへのリレーション。ストーリー側の「シリーズ詳細」と合わせて短いIDに正規化' },
  関連シリーズ: { status: 'migrated', field: 'relatedIds', note: '自己リレーション。短いIDに正規化' },
  '関連フォト&カード': { status: 'migrated', field: 'refs.cards', note: 'フォト&カードDBのレコード短ID。フォト&カードDB移植時の結合キー' },
  '関連衣装 ＆ 立ち絵': { status: 'migrated', field: 'refs.costumes', note: '衣装＆立ち絵DBのレコード短ID。移植時の結合キー' },
  関連漫画: { status: 'migrated', field: 'refs.manga', note: '漫画DBのレコード短ID。移植時の結合キー' },
  画像設定済み: { status: 'ignored', field: '-', note: '作業用チェック' },
  キャラクター: { status: 'derived', field: 'characters', note: 'ロールアップ。リレーションから再計算' },
  登場キャラクター: { status: 'ignored', field: '-', note: 'ロールアップ (画像)' },
  登場ユニット: { status: 'ignored', field: '-', note: 'ロールアップ (画像)' },
  ユニット: { status: 'derived', field: 'units', note: 'ロールアップ。キャラクターの所属ユニットから再計算' },
  関連漫画数: { status: 'ignored', field: '-', note: 'ロールアップ (件数)。refs.manga の件数' },
  関連衣装数: { status: 'ignored', field: '-', note: 'ロールアップ (件数)。refs.costumes の件数' },
  関連カード数: { status: 'ignored', field: '-', note: 'ロールアップ (件数)。refs.cards の件数' },
};

async function main() {
  const origin = new URL(OPT.storiesUrl).origin;
  const client = createNotionClient(origin);
  const warnings = [];
  const warn = (m) => {
    if (!warnings.includes(m)) warnings.push(m);
    console.warn(`警告: ${m}`);
  };

  console.log(`ストーリーDB: ${OPT.storiesUrl}`);
  const stories = await client.openDatabase(OPT.storiesUrl);
  console.log(`  ${plainText(stories.collection.name)} / 行数 ${stories.rows.length}`);
  console.log(`シリーズDB: ${OPT.seriesUrl}`);
  const series = await client.openDatabase(OPT.seriesUrl);
  console.log(`  ${plainText(series.collection.name)} / 行数 ${series.rows.length}`);

  const sk = (n) => schemaKey(stories.schema, n);
  const rk = (n) => schemaKey(series.schema, n);

  const prevStories = await readJson(path.join(DATA_DIR, 'stories.json'), []);
  const characters = await readJson(path.join(DATA_DIR, 'characters.json'), []);
  const unitsOfChar = new Map(characters.map((c) => [c.name, c.units || []]));
  if (characters.length === 0) warn('src/data/characters.json が無いため units を算出できません (先に npm run import:characters)');

  /* 参照先 (キャラクター・カテゴリ) の名前を引く */
  const charRel = sk('キャラクター詳細');
  const pickRel = sk('ピックアップ対象アイドル詳細');
  const catRel = sk('カテゴリ詳細');
  const seriesCharRel = rk('キャラクター詳細');
  const refIds = [
    ...stories.rows.flatMap((r) => [
      ...propRelationIds(r.properties, charRel),
      ...propRelationIds(r.properties, pickRel),
      ...propRelationIds(r.properties, catRel),
    ]),
    ...series.rows.flatMap((r) => propRelationIds(r.properties, seriesCharRel)),
  ];
  const refBlocks = await client.fetchRecords('block', refIds);
  const refName = (id) => propText(getVal(refBlocks[id])?.properties, 'title');
  const charNames = (props, key) => [...new Set(propRelationIds(props, key).map(refName).filter(Boolean))];

  const catCollectionId = stories.schema[catRel]?.collection_id;
  const catCollection = catCollectionId
    ? getVal((await client.fetchRecords('collection', [catCollectionId]))[catCollectionId])
    : null;
  const catMediaKey = catCollection ? schemaKey(catCollection.schema, '初出メディア') : null;
  const catOrderKey = catCollection ? schemaKey(catCollection.schema, 'order') : null;
  const categoryMeta = new Map();
  const mediaOfCategory = (id) => {
    const b = getVal(refBlocks[id]);
    const mediaProp = catMediaKey ? propText(b?.properties, catMediaKey) : '';
    return mediaProp;
  };

  /* --- ストーリー --- */
  const today = todayJst();
  const excluded = { editing: 0, noDate: 0, future: 0 };
  const storyIdOf = (row) => shortId(row.id);
  const kept = new Set();
  const storyRows = [];
  const futureRows = [];
  for (const r of stories.rows) {
    const p = r.properties;
    const date = propDate(p, sk('初出'))?.start ?? '';
    if (propChecked(p, sk('編集作業中'))) excluded.editing++;
    else if (!date) excluded.noDate++;
    else if (date > today) futureRows.push({ r, date });
    else {
      kept.add(storyIdOf(r));
      storyRows.push({ r, date });
    }
  }
  const relKey = sk('関連ストーリー＆イベント');
  const referenced = new Set(storyRows.flatMap(({ r }) => propRelationIds(r.properties, relKey).map(shortId)));
  for (const item of futureRows) {
    if (referenced.has(storyIdOf(item.r))) {
      kept.add(storyIdOf(item.r));
      storyRows.push(item);
    } else excluded.future++;
  }

  const out = [];
  for (const { r, date } of storyRows) {
    const p = r.properties;
    const catIds = propRelationIds(p, catRel);
    const categories = catIds.map(refName).filter(Boolean);
    const media = [...new Set(catIds.map(mediaOfCategory).filter(Boolean))].join(',') || propText(p, sk('初出メディア'));
    for (const id of catIds) {
      const name = refName(id);
      if (name && !categoryMeta.has(name)) {
        categoryMeta.set(name, {
          name,
          media: mediaOfCategory(id),
          order: catOrderKey ? propNumber(getVal(refBlocks[id])?.properties, catOrderKey) : null,
        });
      }
    }
    const chars = charNames(p, charRel);
    const pickup = charNames(p, pickRel);
    const units = [...new Set(chars.flatMap((n) => unitsOfChar.get(n) ?? []))];
    const raw = {
      categories,
      sourceId: propText(p, sk('識別ID')),
      archiveMissing: propChecked(p, sk('アーカイブ未収録')),
      officialUrl: propText(p, sk('公式ページURL')),
      otherUrl: propText(p, sk('その他ページURL')),
      videoId: propText(p, sk('動画ID')),
      videoStart: propNumber(p, sk('動画開始時間（秒）')),
      episodeNo: propNumber(p, sk('エピソード番号')),
      magazineId: propText(p, sk('関連雑誌ページ識別ID')),
      wikiUrl: '',
    };
    const seriesIds = propRelationIds(p, sk('シリーズ詳細')).map(shortId);
    out.push({
      id: storyIdOf(r),
      name: propText(p, 'title') || '(無題)',
      date,
      media,
      categories,
      seriesIds,
      characters: chars,
      pickupCharacters: pickup,
      units,
      paidTypes: propMulti(p, sk('有償タイプ')),
      tags: propMulti(p, sk('タグ')),
      synopsis: propRich(p, sk('あらすじ')),
      note: propRich(p, sk('解説＆備考')),
      altNames: [propText(p, sk('名前（略称）')), propText(p, sk('名前（ﾓﾊﾞｴﾑ）')), ...propText(p, sk('検索用補足ワード')).split(',')]
        .map((s) => s.trim())
        .filter(Boolean),
      episodeNo: raw.episodeNo,
      episodeCount: propNumber(p, sk('エピソード数')),
      episodeLabel: propText(p, sk('エピソード数表示オプション')),
      stillCount: propNumber(p, sk('スチル枚数')),
      hasVoice: propChecked(p, sk('ボイス')),
      voiceMissing: propChecked(p, sk('ボイスアーカイブ未収録')),
      isEpisode: propChecked(p, sk('個別エピソード')),
      isMulti: propChecked(p, sk('複数エピソード')),
      timelineHidden: propChecked(p, sk('タイムライン非表示')),
      timelineOnly: propChecked(p, sk('タイムラインのみ表示')),
      order: propNumber(p, sk('order')),
      relatedIds: propRelationIds(p, sk('関連ストーリー＆イベント')).map(shortId),
      sourceId: raw.sourceId,
      videoId: raw.videoId,
      videoStart: raw.videoStart,
      archiveMissing: raw.archiveMissing,
      officialUrl: raw.officialUrl,
      otherUrl: raw.otherUrl,
      xPostUrl: xPostUrlOf(p, sk('関連ポスト（X）'), storyIdOf(r), warn),
      magazineId: raw.magazineId,
    });
  }

  /* --- シリーズ --- */
  const seriesById = new Map();
  const seriesOut = series.rows.map((r) => {
    const p = r.properties;
    const s = {
      id: shortId(r.id),
      name: propText(p, 'title'),
      date: propDate(p, rk('初出'))?.start ?? '',
      categories: propMulti(p, rk('カテゴリ')),
      media: propMulti(p, rk('メディア')),
      altNames: [propText(p, rk('ｼﾘｰｽﾞ名（ﾓﾊﾞｴﾑ）')), ...propText(p, rk('検索用補足ワード')).split(',')]
        .map((x) => x.trim())
        .filter(Boolean),
      characters: charNames(p, seriesCharRel),
      hasStories: propChecked(p, rk('ストーリー')),
      isSerial: propChecked(p, rk('シリーズ連作')),
      portalId: propText(p, rk('ポータル識別ID')),
      wikiUrl: propText(p, rk('Wiki URL')),
      archiveUrl: propText(p, rk('アーカイブURL')),
      otherUrl: propText(p, rk('その他URL')),
      text: propRich(p, rk('テキスト')),
      note: propRich(p, rk('備考')),
      order: propNumber(p, rk('order')),
      storyIds: propRelationIds(p, rk('関連ストーリー')).map(shortId),
      relatedIds: propRelationIds(p, rk('関連シリーズ')).map(shortId),
      refs: {
        cards: propRelationIds(p, rk('関連フォト&カード')).map(shortId),
        costumes: propRelationIds(p, rk('関連衣装 ＆ 立ち絵')).map(shortId),
        manga: propRelationIds(p, rk('関連漫画')).map(shortId),
      },
    };
    seriesById.set(s.id, s);
    return s;
  });

  /* ストーリー <-> シリーズを両側の関係の和集合にそろえる (取り込まなかったストーリーは除く) */
  const storyById = new Map(out.map((s) => [s.id, s]));
  for (const s of out) {
    s.seriesIds = s.seriesIds.filter((id) => seriesById.has(id));
    for (const id of s.seriesIds) {
      const ser = seriesById.get(id);
      if (!ser.storyIds.includes(s.id)) ser.storyIds.push(s.id);
    }
  }
  for (const ser of seriesOut) {
    ser.storyIds = [...new Set(ser.storyIds)].filter((id) => storyById.has(id));
    for (const id of ser.storyIds) {
      const st = storyById.get(id);
      if (!st.seriesIds.includes(ser.id)) st.seriesIds.push(ser.id);
    }
    ser.units = [...new Set(ser.characters.flatMap((n) => unitsOfChar.get(n) ?? []))];
    ser.relatedIds = ser.relatedIds.filter((id) => seriesById.has(id));
  }
  for (const s of out) s.relatedIds = s.relatedIds.filter((id) => storyById.has(id));

  /* リンク (表示側で src/lib/story-links.ts が組み立てる) の件数を集計しておく */
  const linkStats = {};
  for (const s of out) {
    const wiki = seriesById.get(s.seriesIds[0])?.wikiUrl ?? '';
    for (const l of buildStoryLinks({ ...s, episodeNo: s.episodeNo ?? null, videoStart: s.videoStart ?? null }, wiki)) {
      linkStats[l.kind] = (linkStats[l.kind] ?? 0) + 1;
    }
  }

  /* order(シリーズ): 先頭シリーズの order (Notion のロールアップ相当。ソートキーとして保持) */
  const seriesOrderById = new Map(seriesOut.map((s) => [s.id, s.order]));
  for (const s of out) s.seriesOrder = seriesOrderOf(s.seriesIds, seriesOrderById);

  /* 並び順は Notion ビューのソート指定どおり (src/lib/story-sort.ts) */
  const sortKey = (s) => ({ ...s, orderValue: s.order ?? null, seriesOrder: s.seriesOrder ?? null, episodeNo: s.episodeNo ?? null });
  out.sort((a, b) => compareStoriesNewest(sortKey(a), sortKey(b)));
  seriesOut.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.order ?? 0) - (a.order ?? 0));

  preserveFieldById(prevStories, out, 'xPostUrl');

  const meta = {
    source: {
      stories: {
        url: OPT.storiesUrl,
        pageId: stories.pageId,
        viewId: stories.viewId,
        collectionId: stories.collectionId,
      },
      series: { url: OPT.seriesUrl, pageId: series.pageId, viewId: series.viewId, collectionId: series.collectionId },
    },
    fetchedAt: new Date().toISOString(),
    counts: {
      stories: out.length,
      queriedStories: stories.rows.length,
      series: seriesOut.length,
      episodes: out.filter((s) => s.isEpisode).length,
      
    },
    excluded,
    linkStats,
    categories: [...categoryMeta.values()].sort((a, b) => (a.order ?? 999) - (b.order ?? 999)),
    stories: {
      title: plainText(stories.collection.name),
      properties: describeProperties(stories, STORY_MAP, warn),
    },
    series: {
      title: plainText(series.collection.name),
      properties: describeProperties(series, SERIES_MAP, warn),
    },
    warnings,
  };

  await writeJson(path.join(DATA_DIR, 'stories.json'), out.map(compact));
  await writeJson(path.join(DATA_DIR, 'series.json'), seriesOut.map(compact));
  await writeJson(path.join(DATA_DIR, 'stories.meta.json'), meta, { pretty: true });
  // クライアントが読む小さなファイル (カテゴリの表示順と取得日時。キャッシュ更新用のバージョンにも使う)
  await writeJson(path.join(DATA_DIR, 'story-categories.json'), { fetchedAt: meta.fetchedAt, categories: meta.categories }, { pretty: true });
  // カテゴリの色マップ: 既存の設定は保持し、新しいカテゴリだけ空欄で追加する
  const colorsFile = path.join(DATA_DIR, 'category-colors.json');
  const colors = await readJson(colorsFile, { colors: [] });
  const known = new Set(colors.colors.map((c) => c.category));
  for (const c of meta.categories) if (!known.has(c.name)) colors.colors.push({ category: c.name, color: '' });
  await writeJson(colorsFile, colors, { pretty: true });
  console.log(`\nストーリー ${out.length} 件 / シリーズ ${seriesOut.length} 件 (除外: ${JSON.stringify(excluded)})`);
  console.log(`リンク: ${JSON.stringify(linkStats)} / 警告 ${warnings.length} 件`);
}

/** URL 型・テキスト・リンク装飾のどれでも先頭の http(s) URL を返す */
function firstHttpUrl(props, key) {
  const text = propText(props, key);
  const fromText = text.match(/https?:\/\/\S+/)?.[0]?.replace(/[),。、]+$/u, '') ?? '';
  if (fromText) return fromText;
  const prop = key ? props?.[key] : null;
  if (!Array.isArray(prop)) return '';
  for (const seg of prop) {
    for (const d of seg?.[1] || []) {
      const href = d[0] === 'a' ? d[1] : d[0] === 'lm' ? d[1]?.href : '';
      if (typeof href === 'string' && /^https?:\/\//i.test(href)) return href;
    }
  }
  return '';
}

function xPostUrlOf(props, key, id, warn) {
  const raw = firstHttpUrl(props, key);
  if (!raw) return '';
  const normalized = normalizeXPostUrl(raw);
  if (!normalized) warn(`関連ポスト（X）の形式が不正です (${id}): ${raw}`);
  return normalized;
}

/** 空文字・null・false・空配列のキーを省く (読み込み側の normalize が既定値を補う) */
function compact(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === '' || v === null || v === undefined || v === false) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const inner = compact(v);
      if (Object.keys(inner).length === 0) continue;
      out[k] = inner;
    } else out[k] = v;
  }
  return out;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
