#!/usr/bin/env node
/**
 * 公開 Notion データベース「衣装＆立ち絵DB」「衣装種類DB」を取得し、静的データとして書き出す。
 * トークン不要・公開ページ専用 (共通処理は scripts/lib/)。2つのDBは相互にリレーションで繋がるため1回の実行で両方を取り込む。
 *
 * 出力:
 *   src/data/costumes.json            衣装＆立ち絵 (1行 = 1キャラ×1衣装×1表示種別)。公開範囲が public の画像パスのみ含む
 *   src/data/costume-types.json       衣装種類
 *   src/data/costumes.meta.json       列の扱い・件数・画像の集計
 *   src/data/costume-sort-options.json 並び順 (src/lib/costume-sort.ts) が使う選択肢の定義順 (メディア・タグ・通常/アナザー・表示種別)
 *   src/data/private/*.images.json    個人用画像のパス索引 (.gitignore。公開サイト・リポジトリに入れない)
 *   docs/manifests/*.public.json      公開用 R2 へアップロードする画像の一覧 (キーのみ)
 *   image-out/                        (.gitignore) 画像実体・個人用マニフェスト
 *
 * 使い方:
 *   node scripts/import-notion-costumes.mjs                  画像は一覧化のみ (ダウンロードしない)
 *   node scripts/import-notion-costumes.mjs --images sample  代表行だけダウンロード・圧縮して容量を見積もる (--sample 12)
 *   node scripts/import-notion-costumes.mjs --images all     全画像をダウンロード・圧縮 (大容量・長時間)
 *   node scripts/import-notion-costumes.mjs --images-only   データJSONは更新せず画像の取得・変換だけ行う (npm run images:costumes)
 *   node scripts/import-notion-costumes.mjs --sort-options-only 並び順の選択肢 (src/data/costume-sort-options.json) だけ更新する
 *   node scripts/import-notion-costumes.mjs --no-page-images 本文の画像ブロックを調べない (画像の取得ができなくなるので通常は使わない)
 *
 * 方針:
 *   - 数式・ロールアップ列は取り込まず、衣装種類・キャラクター・シリーズ側の値から表示側 (または本スクリプト) で再計算する。
 *   - キャラクターは名前、その他のリレーションは短いID (Notion ページIDの末尾12桁) で保持する。
 *   - 画像は行ページ本文の画像ブロック (Notion 内の添付)。公開範囲は src/data/image-visibility.json (既定: 個人用)。
 */

import path from 'node:path';
import {
  createNotionClient,
  mapLimit,
  plainText,
  propChecked,
  propDate,
  propMulti,
  propNumber,
  propRelationIds,
  propRich,
  propText,
} from './lib/notion-public.mjs';
import { DATA_DIR, compact, describeProperties, parseArgs, readJson, schemaKey, shortId, writeJson } from './lib/notion-import.mjs';
import { keepManual } from './lib/manual-records.mjs';
import {
  IMAGE_OUT_DIR,
  collectPageImages,
  planAndFetchImages,
  readPublicImagesMap,
  writeImageOutputs,
  writeImageReport,
} from './lib/page-images.mjs';

const { option, flag } = parseArgs();
const OPT = {
  costumesUrl: option('--costumes-url', 'https://okoge-p.notion.site/117b9ca6362c4629b38c5a74477c603a?v=ae676aa6b29f4c268754b04058dcfed0'),
  typesUrl: option('--types-url', 'https://okoge-p.notion.site/1cbb0b837a5b808f9fd0df74ff49a3fb?v=1cbb0b837a5b81c08799000c166f8eec'),
  images: option('--images', 'none'),
  sample: Number(option('--sample', '12')),
  pageImages: !flag('--no-page-images'),
  imagesOnly: flag('--images-only'),
  sortOptionsOnly: flag('--sort-options-only'),
};

