#!/usr/bin/env node
/**
 * シリーズDBのページ本文画像を、公開用と個人用で別の Notion コピーから取り込む。
 *
 * 公開用: 公開シリーズDB。ページIDは series.json と同じ (短いID)。画像は常に公開。
 * 個人用: 別コピー。ページIDは一致しないので、名前 (NFKC・空白正規化) + 初出日で結び、
 *         同名同日だけ order で絞り込む。初出日が両方空でも名前が1件なら結ぶ。
 *         画像は常に個人用。決められない行は結ばない。
 *
 * 個人用の連番は 10001 からとし、公開画像 (1..) と重ならない。
 * 個人用コピーには、公開コピーに置いていない画像だけを置く (両方にあると同じ絵が2枚出る)。
 *
 * 出力:
 *   src/data/series.json の publicImages (公開パスだけ)
 *   docs/manifests/series.public.json
 *   src/data/private/series.images.json (個人用。コミットしない)
 *   <IMAGE_OUT_DIR>/manifest.series.*.json / report.series.json
 *
 * 使い方:
 *   node scripts/import-notion-series-images.mjs                  索引だけ (ダウンロードしない)
 *   node scripts/import-notion-series-images.mjs --images sample  画像のある行を少しだけ取得
 *   node scripts/import-notion-series-images.mjs --images all     全件取得して WebP 化
 */

import path from 'node:path';
import { createNotionClient, plainText, propChecked, propDate, propNumber, propText } from './lib/notion-public.mjs';
import { DATA_DIR, parseArgs, readJson, schemaKey, shortId, writeJson } from './lib/notion-import.mjs';
import { collectRowImages, planAndFetchImages, writeImageOutputs, writeImageReport } from './lib/page-images.mjs';
import { SERIES_PRIVATE_INDEX_OFFSET } from './lib/series-images.mjs';
import { createStoryMatcher, normStoryName } from './lib/story-image-match.mjs';

const PUBLIC_URL = 'https://okoge-p.notion.site/c17929aae7df4fdaa53de91be3edeac3?v=c1010277e4ce4d4190c10deeacc695e6';
const PERSONAL_URL = 'https://okoge.notion.site/0f9de356550d47f8b72ab2568034812d?v=6e8b25346f0a485ab4438d48a83f6a36&pvs=74';

const { option } = parseArgs();
const OPT = {
  publicUrl: option('--public-url', PUBLIC_URL),
  personalUrl: option('--personal-url', PERSONAL_URL),
  series: option('--series', path.join(DATA_DIR, 'series.json')),
  images: option('--images', 'none'),
  sample: Number(option('--sample', '12')) || 12,
};

function titleKey(schema) {
  const key = Object.entries(schema).find(([, def]) => def.type === 'title')?.[0];
  if (!key) throw new Error('シリーズDBにタイトル列がありません');
  return key;
}

function contentTargets(rows) {
  return rows.filter((row) => (row.content || []).length > 0).map((row) => ({ id: row.id, pageId: row.pageId, content: row.content }));
}

/** 同じ公開IDに複数行が当たったとき、本文ブロックが多い行だけ残す */
function keepRichest(candidates, stats, unmatched) {
  const byId = new Map();
  for (const row of candidates) {
    const list = byId.get(row.publicId) ?? [];
    list.push(row);
    byId.set(row.publicId, list);
  }
  const kept = [];
  for (const rows of byId.values()) {
    rows.sort((a, b) => b.content.length - a.content.length);
    const first = rows[0];
    stats.matched++;
    if (first.content.length > 0) kept.push(first);
    for (const extra of rows.slice(1)) {
      if (extra.content.length === 0) stats.ignoredEmpty++;
      else {
        stats.duplicate++;
        if (unmatched.length < 20) unmatched.push({ status: 'duplicate', name: extra.name, date: extra.date });
      }
    }
  }
  return kept;
}

