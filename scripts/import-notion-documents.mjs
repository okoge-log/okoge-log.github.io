#!/usr/bin/env node
/**
 * 公開 Notion データベース「資料関係DB」を取得し、静的データとして書き出す。
 * トークン不要・公開ページ専用 (共通処理は scripts/lib/)。
 *
 * 出力:
 *   src/data/documents.json           資料 (1行 = 1資料)。公開範囲が public の画像パスのみ含む
 *   src/data/documents.meta.json      列の扱い・件数・画像の集計
 *   src/data/private/documents.images.json   個人用画像のパス索引 (.gitignore)
 *   docs/manifests/documents.public.json     公開用 R2 へアップロードする画像の一覧 (キーのみ)
 *   image-out/                        (.gitignore) 画像実体・個人用マニフェスト
 *
 * 使い方:
 *   node scripts/import-notion-documents.mjs                  画像は一覧化のみ
 *   node scripts/import-notion-documents.mjs --images sample  代表行だけダウンロード・圧縮して容量を見積もる (--sample 12)
 *   node scripts/import-notion-documents.mjs --images all     全画像をダウンロード・圧縮 (npm run images:documents)
 *   node scripts/import-notion-documents.mjs --images-only    データJSONは更新せず画像の取得・変換だけ行う
 *
 * 方針:
 *   - 数式・ロールアップ列は取り込まず、キャラクターDB側の値から再計算する。
 *   - キャラクターは名前で結合する。「シリーズ」列は(リレーションではなく)テキストで、区分として保持し、シリーズDBに同名があれば結合する。
 *   - タグ列にはキャラクター名・ユニット名が混ざっているため、キャラ/ユニットに振り分けて残りを tags とする。
 *   - 画像は行ページ本文の画像ブロック。雑録は image-visibility.json の publicDbs により公開用。例外は privateImages。
 */

import path from 'node:path';
import {
  createNotionClient,
  mapLimit,
  plainText,
  propDate,
  propMulti,
  propNumber,
  propRelationIds,
  propText,
} from './lib/notion-public.mjs';
import { describeProperties } from './lib/notion-describe.mjs';
import { DATA_DIR, compact, parseArgs, readJson, schemaKey, shortId, writeJson } from './lib/notion-import.mjs';
import { IMAGE_OUT_DIR, collectPageImages, planAndFetchImages, writeImageOutputs, writeImageReport } from './lib/page-images.mjs';

const { option, flag } = parseArgs();
const OPT = {
  url: option('--url', 'https://okoge-p.notion.site/914c1a026e1041d09f2254063b1d7b12?v=4dac528733974702bf4e33e620701a5a'),
  images: option('--images', 'none'),
  sample: Number(option('--sample', '12')),
  pageImages: !flag('--no-page-images'),
  imagesOnly: flag('--images-only'),
};

const MAP = {
  名前: { status: 'migrated', field: 'name', note: 'タイトル列' },
  Order: { status: 'migrated', field: 'order' },
  シリーズ: { status: 'migrated', field: 'category', note: '区分 (テキスト。例: 称号 / LINK / ホワイトデー2022)。シリーズDBに同名があれば seriesIds にも結合' },
  タグ: { status: 'migrated', field: 'tags / characters / units', note: 'キャラ名・ユニット名はそれぞれ characters / units に振り分け、残りを tags に保持' },
  メディア: { status: 'migrated', field: 'media' },
  テキスト: { status: 'migrated', field: 'text', note: '資料内のテキスト (台詞・称号の文言など)' },
  備考: { status: 'migrated', field: 'note' },
  URL: { status: 'migrated', field: 'url', note: '外部リンク (全行空)' },
  初出: { status: 'migrated', field: 'date', note: '(全行空)' },
  画像提供: { status: 'migrated', field: 'imageCredit', note: '画像の提供者 (クレジット)' },
  キャラクター詳細: { status: 'migrated', field: 'characters', note: 'キャラクター名で結合' },
  衣装名: { status: 'migrated', field: 'costumeName', note: 'テキスト (全行空)' },
  関連キャラクター: { status: 'migrated', field: 'relatedCharacters', note: 'multi_select (全行空)' },
  キャラクター: { status: 'derived', field: '-', note: 'ロールアップ。キャラクター詳細から' },
  アイドルNo: { status: 'derived', field: '-', note: 'ロールアップ。キャラクター詳細から' },
  登場キャラクター: { status: 'derived', field: '-', note: 'ロールアップ' },
  ユニット: { status: 'derived', field: 'units', note: 'ロールアップ。キャラクターDBのユニットから算出' },
};

const warnings = [];
const warn = (m) => {
  warnings.push(m);
  console.warn(`警告: ${m}`);
};