const COSTUME_MAP = {
  名前: { status: 'migrated', field: 'name', note: 'タイトル列 (例: 「衣装名　立ち絵　キャラ名」)' },
  メディア: { status: 'migrated', field: 'media' },
  ストーリー専用: { status: 'migrated', field: 'storyOnly', note: 'ストーリー専用の立ち絵' },
  画像提供: { status: 'migrated', field: 'imageCredit', note: '画像の提供者 (クレジット)' },
  衣装詳細: { status: 'migrated', field: 'typeId', note: '衣装種類DBへのリレーション (短ID)' },
  キャラクター詳細: { status: 'migrated', field: 'character', note: 'キャラクター名で結合' },
  関連キャラクター詳細: { status: 'migrated', field: 'relatedCharacters', note: '劇中劇などの関連キャラ' },
  シリーズ詳細: { status: 'migrated', field: 'seriesIds', note: 'シリーズDBへのリレーション (短ID)' },
  '関連フォト&カード詳細': { status: 'migrated', field: 'cardIds', note: 'フォト&カードDB移植時の結合用 (短ID)' },
  表示種別: { status: 'migrated', field: 'kinds', note: '立ち絵 / SDキャラ など' },
  'Wiki URL': { status: 'migrated', field: 'wikiUrl' },
  order: { status: 'migrated', field: 'order' },
  '通常 / アナザー': { status: 'migrated', field: 'variant' },
  'フォト名（手動設定）': { status: 'migrated', field: 'photoName' },
  備考: { status: 'migrated', field: 'note' },
  '劇中劇 役名': { status: 'migrated', field: 'role' },
  '初出（手動入力）': { status: 'migrated', field: 'date', note: '空ならシリーズの初出日で補う (派生)' },
  編集作業済み: { status: 'ignored', field: '-', note: '入力作業の状態管理用 (全行 Yes)' },
  衣装タグ: { status: 'derived', field: 'tags', note: 'ロールアップ。衣装種類の「タグ」から表示側で取得' },
  衣装名: { status: 'derived', field: '-', note: 'ロールアップ。衣装種類の名前' },
  衣装説明: { status: 'derived', field: '-', note: 'ロールアップ。衣装種類の「説明テキスト」' },
  'order（衣装）': { status: 'derived', field: '-', note: 'ロールアップ。衣装種類の order' },
  アイドル衣装: { status: 'ignored', field: '-', note: 'ロールアップ (衣装種類の判定)' },
  キャラクター: { status: 'derived', field: '-', note: 'ロールアップ。キャラクター詳細から' },
  キャラクターNo: { status: 'derived', field: '-', note: 'ロールアップ。キャラクター詳細から' },
  着用キャラクター: { status: 'derived', field: '-', note: 'ロールアップ (キャラクターアイコン)。サムネイル共通ヘルパーで代替' },
  関連キャラクター: { status: 'derived', field: '-', note: 'ロールアップ。関連キャラクター詳細から' },
  関連キャラクターアイコン: { status: 'derived', field: '-', note: 'ロールアップ。サムネイル共通ヘルパーで代替' },
  ユニット: { status: 'derived', field: 'units', note: 'ロールアップ。キャラクターDBのユニットから算出' },
  ユニット詳細: { status: 'derived', field: '-', note: 'ロールアップ' },
  'シリーズ名（検索用）': { status: 'derived', field: '-', note: 'ロールアップ。シリーズ詳細から' },
  '初出（シリーズ）': { status: 'derived', field: 'date', note: 'ロールアップ。シリーズの初出日 (最も早いもの)' },
};

