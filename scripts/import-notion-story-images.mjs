#!/usr/bin/env node
/**
 * 個人用 Notion「SideM ポータルストーリー＆イベントDB (個人用)」のページ本文画像を、
 * 公開ストーリー (src/data/stories.json) の短いIDに対応づけて個人用画像として書き出す。
 *
 * 公開DBと個人用DBは別コピーでページIDが違う。名前 (NFKC・空白正規化) と初出日で結び、
 * 同名同日だけエピソード番号 → order で絞り込む。決められない行は結ばない。
 * 画像は常に個人用 (forcePrivate)。stories.json や公開メタデータにはパスも枚数も書かない。
 *
 * 出力 (個人用。コミットしない):
 *   src/data/private/stories.images.json
 *   <IMAGE_OUT_DIR>/manifest.stories.private.json
 *   <IMAGE_OUT_DIR>/report.stories.json
 * 公開用マニフェスト docs/manifests/stories.public.json は空 (公開画像は作らない)。
 *
 * 使い方:
 *   node scripts/import-notion-story-images.mjs                  索引だけ (ダウンロードしない)
 *   node scripts/import-notion-story-images.mjs --images sample  画像のある行を少しだけ取得
 *   node scripts/import-notion-story-images.mjs --images all     全件取得して WebP 化
 */

import path from 'node:path';
import { createNotionClient, getVal, mapLimit, plainText, propChecked, propDate, propNumber, propText, sleep } from './lib/notion-public.mjs';
import { DATA_DIR, parseArgs, readJson, schemaKey, writeJson } from './lib/notion-import.mjs';
import { IMAGE_OUT_DIR, collectPageImages, planAndFetchImages, writeImageOutputs, writeImageReport } from './lib/page-images.mjs';
import { createStoryMatcher, findCutOffStory, normStoryName } from './lib/story-image-match.mjs';

const DEFAULT_URL = 'https://okoge.notion.site/1969ada93e8f80a19a23f46f797104a1?v=1969ada93e8f81b18c78000cbf3c648c';

function imageFromBlock(block) {
  if (!block || block.type !== 'image' || block.alive === false) return null;
  const src = block.properties?.source?.[0]?.[0] || block.format?.display_source || '';
  if (!src) return null;
  return {
    blockId: block.id,
    src,
    width: block.format?.block_width || 0,
    ratio: block.format?.block_aspect_ratio || 0,
    caption: (block.properties?.caption || []).map((part) => part[0]).join(''),
  };
}

/** 直下の画像と、同期ブロック先の画像をまとめて取得し、それ以外の入れ子だけページを辿る */
async function collectStoryImages(client, rows) {
  const childIds = [...new Set(rows.flatMap((row) => row.content || []))];
  const blocks = childIds.length ? await client.fetchRecords('block', childIds) : {};
  const containerIds = [];
  for (const id of childIds) {
    const block = getVal(blocks[id]);
    const pointer = block?.format?.transclusion_reference_pointer?.id;
    if (block?.type === 'transclusion_reference' && pointer) containerIds.push(pointer);
  }
  const containers = containerIds.length ? await client.fetchRecords('block', [...new Set(containerIds)]) : {};
  const syncedChildIds = [];
  for (const id of containerIds) {
    for (const child of getVal(containers[id])?.content || []) syncedChildIds.push(child);
  }
  const syncedBlocks = syncedChildIds.length ? await client.fetchRecords('block', [...new Set(syncedChildIds)]) : {};
  const direct = [];
  const nested = [];
  for (const row of rows) {
    const images = [];
    let walk = false;
    for (const id of row.content || []) {
      const block = getVal(blocks[id]);
      if (!block) {
        walk = true;
        continue;
      }
      if (block.alive === false) continue;
      const image = imageFromBlock(block);
      if (image) {
        images.push(image);
        continue;
      }
      const pointer = block.format?.transclusion_reference_pointer?.id;
      if (block.type === 'transclusion_reference' && pointer) {
        for (const child of getVal(containers[pointer])?.content || []) {
          const synced = imageFromBlock(getVal(syncedBlocks[child]));
          if (synced) images.push(synced);
          else if ((getVal(syncedBlocks[child])?.content || []).length > 0) walk = true;
        }
        continue;
      }
      if ((block.content || []).length > 0) walk = true;
    }
    if (walk) nested.push({ ...row, images });
    else direct.push({ id: row.id, images });
  }
  if (nested.length) console.log(`入れ子の本文を辿る行: ${nested.length}`);
  const walked = [];
  await mapLimit(nested, 2, async (row) => {
    let images = [];
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        images = await collectPageImages(client, row.pageId);
        break;
      } catch (error) {
        if (attempt === 3) throw error;
        await sleep(2000 * (attempt + 1));
      }
    }
    const seen = new Set(images.map((image) => image.blockId));
    const merged = [...images, ...(row.images || []).filter((image) => !seen.has(image.blockId))];
    walked.push({ id: row.id, images: merged });
  });
  return [...direct, ...walked];
}

const { option } = parseArgs();
const OPT = {
  url: option('--personal-url', DEFAULT_URL),
  stories: option('--stories', path.join(DATA_DIR, 'stories.json')),
  images: option('--images', 'none'),
  sample: Number(option('--sample', '12')) || 12,
};