async function main() {
  const client = createNotionClient('https://okoge-p.notion.site');
  console.log(`資料関係DB: ${OPT.url}`);
  const db = await client.openDatabase(OPT.url);
  console.log(`  ${plainText(db.collection.name)} / 行数 ${db.rows.length}`);
  const k = (n) => schemaKey(db.schema, n);

  const characters = await readJson(path.join(DATA_DIR, 'characters.json'), []);
  const units = await readJson(path.join(DATA_DIR, 'units.json'), []);
  const series = await readJson(path.join(DATA_DIR, 'series.json'), []);
  if (characters.length === 0) throw new Error('先に npm run import:characters を実行してください');
  const charByShort = new Map(characters.map((c) => [shortId(c.notionId), c]));
  const charNameSet = new Set(characters.map((c) => c.name));
  const unitNameSet = new Set(units.map((u) => u.name));
  const unitsOfChar = new Map(characters.map((c) => [c.name, c.units || []]));
  const seriesByName = new Map(series.map((s) => [s.name.trim(), s.id]));
  const missingChars = new Set();

  const out = db.rows.map((r) => {
    const p = r.properties;
    const chars = [
      ...new Set(
        propRelationIds(p, k('キャラクター詳細'))
          .map((id) => {
            const c = charByShort.get(shortId(id));
            if (!c) missingChars.add(shortId(id));
            return c?.name;
          })
          .filter(Boolean),
      ),
    ];
    const rawTags = propMulti(p, k('タグ'));
    const tagChars = rawTags.filter((t) => charNameSet.has(t));
    const tagUnits = rawTags.filter((t) => unitNameSet.has(t));
    const tags = rawTags.filter((t) => !charNameSet.has(t) && !unitNameSet.has(t));
    const allChars = [...new Set([...chars, ...tagChars])];
    const category = propText(p, k('シリーズ')).trim();
    const seriesId = seriesByName.get(category) || '';
    return {
      id: shortId(r.id),
      name: propText(p, 'title').trim(),
      category,
      seriesIds: seriesId ? [seriesId] : [],
      tags,
      media: propMulti(p, k('メディア')),
      characters: allChars,
      units: [...new Set([...allChars.flatMap((n) => unitsOfChar.get(n) ?? []), ...tagUnits])],
      relatedCharacters: propMulti(p, k('関連キャラクター')),
      costumeName: propText(p, k('衣装名')),
      text: propText(p, k('テキスト')),
      note: propText(p, k('備考')),
      url: propText(p, k('URL')),
      imageCredit: propText(p, k('画像提供')),
      order: propNumber(p, k('Order')),
      date: propDate(p, k('初出'))?.start || '',
      _pageId: r.id,
    };
  });
  if (missingChars.size) warn(`キャラクターDBに無いキャラクター参照: ${[...missingChars].join(', ')}`);

  const imageRows = [];
  if (OPT.pageImages) {
    console.log('行ページ本文の画像を収集中…');
    let done = 0;
    await mapLimit(out, 3, async (row) => {
      imageRows.push({ id: row.id, images: await collectPageImages(client, row._pageId) });
      if (++done % 200 === 0) console.log(`  ${done} / ${out.length}`);
    });
  }
  imageRows.sort((a, b) => a.id.localeCompare(b.id));
  const plan = await planAndFetchImages({ db: 'documents', origin: db.origin, rows: imageRows, mode: OPT.images, sampleRows: OPT.sample });
  await writeImageOutputs({ db: 'documents', plan });
  for (const row of out) {
    row.publicImages = plan.publicImages[row.id] || undefined;
    delete row._pageId;
  }

  const filled = (v) => {
    if (Array.isArray(v)) return v.some((x) => String(x || '').trim());
    if (v && typeof v === 'object') return Object.values(v).some((x) => String(x || '').trim());
    return String(v || '').trim() !== '';
  };
  const before = out.length;
  const kept = out.filter((row) => {
    if (!String(row.name || '').trim()) return false;
    return ['category', 'seriesIds', 'tags', 'media', 'characters', 'units', 'relatedCharacters', 'costumeName', 'text', 'note', 'url', 'imageCredit', 'date', 'publicImages'].some((key) => filled(row[key]));
  });
  const dropped = before - kept.length;
  if (dropped > 0) console.log(`空の行を除外: ${dropped} 件`);
  out.length = 0;
  out.push(...kept);

  out.sort((a, b) => (a.order ?? 99999) - (b.order ?? 99999) || a.category.localeCompare(b.category, 'ja') || a.name.localeCompare(b.name, 'ja'));
  // 画像の枚数・有無は公開データに載せず、個人用の出力先のレポートにだけ書く
  const imageStats = { mode: OPT.images, ...plan.stats, failed: plan.stats.failed.length };
  await writeImageReport({ db: 'documents', plan: { stats: imageStats } });
  const meta = {
    source: { url: OPT.url, pageId: db.pageId, viewId: db.viewId, collectionId: db.collectionId },
    fetchedAt: new Date().toISOString(),
    counts: { documents: out.length },
    documents: { title: plainText(db.collection.name), properties: describeProperties(db, MAP, warn) },
    warnings,
  };
  if (OPT.imagesOnly) {
    console.log(`\n画像のみ処理しました (レポート: ${path.join(IMAGE_OUT_DIR, 'report.documents.json')})`);
    return;
  }
  await writeJson(path.join(DATA_DIR, 'documents.json'), out.map(compact));
  await writeJson(path.join(DATA_DIR, 'documents.meta.json'), meta, { pretty: true });
  console.log(`\n資料 ${out.length} 件`);
  console.log(`画像の集計は ${path.join(IMAGE_OUT_DIR, 'report.documents.json')} (公開データには含めません) / 警告 ${warnings.length} 件`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