const TYPE_MAP = {
  名前: { status: 'migrated', field: 'name', note: 'タイトル列' },
  概要: { status: 'migrated', field: 'summary' },
  説明テキスト: { status: 'migrated', field: 'description', note: '衣装の公式説明文' },
  補足: { status: 'migrated', field: 'note' },
  メディア: { status: 'migrated', field: 'media' },
  タグ: { status: 'migrated', field: 'tags' },
  ゲーム限定衣装: { status: 'migrated', field: 'gameLimited' },
  関連シリーズ詳細: { status: 'migrated', field: 'seriesIds', note: '短ID' },
  関連衣装詳細: { status: 'migrated', field: 'relatedTypeIds', note: '関連する衣装種類 (短ID)' },
  キャラクター詳細: { status: 'migrated', field: 'characters', note: 'キャラクター名で結合' },
  'Wiki URL': { status: 'migrated', field: 'wikiUrl' },
  order: { status: 'migrated', field: 'order' },
  '初出（手動入力）': { status: 'migrated', field: 'date', note: '空ならシリーズの初出日で補う (派生)' },
  '初出（シリーズ）': { status: 'derived', field: 'date', note: 'ロールアップ。関連シリーズの初出日 (最も早いもの)' },
  関連キャラクター: { status: 'derived', field: '-', note: 'ロールアップ。キャラクター詳細から' },
  関連キャラクターアイコン: { status: 'derived', field: '-', note: 'ロールアップ。サムネイル共通ヘルパーで代替' },
  キャラクターNo: { status: 'derived', field: '-', note: 'ロールアップ' },
  'シリーズ名（検索用）': { status: 'derived', field: '-', note: 'ロールアップ' },
  'キャラクター（入力用）': { status: 'ignored', field: '-', note: '入力用の予備列 (全行空)' },
};

/** Notion の選択肢の定義順 (選択・複数選択列は、ビューのソートでもこの順に並ぶ) */
const optionNames = (schema, key) => (schema[key]?.options ?? []).map((o) => o.value);

const warnings = [];
const warn = (m) => {
  warnings.push(m);
  console.warn(`警告: ${m}`);
};

