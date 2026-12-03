#!/usr/bin/env node
/**
 * 公開 Notion データベース「フォト&カードDB」を取得し、静的データとして書き出す。
 * トークン不要・公開ページ専用 (共通処理は scripts/lib/)。
 *
 * 出力:
 *   src/data/cards.json            カード (1行 = 1枚)。画像のパスは一切含めない (カード画像は常に個人用)
 *   src/data/cards.meta.json       列の扱い・件数・画像の集計
 *   src/data/private/cards.images.json  個人用画像のパス索引 (.gitignore)
 *   docs/manifests/cards.public.json    常に空 (カード画像に公開用はない)
 *   image-out/                     (.gitignore) 画像実体・個人用マニフェスト
 *
 * 使い方:
 *   node scripts/import-notion-cards.mjs                  画像の枚数は行ページ本文から数える (約8,000リクエスト)
 *   node scripts/import-notion-cards.mjs --no-page-images 画像の枚数は前回の cards.json から引き継ぐ (高速)
 *   node scripts/import-notion-cards.mjs --images sample  代表行だけダウンロード・圧縮して容量を見積もる (--sample 12)
 *   node scripts/import-notion-cards.mjs --images all     全画像をダウンロード・圧縮 (npm run images:cards)
 *   node scripts/import-notion-cards.mjs --images-only    データJSONは更新せず画像の取得・変換だけ行う
 *
 * 方針:
 *   - 数式・ロールアップ列は取り込まない。キャラクター・ユニット・初出日などは、リレーション先 (キャラクターDB・シリーズDB) の値から再計算する。
 *   - リレーションは Notion レコードの短ID (末尾12桁) で保持する。キャラクターだけは表示用に名前で持つ。
 *   - カード画像は常に個人用 (forcePrivate)。image-visibility.json の設定でも公開にはできない。
 */

import path from 'node:path';
import {
  createNotionClient,
  mapLimit,
  plainText,
  propDate,
  propMulti,
  propRelationIds,
  propText,
} from './lib/notion-public.mjs';
import { DATA_DIR, compact, describeProperties, parseArgs, readJson, schemaKey, shortId, writeJson } from './lib/notion-import.mjs';
import { collectPageImages, planAndFetchImages, writeImageOutputs } from './lib/page-images.mjs';

const { option, flag } = parseArgs();
const OPT = {
  url: option('--url', 'https://okoge-p.notion.site/70df810a7cb34aae81a26299fa787c84?v=7c3921c1f1d84807acb62adbfbdd102b'),
  images: option('--images', 'none'),
  sample: Number(option('--sample', '12')),
  pageImages: !flag('--no-page-images'),
  imagesOnly: flag('--images-only'),
};

const MAP = {
  名前: { status: 'migrated', field: 'name', note: 'タイトル列 (例: 【企む狐の眼差し】蒼井 享介)' },
  レアリティ: { status: 'migrated', field: 'rarity', note: 'select (N / N+ / R / R+ / SR / SR+ / SSR / SSR+ / EX / CP)' },
  メディア: { status: 'migrated', field: 'media', note: 'select (モバエム / エムステ / サイスタ / ツアマス)' },
  テキスト: { status: 'migrated', field: 'text', note: 'カードのテキスト (台詞・説明)' },
  備考: { status: 'migrated', field: 'note' },
  'Wiki URL': { status: 'migrated', field: 'wikiUrl', note: '外部リンク (非公式Wiki)。第三者サイト' },
  キャラクター詳細: { status: 'migrated', field: 'characters', note: 'リレーション → キャラクターDB。キャラクター名で保持' },
  メインキャラクター詳細: { status: 'migrated', field: 'mainCharacters', note: 'リレーション → キャラクターDB。キャラクター名で保持' },
  シリーズ詳細: { status: 'migrated', field: 'seriesIds / seriesNames', note: 'リレーション → シリーズDB (イベント・ガシャ単位)。短IDで保持し、表示用に名前も付与' },
  衣装詳細: { status: 'migrated', field: 'costumeTypeIds', note: 'リレーション → 衣装種類DB (短ID)。衣装＆立ち絵DBではなく衣装種類DBを指す' },
  '関連フォト&カードDB詳細': { status: 'migrated', field: 'relatedIds', note: '自己リレーション (関連カード。短ID)' },
  関連キャラクター: { status: 'migrated', field: 'relatedCharacters', note: 'multi_select' },
  '衣装名（手入力）': { status: 'migrated', field: 'costumeName', note: '手入力の衣装名 (数式「衣装名」は無視)' },
  '初出（手動入力）': { status: 'migrated', field: 'date', note: '手動入力の初出日。無ければシリーズDBの最古の日付から再計算' },
  '劇中劇 役名': { status: 'migrated', field: 'role', note: '劇中劇カードの役名' },
  劇中劇場面: { status: 'migrated', field: 'playScene', note: 'checkbox (劇中劇の場面カードか)' },
  ツアマスカード種別: { status: 'migrated', field: 'tourType', note: 'select (コスチューム / アクセサリー / サポート / SPアピール)' },
  ツアマスカード識別番号1: { status: 'migrated', field: 'tourNo1', note: 'ツアマスのカード識別番号の素の値' },
  ツアマスカード識別番号2: { status: 'migrated', field: 'tourNo2', note: 'ツアマスのカード識別番号の素の値' },
  データ更新済み: { status: 'ignored', field: '-', note: '運用用チェックボックス (Notion 内の作業管理)' },
  画像設定済み: { status: 'ignored', field: '-', note: '運用用チェックボックス (画像を貼り終えたか)。画像の有無・枚数は行ページ本文から再計算 (Yes の行数 = 画像のある行数に一致)' },
  キャラクター: { status: 'derived', field: '-', note: 'ロールアップ。キャラクター詳細から' },
  キャラクターNo: { status: 'derived', field: '-', note: 'ロールアップ' },
  登場キャラクター: { status: 'derived', field: '-', note: 'ロールアップ' },
  メインキャラクター: { status: 'derived', field: '-', note: 'ロールアップ' },
  メインキャラクターNo: { status: 'derived', field: '-', note: 'ロールアップ' },
  ユニット: { status: 'derived', field: 'units', note: 'ロールアップ。キャラクターDBのユニットから算出' },
  メインユニット: { status: 'derived', field: '-', note: 'ロールアップ' },
  アイドル衣装: { status: 'derived', field: '-', note: 'ロールアップ' },
  衣装タグ: { status: 'derived', field: '-', note: 'ロールアップ' },
  シリーズ名: { status: 'derived', field: 'seriesNames', note: '数式。シリーズDBから再計算' },
  '初出（シリーズ）': { status: 'derived', field: 'date', note: 'ロールアップ。シリーズDBの日付から再計算' },
  'シリーズ名（検索用）': { status: 'derived', field: '-', note: 'ロールアップ' },
};

