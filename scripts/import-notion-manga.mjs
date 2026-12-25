#!/usr/bin/env node
/**
 * 公開 Notion データベース「漫画DB」「漫画作者DB」を取得し、静的データとして書き出す。
 * トークン不要・公開ページ専用 (共通処理は scripts/lib/)。
 *
 * 出力:
 *   src/data/manga.json / manga.meta.json                漫画 (1行 = 1話・1作品)
 *   src/data/manga-authors.json / manga-authors.meta.json 漫画作者
 *   src/data/private/manga.images.json                    個人用画像のパス索引 (.gitignore)
 *   個人用アカウントの本文画像は npm run images:manga:notion。このスクリプトは公開 Notion 向け
 *   docs/manifests/manga.public.json                      常に空 (漫画の画像に公開用はない)
 *
 * 使い方:
 *   node scripts/import-notion-manga.mjs                       公開ビューだけから取り込む
 *   node scripts/import-notion-manga.mjs --csv "<漫画DBのCSV>"  CSV(Notion の「書き出し」)で補完する (下記)
 *   node scripts/import-notion-manga.mjs --no-page-images      行ページ本文の画像の収集を省略する
 *   node scripts/import-notion-manga.mjs --images sample|all   公開 Notion の本文画像だけ (個人用アカウントの画像は取らない)
 *
 * CSV 補完 (--csv):
 *   公開ビューは Notion の公開キャッシュで、CSV 書き出しより古いことがある (2026-12 時点の実測: 漫画DBは
 *   ポプマスまんが等 47 行と「場面」列が公開ビューに無い)。--csv を渡すと、
 *     - 公開ビューに無い行 (名前の一致で判定。同名は出現順) を CSV から追加する (ID は名前から作る `x` + 11桁。Notion の ID ではない)
 *     - 公開ビューに無い列 (場面・関連キャラクター) を全行に補う
 *   リレーションは CSV の「…詳細」列に含まれる Notion ページURLのIDで結合する。
 *
 * 方針:
 *   - 数式・ロールアップ列は取り込まず、キャラクター・ユニット・シリーズ・作者のリレーション先から再計算する。
 *   - 漫画の画像は常に個人用 (forcePrivate)。公開用の指定はできない。
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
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
  mangaUrl: option('--manga-url', 'https://okoge-p.notion.site/4b0d995af9f24b8bb35ad5e2f72a82ad?v=b2b2cb88e47a4aed832b3e5a0f367d57'),
  authorsUrl: option('--authors-url', 'https://okoge-p.notion.site/b879d0c721c94f4d80fd4847bd548027?v=87990f0423ad42fa97966571ebc16530'),
  csv: option('--csv', ''),
  images: option('--images', 'none'),
  sample: Number(option('--sample', '12')),
  pageImages: !flag('--no-page-images'),
  imagesOnly: flag('--images-only'),
};

const MANGA_MAP = {
  名前: { status: 'migrated', field: 'name', note: 'タイトル列 (例: 「握野 英雄　「こえー!じゃなくてかっけー!がイイ!」」)' },
  アーカイブURL: { status: 'migrated', field: 'archiveUrl', note: '外部リンク (ほぼ asobistory.asobistore.jp 等の第三者サイト)' },
  メディア: { status: 'migrated', field: 'media', note: 'multi_select (モバエム / サイスタ / ポプマス)' },
  タグ: { status: 'migrated', field: 'tags', note: 'multi_select (漫画 / 雑誌P / 親族・関係者 など)' },
  テキスト: { status: 'migrated', field: 'text', note: 'あらすじ' },
  備考: { status: 'migrated', field: 'note' },
  order: { status: 'migrated', field: 'order', note: '元DBの並び' },
  '初出（手動入力）': { status: 'migrated', field: 'date', note: '手動入力の初出日。無ければシリーズDBの最古の日付から再計算' },
  キャラクター詳細: { status: 'migrated', field: 'characters', note: 'リレーション → キャラクターDB (名前で保持)' },
  メインキャラクター詳細: { status: 'migrated', field: 'mainCharacters', note: 'リレーション → キャラクターDB (名前で保持)' },
  担当作家詳細: { status: 'migrated', field: 'authorIds / authorNames', note: 'リレーション → 漫画作者DB (短ID)' },
  シリーズ詳細: { status: 'migrated', field: 'seriesIds / seriesNames', note: 'リレーション → シリーズDB (短ID)。表示用に名前も付与' },
  場面: { status: 'migrated', field: 'scene', note: 'multi_select。公開ビューには無く、CSV 補完(--csv)でのみ取得' },
  関連キャラクター: { status: 'migrated', field: 'relatedCharacters', note: 'multi_select。公開ビューには無く、CSV 補完(--csv)でのみ取得' },
  キャラクター: { status: 'derived', field: '-', note: 'ロールアップ。キャラクター詳細から' },
  登場キャラクター: { status: 'derived', field: '-', note: 'ロールアップ (キャラクターのアイコン画像)' },
  メインキャラクター: { status: 'derived', field: '-', note: 'ロールアップ' },
  メインユニット: { status: 'derived', field: '-', note: 'ロールアップ' },
  ユニット: { status: 'derived', field: 'units', note: 'ロールアップ。キャラクターDBのユニットから算出' },
  担当作家: { status: 'derived', field: '-', note: 'ロールアップ。担当作家詳細から' },
  'シリーズ名（検索用）': { status: 'derived', field: '-', note: 'ロールアップ' },
  'order（シリーズ）': { status: 'derived', field: '-', note: 'ロールアップ' },
  '初出（シリーズ）': { status: 'derived', field: 'date', note: 'ロールアップ。シリーズDBの日付から再計算' },
};

const AUTHOR_MAP = {
  名前: { status: 'migrated', field: 'name', note: 'タイトル列' },
  よみがな: { status: 'migrated', field: 'reading' },
  タグ: { status: 'migrated', field: 'tags', note: 'multi_select (作家名など)' },
  備考: { status: 'migrated', field: 'note', note: '担当ユニット・担当期間のメモ' },
  担当ユニットキャラクター詳細: { status: 'migrated', field: 'characters', note: 'リレーション → キャラクターDB (名前で保持)' },
  メイン担当ユニット: { status: 'derived', field: 'units', note: 'ロールアップ。キャラクターのユニットから算出' },
};

const warnings = [];
const warn = (m) => {
  warnings.push(m);
  console.warn(`警告: ${m}`);
};

/** RFC 4180 の CSV を [{列名: 値}] にする (BOM・引用符内の改行・"" に対応) */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