async function main() {
  const client = createNotionClient('https://okoge-p.notion.site');
  console.log(`衣装＆立ち絵DB: ${OPT.costumesUrl}`);
  const costumes = await client.openDatabase(OPT.costumesUrl);
  console.log(`  ${plainText(costumes.collection.name)} / 行数 ${costumes.rows.length}`);
  console.log(`衣装種類DB: ${OPT.typesUrl}`);
  const types = await client.openDatabase(OPT.typesUrl);
  console.log(`  ${plainText(types.collection.name)} / 行数 ${types.rows.length}`);

  const ck = (n) => schemaKey(costumes.schema, n);
  const tk = (n) => schemaKey(types.schema, n);

  const sortOptions = {
    media: optionNames(costumes.schema, ck('メディア')),
    tags: optionNames(types.schema, tk('タグ')),
    variant: optionNames(costumes.schema, ck('通常 / アナザー')),
    kinds: optionNames(costumes.schema, ck('表示種別')),
  };
  await writeJson(path.join(DATA_DIR, 'costume-sort-options.json'), sortOptions, { pretty: true });
  if (OPT.sortOptionsOnly) {
    console.log('並び順の選択肢のみ更新しました (src/data/costume-sort-options.json)');
    return;
  }

  const characters = await readJson(path.join(DATA_DIR, 'characters.json'), []);
  const series = await readJson(path.join(DATA_DIR, 'series.json'), []);
  if (characters.length === 0 || series.length === 0) throw new Error('先に npm run import:characters / import:stories を実行してください');
  const charByShort = new Map(characters.map((c) => [shortId(c.notionId), c]));
  const seriesDate = new Map(series.map((s) => [s.id, s.date || '']));
  const seriesName = new Map(series.map((s) => [s.id, s.name]));
  const namesOf = (ids) => ids.map((id) => seriesName.get(id)).filter(Boolean);
  const unitsOfChar = new Map(characters.map((c) => [c.name, c.units || []]));
  const missingChars = new Set();
  const charNames = (props, key) =>
    [
      ...new Set(
        propRelationIds(props, key)
          .map((id) => {
            const c = charByShort.get(shortId(id));
            if (!c) missingChars.add(shortId(id));
            return c?.name;
          })
          .filter(Boolean),
      ),
    ];
  const earliest = (ids) => ids.map((id) => seriesDate.get(id)).filter(Boolean).sort()[0] || '';
  const seriesIdsOf = (props, key) => propRelationIds(props, key).map(shortId).filter((id) => seriesDate.has(id));

  /* --- 衣装種類 --- */
  const typeOut = types.rows.map((r) => {
    const p = r.properties;
    const seriesIds = seriesIdsOf(p, tk('関連シリーズ詳細'));
    return {
      id: shortId(r.id),
      name: propText(p, 'title'),
      summary: propText(p, tk('概要')),
      description: propRich(p, tk('説明テキスト')),
      note: propRich(p, tk('補足')),
      media: propMulti(p, tk('メディア')),
      tags: propMulti(p, tk('タグ')),
      gameLimited: propChecked(p, tk('ゲーム限定衣装')),
      seriesIds,
      seriesNames: namesOf(seriesIds),
      relatedTypeIds: propRelationIds(p, tk('関連衣装詳細')).map(shortId),
      characters: charNames(p, tk('キャラクター詳細')),
      wikiUrl: propText(p, tk('Wiki URL')),
      order: propNumber(p, tk('order')),
      date: propDate(p, tk('初出（手動入力）'))?.start || earliest(seriesIds),
    };
  });
  const typeIds = new Set(typeOut.map((t) => t.id));
  for (const t of typeOut) t.relatedTypeIds = t.relatedTypeIds.filter((id) => typeIds.has(id) && id !== t.id);

  /* --- 衣装＆立ち絵 --- */
  const rowOut = costumes.rows.map((r) => {
    const p = r.properties;
    const seriesIds = seriesIdsOf(p, ck('シリーズ詳細'));
    const chars = charNames(p, ck('キャラクター詳細'));
    const typeId = propRelationIds(p, ck('衣装詳細')).map(shortId)[0] || '';
    if (typeId && !typeIds.has(typeId)) warn(`衣装種類が見つかりません: ${typeId} (${propText(p, 'title')})`);
    return {
      id: shortId(r.id),
      name: propText(p, 'title'),
      typeId: typeIds.has(typeId) ? typeId : '',
      character: chars[0] || '',
      relatedCharacters: charNames(p, ck('関連キャラクター詳細')),
      units: [...new Set(chars.flatMap((n) => unitsOfChar.get(n) ?? []))],
      seriesIds,
      seriesNames: namesOf(seriesIds),
      cardIds: propRelationIds(p, ck('関連フォト&カード詳細')).map(shortId),
      media: propMulti(p, ck('メディア')),
      kinds: propMulti(p, ck('表示種別')),
      variant: propText(p, ck('通常 / アナザー')),
      storyOnly: propChecked(p, ck('ストーリー専用')),
      role: propText(p, ck('劇中劇 役名')),
      photoName: propText(p, ck('フォト名（手動設定）')),
      note: propText(p, ck('備考')),
      imageCredit: propText(p, ck('画像提供')),
      wikiUrl: propText(p, ck('Wiki URL')),
      order: propNumber(p, ck('order')),
      date: propDate(p, ck('初出（手動入力）'))?.start || earliest(seriesIds),
      _pageId: r.id,
    };
  });
  if (missingChars.size) warn(`キャラクターDBに無いキャラクター参照: ${[...missingChars].join(', ')}`);

  /* --- 本文の画像 --- */
  const imageRows = { costumes: [], 'costume-types': [] };
  if (OPT.pageImages) {
    console.log('行ページ本文の画像を収集中…');
    let done = 0;
    const tick = () => {
      if (++done % 200 === 0) console.log(`  ${done} / ${rowOut.length + types.rows.length}`);
    };
    await mapLimit(rowOut, 8, async (row) => {
      imageRows.costumes.push({ id: row.id, images: await collectPageImages(client, row._pageId) });
      tick();
    });
    await mapLimit(types.rows, 8, async (r) => {
      imageRows['costume-types'].push({ id: shortId(r.id), images: await collectPageImages(client, r.id) });
      tick();
    });
  }
  for (const k of Object.keys(imageRows)) imageRows[k].sort((a, b) => a.id.localeCompare(b.id));

  const plans = {};
  if (OPT.pageImages) {
    for (const [db, rows] of Object.entries(imageRows)) {
      plans[db] = await planAndFetchImages({
        db,
        origin: costumes.origin,
        rows,
        mode: OPT.images,
        sampleRows: OPT.sample,
      });
      await writeImageOutputs({ db, plan: plans[db] });
    }
  } else {
    // --no-page-images 時は既存マニフェストから公開画像リンクを復元し、既存の画像索引・マニフェストを上書きしない
    for (const db of Object.keys(imageRows)) {
      const publicImages = await readPublicImagesMap(db);
      plans[db] = {
        publicImages,
        privateImages: {},
        manifest: { public: [], private: [] },
        stats: { rows: 0, images: 0, public: 0, private: 0, fetched: 0, failed: [], preservedFromManifest: true },
      };
    }
  }
  const attach = (list, db) => {
    const plan = plans[db];
    for (const row of list) {
      const pub = plan.publicImages[row.id];
      row.publicImages = pub && Object.keys(pub).length > 0 ? pub : undefined;
      delete row._pageId;
    }
  };
  attach(rowOut, 'costumes');
  attach(typeOut, 'costume-types');

  /* 並び順 (データ上の並び): 衣装種類は order → 名前、立ち絵は初出の新しい順 → order。一覧ページの標準の並びは src/lib/costume-sort.ts */
  rowOut.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'ja'));
  typeOut.sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999) || a.name.localeCompare(b.name, 'ja'));

  // 画像の枚数・有無は公開データに載せず、個人用の出力先のレポートにだけ書く
  const imageStats = Object.fromEntries(
    Object.entries(plans).map(([db, p]) => [db, { mode: OPT.images, ...p.stats, failed: p.stats.failed.length }]),
  );
  for (const [db, st] of Object.entries(imageStats)) await writeImageReport({ db, plan: { stats: st } });
  const meta = {
    source: {
      costumes: { url: OPT.costumesUrl, pageId: costumes.pageId, viewId: costumes.viewId, collectionId: costumes.collectionId },
      types: { url: OPT.typesUrl, pageId: types.pageId, viewId: types.viewId, collectionId: types.collectionId },
    },
    fetchedAt: new Date().toISOString(),
    counts: { costumes: rowOut.length, types: typeOut.length },
    costumes: { title: plainText(costumes.collection.name), properties: describeProperties(costumes, COSTUME_MAP, warn) },
    types: { title: plainText(types.collection.name), properties: describeProperties(types, TYPE_MAP, warn) },
    warnings,
  };

  if (OPT.imagesOnly) {
    console.log(`\n画像のみ処理しました (レポート: ${path.join(IMAGE_OUT_DIR, 'report.costumes.json')} ほか)`);
    return;
  }
  await keepManual({ costumes: rowOut, costumeTypes: typeOut });
  await writeJson(path.join(DATA_DIR, 'costumes.json'), rowOut.map(compact));
  await writeJson(path.join(DATA_DIR, 'costume-types.json'), typeOut.map(compact));
  await writeJson(path.join(DATA_DIR, 'costumes.meta.json'), meta, { pretty: true });
  console.log(`\n衣装＆立ち絵 ${rowOut.length} 件 / 衣装種類 ${typeOut.length} 件`);
  console.log(`画像の集計は ${IMAGE_OUT_DIR}/report.*.json (公開データには含めません) / 警告 ${warnings.length} 件`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
