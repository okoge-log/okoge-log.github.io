#!/usr/bin/env node
/**
 * 個人用 Notion「SideM フォト&カードDB（個人用）」の本文画像を、
 * 既存カード (src/data/cards.json) の id に結び、個人用 WebP として保存する。
 * 公開 JSON と公開 R2 には書かない。
 *
 * 対応は タイトル + レアリティ + メディア。同じ組が複数あるときは本文テキストで分ける。
 *
 *   node scripts/link-notion-card-images.mjs --dry-run
 *   node scripts/link-notion-card-images.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createNotionClient, mapLimit, propText } from './lib/notion-public.mjs';
import { DATA_DIR, parseArgs, readJson, schemaKey, shortId } from './lib/notion-import.mjs';
import { IMAGE_OUT_DIR, collectPageImages, planAndFetchImages, writeImageOutputs, writeImageReport } from './lib/page-images.mjs';

const PERSONAL_URL = 'https://okoge.notion.site/27e696d6e2f24202bf79d43eb3f000f2?v=56046b3d09884d728d73d2b958839839';
const STATE_FILE = path.join(IMAGE_OUT_DIR, 'state.cards.notion.json');

const { flag } = parseArgs();
const DRY = flag('--dry-run');
const FORCE = flag('--force');

const norm = (s) => String(s || '').normalize('NFKC').replace(/\s+/g, '').trim();
const slot = (r) => [r.name, r.rarity || '', r.media || ''].join('\t');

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
  for (const local of localRows) {
    const cands = (byText.get(norm(local.text)) || []).filter((r) => !used.has(r.pageId));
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
  console.log(`個人用フォト&カード: ${PERSONAL_URL}`);
  const db = await client.openDatabase(PERSONAL_URL);
  const k = (n) => schemaKey(db.schema, n);
  const remote = db.rows.map((r) => {
    const p = r.properties || {};
    return {
      pageId: r.id,
      id: shortId(r.id),
      name: propText(p, 'title'),
      rarity: propText(p, k('レアリティ')),
      media: propText(p, k('メディア')),
      text: propText(p, k('テキスト')),
    };
  });
  const local = await readJson(path.join(DATA_DIR, 'cards.json'), []);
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
  console.log(`対応 ${pairs.length} 件 / 既存だけ ${leftoverLocal.length} / 個人用だけ ${leftoverRemote.length}`);
  const report = {
    paired: pairs.length,
    localOnly: leftoverLocal.map((r) => ({ id: r.id, name: r.name, rarity: r.rarity, media: r.media })),
    remoteOnly: leftoverRemote.map((r) => ({ id: r.id, name: r.name, rarity: r.rarity, media: r.media })),
  };
  await fs.mkdir(IMAGE_OUT_DIR, { recursive: true });
  await fs.writeFile(path.join(IMAGE_OUT_DIR, 'report.cards.match.json'), `${JSON.stringify(report, null, 2)}\n`);
  if (DRY) return;

  const state = FORCE ? { version: 1, pages: {} } : await loadState();
  const pending = pairs.filter(([row]) => !state.pages[row.id]);
  console.log(`本文の画像を集めます (済 ${pairs.length - pending.length} / 残り ${pending.length})`);
  let done = 0;
  let writing = Promise.resolve();
  await mapLimit(pending, 3, async ([row, source]) => {
    const images = await collectPageImages(client, source.pageId);
    state.pages[row.id] = images.map((img) => ({ blockId: img.blockId, src: img.src }));
    done += 1;
    if (done % 40 === 0) {
      writing = writing.then(() => saveState(state));
      await writing;
      console.log(`  ${done} / ${pending.length}`);
    }
  });
  await writing;
  await saveState(state);

  const imageRows = pairs.map(([row]) => ({ id: row.id, images: state.pages[row.id] || [] }));
  const withImages = imageRows.filter((r) => r.images.length > 0).length;
  console.log(`画像のあるカード ${withImages} / 対応 ${pairs.length}`);
  const plan = await planAndFetchImages({ db: 'cards', origin: 'https://okoge.notion.site', rows: imageRows, mode: 'all', forcePrivate: true });
  await writeImageOutputs({ db: 'cards', plan });
  await writeImageReport({ db: 'cards', plan: { stats: { mode: 'all', ...plan.stats, failed: plan.stats.failed.length } } });
  console.log(`個人用 WebP を ${IMAGE_OUT_DIR}/private に保存しました。公開データには書いていません。`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