async function main() {
  const series = await readJson(OPT.series, null);
  if (!Array.isArray(series)) throw new Error(`公開シリーズを読めません: ${OPT.series}`);
  const known = new Set(series.map((row) => row.id));

  const publicOrigin = new URL(OPT.publicUrl).origin;
  const publicClient = createNotionClient(publicOrigin);
  console.log('公開シリーズDBを取得中…');
  const publicDb = await publicClient.openDatabase(OPT.publicUrl);
  const publicRows = [];
  let publicSkipped = 0;
  for (const row of publicDb.rows) {
    const id = shortId(row.id);
    if (!known.has(id)) {
      publicSkipped++;
      continue;
    }
    publicRows.push({ id, pageId: row.id, content: row.content || [] });
  }

  const match = createStoryMatcher(
    series.map((row) => ({
      id: row.id,
      name: row.name,
      date: row.date || '',
      episodeNo: null,
      order: row.order ?? null,
    })),
    { requireDate: false },
  );
  const personalOrigin = new URL(OPT.personalUrl).origin;
  const personalClient = createNotionClient(personalOrigin);
  console.log('個人用シリーズDBを取得中…');
  const personalDb = await personalClient.openDatabase(OPT.personalUrl);
  const nameKey = titleKey(personalDb.schema);
  const sk = (name) => schemaKey(personalDb.schema, name);
  const stats = { rows: personalDb.rows.length, editing: 0, blank: 0, matched: 0, miss: 0, ambiguous: 0, duplicate: 0, ignoredEmpty: 0, withContent: 0 };
  const unmatched = [];
  const candidates = [];
  for (const row of personalDb.rows) {
    const props = row.properties || {};
    if (propChecked(props, sk('編集作業中'))) {
      stats.editing++;
      continue;
    }
    const name = normStoryName(plainText(props[nameKey]) || propText(props, nameKey));
    const date = propDate(props, sk('初出'))?.start || '';
    const order = propNumber(props, sk('order'));
    if (!name || (!date && (row.content || []).length === 0 && order === null)) {
      stats.blank++;
      continue;
    }
    const result = match({ name, date, episodeNo: null, order });
    if (result.status !== 'ok' && result.status !== 'duplicate') {
      stats[result.status]++;
      if (unmatched.length < 20) unmatched.push({ status: result.status, name, date });
      continue;
    }
    candidates.push({ publicId: result.id, pageId: row.id, name, date, content: row.content || [] });
  }
  const personalKept = keepRichest(candidates, stats, unmatched);
  stats.withContent = personalKept.filter((row) => row.content.length > 0).length;

  console.log(`公開DBの本文画像を収集中… (${publicRows.filter((row) => row.content.length).length} 行)`);
  const publicCollected = (await collectRowImages(publicClient, contentTargets(publicRows))).filter((row) => row.images.length > 0);
  console.log(`個人用DBの本文画像を収集中… (${stats.withContent} 行)`);
  const personalCollected = (await collectRowImages(personalClient, contentTargets(personalKept.map((row) => ({ id: row.publicId, pageId: row.pageId, content: row.content }))))).filter(
    (row) => row.images.length > 0,
  );

  const publicPlan = await planAndFetchImages({
    db: 'series',
    origin: publicDb.origin,
    rows: publicCollected,
    mode: OPT.images,
    sampleRows: OPT.sample,
    forcePublic: true,
  });
  const privatePlan = await planAndFetchImages({
    db: 'series',
    origin: personalDb.origin,
    rows: personalCollected,
    mode: OPT.images,
    sampleRows: OPT.sample,
    forcePrivate: true,
    indexOffset: SERIES_PRIVATE_INDEX_OFFSET,
  });
  const plan = {
    publicImages: publicPlan.publicImages,
    privateImages: privatePlan.privateImages,
    manifest: { public: publicPlan.manifest.public, private: privatePlan.manifest.private },
    stats: {
      mode: OPT.images,
      link: stats,
      publicRows: publicRows.length,
      publicSkipped,
      failed: [...publicPlan.stats.failed, ...privatePlan.stats.failed],
      images: publicPlan.stats.images + privatePlan.stats.images,
      public: publicPlan.stats.public,
      private: privatePlan.stats.private,
    },
  };
  await writeImageOutputs({ db: 'series', plan });

  let changed = 0;
  for (const row of series) {
    const next = plan.publicImages[row.id];
    const has = next && Object.keys(next).length > 0;
    if (has) {
      if (JSON.stringify(row.publicImages || null) !== JSON.stringify(next)) {
        row.publicImages = next;
        changed++;
      }
    } else if (row.publicImages) {
      delete row.publicImages;
      changed++;
    }
  }
  if (changed) await writeJson(OPT.series, series);

  const reportPath = await writeImageReport({
    db: 'series',
    plan,
    extra: { unmatchedSample: unmatched },
  });
  console.log(
    `公開 ${plan.stats.public} 枚 (${publicCollected.length} 行) / 個人用 ${plan.stats.private} 枚 (${personalCollected.length} 行) / 対応 ${stats.matched} 行 / 未対応 ${stats.miss} / あいまい ${stats.ambiguous} / 重複 ${stats.duplicate} / 空データは無視 ${stats.ignoredEmpty} / タイトル無し ${stats.blank} / 編集作業中 ${stats.editing} / series.json 更新 ${changed} 行`,
  );
  console.log(`画像の索引を書きました (レポート: ${reportPath})`);
  if (OPT.images === 'none') console.log('画像ファイルはまだ取得していません。取得するときは npm run images:series');
  if (unmatched.length) {
    console.log('未対応の例:');
    for (const row of unmatched) console.log(`  [${row.status}] ${row.date} ${row.name}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