/** 「名前 (https://app.notion.com/p/…<32桁ID>?pvs=21), …」から短IDを取り出す */
const csvRelationIds = (v) => [...v.matchAll(/([0-9a-f]{32})(?:\?[^)]*)?\)/g)].map((m) => shortId(m[1]));
const csvList = (v) => v.split(/,\s*/).map((s) => s.trim()).filter(Boolean);
const csvDate = (v) => {
  const m = String(v).match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
};
const norm = (s) => String(s).replace(/\s+/g, ' ').trim();

async function main() {
  const client = createNotionClient('https://okoge-p.notion.site');
  const characters = await readJson(path.join(DATA_DIR, 'characters.json'), []);
  const series = await readJson(path.join(DATA_DIR, 'series.json'), []);
  if (characters.length === 0) throw new Error('先に npm run import:characters を実行してください');
  const charByShort = new Map(characters.map((c) => [shortId(c.notionId), c]));
  const unitsOfChar = new Map(characters.map((c) => [c.name, c.units || []]));
  const seriesById = new Map(series.map((s) => [s.id, s]));
  const missingChars = new Set();
  const missingSeries = new Set();
  const charNames = (ids) => [
    ...new Set(
      ids
        .map((id) => {
          const c = charByShort.get(shortId(id));
          if (!c) missingChars.add(shortId(id));
          return c?.name;
        })
        .filter(Boolean),
    ),
  ];

  /* --- 漫画作者 --- */
  console.log(`漫画作者DB: ${OPT.authorsUrl}`);
  const adb = await client.openDatabase(OPT.authorsUrl);
  const ak = (n) => schemaKey(adb.schema, n);
  const authors = adb.rows
    .filter((r) => r.properties?.title)
    .map((r) => {
      const p = r.properties;
      const chars = charNames(propRelationIds(p, ak('担当ユニットキャラクター詳細')));
      return {
        id: shortId(r.id),
        name: propText(p, 'title').trim(),
        reading: propText(p, ak('よみがな')),
        tags: propMulti(p, ak('タグ')),
        note: propText(p, ak('備考')),
        characters: chars,
        units: [...new Set(chars.flatMap((n) => unitsOfChar.get(n) ?? []))],
      };
    });
  console.log(`  ${authors.length} 名`);
  const authorById = new Map(authors.map((a) => [a.id, a]));

  /* --- 漫画 --- */
  console.log(`漫画DB: ${OPT.mangaUrl}`);
  const db = await client.openDatabase(OPT.mangaUrl);
  const k = (n) => schemaKey(db.schema, n);
  const withProps = db.rows.filter((r) => r.properties?.title);
  console.log(`  ${plainText(db.collection.name)} / 行数 ${db.rows.length} (うちタイトルのある行 ${withProps.length})`);

  const mkRow = ({ id, name, archiveUrl, media, tags, text, note, order, manualDate, chars, main, seriesIds, authorIds, scene, related, pageId }) => {
    const seriesList = [...new Set(seriesIds)].filter((sid) => {
      if (seriesById.has(sid)) return true;
      missingSeries.add(sid);
      return false;
    });
    const dates = seriesList.map((sid) => seriesById.get(sid).date).filter(Boolean).sort();
    const authorList = [...new Set(authorIds)].filter((aid) => authorById.has(aid));
    const allChars = [...new Set([...main, ...chars])];
    return {
      id,
      name,
      media,
      tags,
      seriesIds: seriesList,
      seriesNames: seriesList.map((sid) => seriesById.get(sid).name),
      characters: allChars,
      mainCharacters: main,
      units: [...new Set(allChars.flatMap((n) => unitsOfChar.get(n) ?? []))],
      authorIds: authorList,
      authorNames: authorList.map((aid) => authorById.get(aid).name),
      scene,
      relatedCharacters: related,
      text,
      note,
      archiveUrl,
      date: manualDate || dates[0] || '',
      order,
      _pageId: pageId,
    };
  };

  let out = withProps.map((r) =>
    mkRow({
      id: shortId(r.id),
      name: propText(r.properties, 'title').trim(),
      archiveUrl: propText(r.properties, k('アーカイブURL')),
      media: propMulti(r.properties, k('メディア')),
      tags: propMulti(r.properties, k('タグ')),
      text: propText(r.properties, k('テキスト')),
      note: propText(r.properties, k('備考')),
      order: propNumber(r.properties, k('order')),
      manualDate: propDate(r.properties, k('初出（手動入力）'))?.start || '',
      chars: charNames(propRelationIds(r.properties, k('キャラクター詳細'))),
      main: charNames(propRelationIds(r.properties, k('メインキャラクター詳細'))),
      seriesIds: propRelationIds(r.properties, k('シリーズ詳細')).map(shortId),
      authorIds: propRelationIds(r.properties, k('担当作家詳細')).map(shortId),
      scene: [],
      related: [],
      pageId: r.id,
    }),
  );

  /* --- CSV 補完 --- */
  const csvInfo = { used: false, file: '', rows: 0, enriched: 0, added: 0, addedNames: [] };
  if (OPT.csv) {
    const csvRows = parseCsv(fs.readFileSync(OPT.csv, 'utf8'));
    Object.assign(csvInfo, { used: true, file: path.basename(OPT.csv), rows: csvRows.length });
    const queue = new Map();
    out.forEach((row) => queue.set(norm(row.name), [...(queue.get(norm(row.name)) ?? []), row]));
    const seen = new Map();
    for (const c of csvRows) {
      const name = norm(c['名前']);
      if (!name) continue;
      const n = seen.get(name) ?? 0;
      seen.set(name, n + 1);
      const hit = queue.get(name)?.[n];
      const scene = csvList(c['場面']);
      const related = csvList(c['関連キャラクター']);
      if (hit) {
        if (scene.length || related.length) csvInfo.enriched++;
        hit.scene = scene;
        hit.relatedCharacters = related;
        continue;
      }
      const row = mkRow({
        id: `x${crypto.createHash('sha1').update(`${name}#${n}`).digest('hex').slice(0, 11)}`,
        name: c['名前'].trim(),
        archiveUrl: c['アーカイブURL'],
        media: csvList(c['メディア']),
        tags: csvList(c['タグ']),
        text: c['テキスト'],
        note: c['備考'],
        order: Number.isFinite(Number(c.order)) && c.order !== '' ? Number(c.order) : undefined,
        manualDate: csvDate(c['初出（手動入力）']),
        chars: charNames(csvRelationIds(c['キャラクター詳細'])),
        main: charNames(csvRelationIds(c['メインキャラクター詳細'])),
        seriesIds: csvRelationIds(c['シリーズ詳細']),
        authorIds: csvRelationIds(c['担当作家詳細']),
        scene,
        related,
        pageId: '',
      });
      out.push(row);
      csvInfo.added++;
      csvInfo.addedNames.push(row.name);
    }
    console.log(`  CSV 補完: 追加 ${csvInfo.added} 行 / 列を補った行 ${csvInfo.enriched} 行`);
  }
  const droppedIds = new Set([
    '18f848ab7f65', // カスタムテンプレート
    '769565fbf6b0', // 「小さなアイドル」の重複。残すのは aa8fb016b41e
  ]);
  const dropped = out.filter((row) => droppedIds.has(row.id));
  if (dropped.length) {
    out = out.filter((row) => !droppedIds.has(row.id));
    console.log(`  除外 ${dropped.length} 行: ${dropped.map((row) => row.name).join(' / ')}`);
  }
  if (missingChars.size) warn(`キャラクターDBに無いキャラクター参照: ${[...missingChars].join(', ')}`);
  if (missingSeries.size) warn(`シリーズDBに無いシリーズ参照 (${missingSeries.size} 件): ${[...missingSeries].join(', ')}`);

  /* --- 画像 (行ページ本文。現状 0 枚) --- */
  const imageRows = [];
  const notionRows = out.filter((r) => r._pageId);
  if (OPT.pageImages) {
    console.log('行ページ本文の画像を収集中…');
    await mapLimit(notionRows, 8, async (row) => {
      imageRows.push({ id: row.id, images: await collectPageImages(client, row._pageId) });
    });
  } else if (OPT.images !== 'none') {
    throw new Error('--images を使うときは --no-page-images を付けないでください (画像の一覧が必要です)');
  }
  imageRows.sort((a, b) => a.id.localeCompare(b.id));
  const plan = OPT.pageImages
    ? await planAndFetchImages({ db: 'manga', origin: db.origin, rows: imageRows, mode: OPT.images, sampleRows: OPT.sample, forcePrivate: true })
    : null;
  // 画像の枚数・有無は公開データ (manga.json / manga.meta.json) に載せず、個人用の出力先のレポートにだけ書く
  let imageStats = null;
  if (plan) {
    await writeImageOutputs({ db: 'manga', plan });
    imageStats = { mode: OPT.images, ...plan.stats, failed: plan.stats.failed.length };
    await writeImageReport({ db: 'manga', plan: { stats: imageStats } });
  }
  for (const row of out) delete row._pageId;

  out.sort((a, b) => (a.order ?? 99999) - (b.order ?? 99999) || a.name.localeCompare(b.name, 'ja'));
  const fetchedAt = new Date().toISOString();
  const mangaMeta = {
    source: { url: OPT.mangaUrl, pageId: db.pageId, viewId: db.viewId, collectionId: db.collectionId },
    fetchedAt,
    counts: {
      manga: out.length,
      fromPublicView: withProps.length - dropped.filter((row) => !String(row.id).startsWith('x')).length,
      blankRowsIgnored: db.rows.length - withProps.length,
      withAuthor: out.filter((r) => r.authorIds.length > 0).length,
      withSeries: out.filter((r) => r.seriesIds.length > 0).length,
      withArchiveUrl: out.filter((r) => /^https?:\/\//.test(r.archiveUrl)).length,
    },
    csv: csvInfo,
    manga: { title: plainText(db.collection.name), properties: describeProperties(db, MANGA_MAP, warn) },
    warnings,
  };
  const authorsMeta = {
    source: { url: OPT.authorsUrl, pageId: adb.pageId, viewId: adb.viewId, collectionId: adb.collectionId },
    fetchedAt,
    counts: { authors: authors.length },
    authors: { title: plainText(adb.collection.name), properties: describeProperties(adb, AUTHOR_MAP, warn) },
  };
  if (OPT.imagesOnly) {
    console.log(`\n画像のみ処理しました (レポート: ${path.join(IMAGE_OUT_DIR, 'report.manga.json')})`);
    return;
  }
  await writeJson(path.join(DATA_DIR, 'manga.json'), out.map(compact));
  await writeJson(path.join(DATA_DIR, 'manga.meta.json'), mangaMeta, { pretty: true });
  await writeJson(path.join(DATA_DIR, 'manga-authors.json'), authors.map(compact));
  await writeJson(path.join(DATA_DIR, 'manga-authors.meta.json'), authorsMeta, { pretty: true });
  console.log(`\n漫画 ${out.length} 件 / 作者 ${authors.length} 名 / 警告 ${warnings.length} 件`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
