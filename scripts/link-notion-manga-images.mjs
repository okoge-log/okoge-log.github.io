#!/usr/bin/env node
/**
 * 個人用 Notion「SideM 漫画DB」の本文画像を、
 * 既存漫画 (src/data/manga.json) の id に結び、個人用 WebP として保存する。
 * 公開 JSON と公開 R2 には書かない。
 *
 * 公開 Notion (okoge-p) 向けの npm run images:manga とは別。
 * 対応は タイトル + メディア。同じ組が複数あるときは本文、次にシリーズ名、次に登場キャラクターで分ける。
 * どれでも一意にならない組には画像を付けない。
 *
 *   node scripts/link-notion-manga-images.mjs --dry-run
 *   node scripts/link-notion-manga-images.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createNotionClient, getVal, mapLimit, plainText, propMulti, propRelationIds, propText, sleep } from './lib/notion-public.mjs';
import { DATA_DIR, parseArgs, readJson, schemaKey, shortId } from './lib/notion-import.mjs';
import { IMAGE_OUT_DIR, collectPageImages, planAndFetchImages, writeImageOutputs, writeImageReport } from './lib/page-images.mjs';

const PERSONAL_URL = 'https://okoge.notion.site/51de3f7699b246f082a5856f295ed8aa?v=eb38eb4d959d45348c5b31120439cc49';
const STATE_FILE = path.join(IMAGE_OUT_DIR, 'state.manga.notion.json');

const { flag } = parseArgs();
const DRY = flag('--dry-run');
const FORCE = flag('--force');

const norm = (s) => String(s || '').normalize('NFKC').replace(/\s+/g, '').trim();
const mediaKey = (media) => (Array.isArray(media) ? media : media ? [media] : []).map((s) => String(s).trim()).filter(Boolean).sort().join('|');
const slot = (r) => [r.name, mediaKey(r.media)].join('\t');
const listKey = (values) => [...(values || [])].map((s) => norm(s)).filter(Boolean).sort().join('|');

function pairGroup(localRows, remoteRows) {
  if (localRows.length === 1 && remoteRows.length === 1) return { pairs: [[localRows[0], remoteRows[0]]], leftoverLocal: [], leftoverRemote: [] };
  const used = new Set();
  const pairs = [];
  const byText = new Map();
  for (const r of remoteRows) {
    const key = norm(r.text);
    if (!byText.has(key)) byText.set(key, []);
    byText.get(key).push(r);
  }
  const localTextCount = new Map();
  for (const local of localRows) localTextCount.set(norm(local.text), (localTextCount.get(norm(local.text)) || 0) + 1);
  for (const local of localRows) {
    const text = norm(local.text);
    if (localTextCount.get(text) !== 1) continue;
    const cands = (byText.get(text) || []).filter((r) => !used.has(r.pageId));
    if (cands.length !== 1) continue;
    used.add(cands[0].pageId);
    pairs.push([local, cands[0]]);
  }
  return {
    pairs,
    leftoverLocal: localRows.filter((l) => !pairs.some(([a]) => a.id === l.id)),
    leftoverRemote: remoteRows.filter((r) => !used.has(r.pageId)),
  };
}

function pairUnique(localRows, remoteRows, keyOf) {
  const localBy = new Map();
  const remoteBy = new Map();
  for (const row of localRows) {
    const key = keyOf(row);
    if (!key) continue;
    if (!localBy.has(key)) localBy.set(key, []);
    localBy.get(key).push(row);
  }
  for (const row of remoteRows) {
    const key = keyOf(row);
    if (!key) continue;
    if (!remoteBy.has(key)) remoteBy.set(key, []);
    remoteBy.get(key).push(row);
  }
  const usedLocal = new Set();
  const usedRemote = new Set();
  const pairs = [];
  for (const [key, locals] of localBy) {
    const remotes = remoteBy.get(key) || [];
    if (locals.length !== 1 || remotes.length !== 1) continue;
    pairs.push([locals[0], remotes[0]]);
    usedLocal.add(locals[0].id);
    usedRemote.add(remotes[0].pageId);
  }
  return {
    pairs,
    leftoverLocal: localRows.filter((row) => !usedLocal.has(row.id)),
    leftoverRemote: remoteRows.filter((row) => !usedRemote.has(row.pageId)),
  };
}

async function fillRelationNames(client, schema, rows) {
  const seriesKey = schemaKey(schema, 'シリーズ詳細');
  const characterKey = schemaKey(schema, 'キャラクター詳細');
  const ids = [];
  for (const row of rows) {
    const props = row.props || {};
    row.seriesIds = propRelationIds(props, seriesKey);
    row.characterIds = propRelationIds(props, characterKey);
    ids.push(...row.seriesIds, ...row.characterIds);
  }
  const records = await client.fetchRecords('block', [...new Set(ids)]);
  const titleOf = (id) => plainText(getVal(records[id])?.properties?.title);
  for (const row of rows) {
    row.seriesNames = row.seriesIds.map(titleOf).filter(Boolean);
    row.characters = row.characterIds.map(titleOf).filter(Boolean);
  }
}

async function loadState() {
  try {
    const data = JSON.parse(await fs.readFile(STATE_FILE, 'utf8'));
    return data?.pages && typeof data.pages === 'object' ? data : { version: 1, pages: {} };
  } catch {
    return { version: 1, pages: {} };
  }
}

async function saveState(state) {
  await fs.mkdir(IMAGE_OUT_DIR, { recursive: true });
  const tmp = `${STATE_FILE}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(state));
  await fs.rename(tmp, STATE_FILE);
}

async function main() {
  const client = createNotionClient('https://okoge.notion.site');
  console.log(`個人用漫画: ${PERSONAL_URL}`);
  const db = await client.openDatabase(PERSONAL_URL);
  const k = (n) => schemaKey(db.schema, n);
  const remote = db.rows.map((r) => {
    const p = r.properties || {};
    return {
      pageId: r.id,
      id: shortId(r.id),
      name: propText(p, 'title'),
      media: propMulti(p, k('メディア')),
      text: propText(p, k('テキスト')),
      props: p,
    };
  });
  const local = await readJson(path.join(DATA_DIR, 'manga.json'), []);
  const localBy = new Map();
  for (const row of local) {
    const key = slot(row);
    if (!localBy.has(key)) localBy.set(key, []);
    localBy.get(key).push(row);
  }
  const remoteBy = new Map();
  for (const row of remote) {
    const key = slot(row);
    if (!remoteBy.has(key)) remoteBy.set(key, []);
    remoteBy.get(key).push(row);
  }

  const pairs = [];
  const leftoverLocal = [];
  const leftoverRemote = [];
  for (const key of new Set([...localBy.keys(), ...remoteBy.keys()])) {
    const result = pairGroup(localBy.get(key) || [], remoteBy.get(key) || []);
    pairs.push(...result.pairs);
    leftoverLocal.push(...result.leftoverLocal);
    leftoverRemote.push(...result.leftoverRemote);
  }

  const stillLocal = [];
  const stillRemote = [];
  const pendingRemote = leftoverRemote.filter((row) => leftoverLocal.some((local) => slot(local) === slot(row)));
  if (pendingRemote.length) await fillRelationNames(client, db.schema, pendingRemote);
  const localLeft = new Map();
  const remoteLeft = new Map();
  for (const row of leftoverLocal) {
    const key = slot(row);
    if (!localLeft.has(key)) localLeft.set(key, []);
    localLeft.get(key).push(row);
  }
  for (const row of leftoverRemote) {
    const key = slot(row);
    if (!remoteLeft.has(key)) remoteLeft.set(key, []);
    remoteLeft.get(key).push(row);
  }
  for (const key of new Set([...localLeft.keys(), ...remoteLeft.keys()])) {
    let locals = localLeft.get(key) || [];
    let remotes = remoteLeft.get(key) || [];
    for (const keyOf of [(row) => listKey(row.seriesNames), (row) => listKey(row.characters)]) {
      const result = pairUnique(locals, remotes, keyOf);
      pairs.push(...result.pairs);
      locals = result.leftoverLocal;
      remotes = result.leftoverRemote;
    }
    stillLocal.push(...locals);
    stillRemote.push(...remotes);
  }
  leftoverLocal.length = 0;
  leftoverRemote.length = 0;
  leftoverLocal.push(...stillLocal);
  leftoverRemote.push(...stillRemote);

  console.log(`対応 ${pairs.length} 件 / 既存だけ ${leftoverLocal.length} / 個人用だけ ${leftoverRemote.length}`);
  const report = {
    paired: pairs.length,
    localOnly: leftoverLocal.map((r) => ({ id: r.id, name: r.name, media: r.media })),
    remoteOnly: leftoverRemote.map((r) => ({ id: r.id, name: r.name, media: r.media })),
  };
  await fs.mkdir(IMAGE_OUT_DIR, { recursive: true });
  await fs.writeFile(path.join(IMAGE_OUT_DIR, 'report.manga.match.json'), `${JSON.stringify(report, null, 2)}\n`);
  if (DRY) return;

  const state = FORCE ? { version: 1, pages: {} } : await loadState();
  const pending = pairs.filter(([row]) => !state.pages[row.id]);
  console.log(`本文の画像を集めます (済 ${pairs.length - pending.length} / 残り ${pending.length})`);
  let done = 0;
  let writing = Promise.resolve();
  await mapLimit(pending, 2, async ([row, source]) => {
    let images;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        images = await collectPageImages(client, source.pageId);
        break;
      } catch (err) {
        const msg = String(err?.message || err);
        if (attempt === 5 || !/429|fetch failed|502|503/.test(msg)) throw err;
        const wait = 20000 * (attempt + 1);
        console.warn(`  制限のため ${wait / 1000}s 待ちます (${row.id})`);
        await sleep(wait);
      }
    }
    state.pages[row.id] = images.map((img) => ({ blockId: img.blockId, src: img.src }));
    done += 1;
    if (done % 20 === 0) {
      writing = writing.then(() => saveState(state));
      await writing;
      console.log(`  ${done} / ${pending.length}`);
    }
  });
  await writing;
  await saveState(state);

  const imageRows = pairs.map(([row]) => ({ id: row.id, images: state.pages[row.id] || [] }));
  const withImages = imageRows.filter((r) => r.images.length > 0).length;
  console.log(`画像のある漫画 ${withImages} / 対応 ${pairs.length}`);
  const plan = await planAndFetchImages({ db: 'manga', origin: 'https://okoge.notion.site', rows: imageRows, mode: 'all', forcePrivate: true });
  await writeImageOutputs({ db: 'manga', plan });
  await writeImageReport({ db: 'manga', plan: { stats: { mode: 'all', ...plan.stats, failed: plan.stats.failed.length } } });
  console.log(`個人用 WebP を ${IMAGE_OUT_DIR}/private に保存しました。公開データには書いていません。`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