async function main() {
  const stories = await readJson(OPT.stories, null);
  if (!Array.isArray(stories)) throw new Error(`公開ストーリーを読めません: ${OPT.stories}`);
  const match = createStoryMatcher(
    stories.map((story) => ({
      id: story.id,
      name: story.name,
      date: story.date || '',
      episodeNo: story.episodeNo ?? null,
      order: story.order ?? null,
    })),
  );

  const origin = new URL(OPT.url).origin;
  const client = createNotionClient(origin);
  console.log('個人用ストーリーDBを取得中…');
  const db = await client.openDatabase(OPT.url);
  const sk = (name) => schemaKey(db.schema, name);
  const nameKey = Object.entries(db.schema).find(([, def]) => def.type === 'title')?.[0];
  if (!nameKey) throw new Error('個人用DBにタイトル列がありません');

  const stats = { rows: db.rows.length, editing: 0, blank: 0, matched: 0, miss: 0, ambiguous: 0, duplicate: 0, ignoredEmpty: 0, withContent: 0, renamed: 0 };
  const storyById = new Map(stories.map((story) => [story.id, story]));
  const claimed = new Set();
  const candidates = [];
  const unmatched = [];
  for (const row of db.rows) {
    const props = row.properties || {};
    if (propChecked(props, sk('編集作業中'))) {
      stats.editing++;
      continue;
    }
    const name = normStoryName(plainText(props[nameKey]) || propText(props, nameKey));
    const date = propDate(props, sk('初出'))?.start || '';
    const episodeNo = propNumber(props, sk('エピソード番号'));
    const order = propNumber(props, sk('order'));
    const sourceId = propText(props, sk('識別ID'));
    const hasData = Boolean(date || sourceId || (row.content || []).length || episodeNo !== null || order !== null);
    // タイトルが無い行と、名前だけで中身が無い行は対応づけない
    if (!name || !hasData) {
      stats.blank++;
      continue;
    }
    let result = match({ name, date, episodeNo, order });
    if (result.status === 'miss') {
      const cut = findCutOffStory(stories, { name, date, episodeNo, order, sourceId });
      if (cut && !claimed.has(cut.id)) {
        storyById.get(cut.id).name = name;
        stats.renamed++;
        console.log(`タイトルを修正: ${cut.name} → ${name}`);
        result = { status: 'ok', id: cut.id };
      }
    }
    if (result.status === 'ok' || result.status === 'duplicate') claimed.add(result.id);
    if (result.status !== 'ok' && result.status !== 'duplicate') {
      stats[result.status]++;
      if (unmatched.length < 20) unmatched.push({ status: result.status, name, date, episodeNo, order });
      continue;
    }
    candidates.push({
      publicId: result.id,
      pageId: row.id,
      name,
      date,
      content: row.content || [],
    });
  }

  const imageRows = [];
  const byPublicId = new Map();
  for (const row of candidates) {
    const list = byPublicId.get(row.publicId) ?? [];
    list.push(row);
    byPublicId.set(row.publicId, list);
  }
  for (const rows of byPublicId.values()) {
    rows.sort((a, b) => b.content.length - a.content.length);
    const keep = rows[0];
    stats.matched++;
    if (keep.content.length > 0) {
      stats.withContent++;
      imageRows.push({ id: keep.publicId, pageId: keep.pageId, content: keep.content });
    }
    for (const extra of rows.slice(1)) {
      if (extra.content.length === 0) stats.ignoredEmpty++;
      else {
        stats.duplicate++;
        if (unmatched.length < 20) unmatched.push({ status: 'duplicate', name: extra.name, date: extra.date, episodeNo: null, order: null });
      }
    }
  }

  if (stats.renamed) await writeJson(OPT.stories, stories);
  console.log(`ページ本文の画像を収集中… (${imageRows.length} 行)`);
  const collected = await collectStoryImages(client, imageRows);
  collected.sort((a, b) => a.id.localeCompare(b.id));

  const plan = await planAndFetchImages({
    db: 'stories',
    origin: db.origin,
    rows: collected,
    mode: OPT.images,
    sampleRows: OPT.sample,
    forcePrivate: true,
  });
  await writeImageOutputs({ db: 'stories', plan });
  const reportPath = await writeImageReport({
    db: 'stories',
    plan: { stats: { mode: OPT.images, link: stats, failed: plan.stats.failed.length, images: plan.stats.images } },
    extra: { unmatchedSample: unmatched },
  });

  console.log(`対応 ${stats.matched} 行 / 本文あり ${stats.withContent} 行 / 画像 ${plan.stats.images} 枚 / 未対応 ${stats.miss} / あいまい ${stats.ambiguous} / 重複 ${stats.duplicate} / 空データは無視 ${stats.ignoredEmpty} / タイトル無し ${stats.blank} / 編集作業中 ${stats.editing}`);
  console.log(`個人用画像の索引を書きました (レポート: ${reportPath})`);
  if (OPT.images === 'none') console.log('画像ファイルはまだ取得していません。取得するときは npm run images:stories');
  if (unmatched.length) {
    console.log('未対応の例:');
    for (const row of unmatched) console.log(`  [${row.status}] ${row.date} ${row.name}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