const warnings = [];
const warn = (m) => {
  warnings.push(m);
  console.warn(`警告: ${m}`);
};

async function main() {
  const client = createNotionClient('https://okoge-p.notion.site');
  console.log(`フォト&カードDB: ${OPT.url}`);
  const db = await client.openDatabase(OPT.url);
  console.log(`  ${plainText(db.collection.name)} / 行数 ${db.rows.length}`);
  const k = (n) => schemaKey(db.schema, n);

  const characters = await readJson(path.join(DATA_DIR, 'characters.json'), []);
  const series = await readJson(path.join(DATA_DIR, 'series.json'), []);
  const previous = await readJson(path.join(DATA_DIR, 'cards.json'), []);
  if (characters.length === 0) throw new Error('先に npm run import:characters を実行してください');
  const charByShort = new Map(characters.map((c) => [shortId(c.notionId), c]));
  const unitsOfChar = new Map(characters.map((c) => [c.name, c.units || []]));
  const seriesById = new Map(series.map((s) => [s.id, s]));
  const costumes = await readJson(path.join(DATA_DIR, 'costumes.json'), []);
  const costumeTypes = await readJson(path.join(DATA_DIR, 'costume-types.json'), []);
  const typeIdSet = new Set(costumeTypes.map((t) => t.id));
  const costumesOfCard = new Map();
  for (const c of costumes) for (const cardId of c.cardIds || []) costumesOfCard.set(cardId, [...(costumesOfCard.get(cardId) ?? []), c.id]);
  const missingTypes = new Set();
  const prevCount = new Map(previous.map((c) => [c.id, c.imageCount || 0]));
  const missingChars = new Set();
  const missingSeries = new Set();

  const charNames = (p, key) => [
    ...new Set(
      propRelationIds(p, key)
        .map((id) => {
          const c = charByShort.get(shortId(id));
          if (!c) missingChars.add(shortId(id));
          return c?.name;
        })
        .filter(Boolean),
    ),
  ];

  const out = db.rows.map((r, index) => {
    const p = r.properties;
    const allChars = charNames(p, k('キャラクター詳細'));
    const main = charNames(p, k('メインキャラクター詳細'));
    const seriesIds = [...new Set(propRelationIds(p, k('シリーズ詳細')).map(shortId))].filter((id) => {
      if (seriesById.has(id)) return true;
      missingSeries.add(id);
      return false;
    });
    const seriesDates = seriesIds.map((id) => seriesById.get(id).date).filter(Boolean).sort();
    const characters = [...new Set([...main, ...allChars])];
    const tourNo = (n) => propText(p, k(`ツアマスカード識別番号${n}`));
    return {
      id: shortId(r.id),
      name: propText(p, 'title').trim(),
      rarity: propText(p, k('レアリティ')),
      media: propText(p, k('メディア')),
      seriesIds,
      seriesNames: seriesIds.map((id) => seriesById.get(id).name),
      characters,
      mainCharacters: main,
      units: [...new Set(characters.flatMap((n) => unitsOfChar.get(n) ?? []))],
      relatedCharacters: propMulti(p, k('関連キャラクター')),
      costumeTypeIds: [...new Set(propRelationIds(p, k('衣装詳細')).map(shortId))].filter((id) => {
        if (typeIdSet.size === 0 || typeIdSet.has(id)) return true;
        missingTypes.add(id);
        return false;
      }),
      costumeIds: costumesOfCard.get(shortId(r.id)) ?? [],
      relatedIds: [...new Set(propRelationIds(p, k('関連フォト&カードDB詳細')).map(shortId))],
      costumeName: propText(p, k('衣装名（手入力）')),
      role: propText(p, k('劇中劇 役名')),
      playScene: p[k('劇中劇場面')]?.[0]?.[0] === 'Yes',
      tourType: propText(p, k('ツアマスカード種別')),
      tourNo1: tourNo(1),
      tourNo2: tourNo(2),
      text: propText(p, k('テキスト')),
      note: propText(p, k('備考')),
      wikiUrl: propText(p, k('Wiki URL')),
      date: propDate(p, k('初出（手動入力）'))?.start || seriesDates[0] || '',
      order: index,
      _pageId: r.id,
    };
  });
  if (missingChars.size) warn(`キャラクターDBに無いキャラクター参照: ${[...missingChars].join(', ')}`);
  if (missingTypes.size) warn(`衣装種類DBに無い衣装種類参照 (${missingTypes.size} 件)`);
  if (missingSeries.size) warn(`シリーズDBに無いシリーズ参照 (${missingSeries.size} 件): ${[...missingSeries].slice(0, 10).join(', ')}…`);

  const imageRows = [];
  if (OPT.pageImages) {
    console.log('行ページ本文の画像を収集中… (カードは約8,000件のため時間がかかります)');
    let done = 0;
    await mapLimit(out, 8, async (row) => {
      imageRows.push({ id: row.id, images: await collectPageImages(client, row._pageId) });
      if (++done % 500 === 0) console.log(`  ${done} / ${out.length}`);
    });
  } else if (OPT.images !== 'none') {
    throw new Error('--images を使うときは --no-page-images を付けないでください (画像の一覧が必要です)');
  }
  imageRows.sort((a, b) => a.id.localeCompare(b.id));
  const plan = OPT.pageImages
    ? await planAndFetchImages({ db: 'cards', origin: db.origin, rows: imageRows, mode: OPT.images, sampleRows: OPT.sample, forcePrivate: true })
    : { stats: { ...(await readJson(path.join(DATA_DIR, 'cards.meta.json'), {})).images, failed: [] } };
  if (OPT.pageImages) await writeImageOutputs({ db: 'cards', plan });
  const counts = new Map(imageRows.map((r) => [r.id, r.images.length]));
  for (const row of out) {
    row.imageCount = OPT.pageImages ? counts.get(row.id) || 0 : prevCount.get(row.id) || 0;
    delete row._pageId;
  }

  const imageStats = { ...plan.stats, failed: plan.stats.failed.length };
  const meta = {
    source: { url: OPT.url, pageId: db.pageId, viewId: db.viewId, collectionId: db.collectionId },
    fetchedAt: new Date().toISOString(),
    counts: {
      cards: out.length,
      withSeries: out.filter((c) => c.seriesIds.length > 0).length,
      withCostumeType: out.filter((c) => c.costumeTypeIds.length > 0).length,
      withCostume: out.filter((c) => c.costumeIds.length > 0).length,
      withImages: out.filter((c) => c.imageCount > 0).length,
    },
    images: OPT.pageImages ? { mode: OPT.images, ...imageStats } : { ...plan.stats, note: '--no-page-images のため前回の集計を引き継ぎ' },
    cards: { title: plainText(db.collection.name), properties: describeProperties(db, MAP, warn) },
    warnings,
  };
  if (OPT.imagesOnly) {
    console.log(`\n画像のみ処理しました: ${JSON.stringify(imageStats)}`);
    return;
  }
  await writeJson(path.join(DATA_DIR, 'cards.json'), out.map(compact));
  await writeJson(path.join(DATA_DIR, 'cards.meta.json'), meta, { pretty: true });
  console.log(`\nカード ${out.length} 件 (シリーズあり ${meta.counts.withSeries} / 衣装種類あり ${meta.counts.withCostumeType} / 立ち絵あり ${meta.counts.withCostume} / 画像あり ${meta.counts.withImages})`);
  console.log(`画像: ${JSON.stringify(imageStats)} / 警告 ${warnings.length} 件`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
