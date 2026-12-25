#!/usr/bin/env node
/**
 * 公開 Notion のアルバム「ジャケット」添付を個人用 WebP にする。
 * 公開 JSON と公開 R2 には書かない。楽曲ごとのアートワークは対象外。
 *
 *   npm run images:albums:notion
 *   npm run images:albums:notion -- --dry-run
 *   npm run images:albums:notion -- --force
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createImageSaver, createNotionClient, mapLimit, propFile, propText } from './lib/notion-public.mjs';
import { DATA_DIR, parseArgs, readJson, schemaKey, shortId } from './lib/notion-import.mjs';
import { IMAGE_OUT_DIR, PRIVATE_DATA_DIR, privateFolder } from './lib/page-images.mjs';

const ALBUM_URL = 'https://okoge.notion.site/d6a20787504f473b983f51e5431089d3?v=3513ac969d674f0ea2b78971dd3a626e';
const ORIGIN = 'https://okoge.notion.site';

const { flag } = parseArgs();
const DRY = flag('--dry-run');
const FORCE = flag('--force');

async function main() {
  const albums = await readJson(path.join(DATA_DIR, 'albums.json'), []);
  const known = new Set(albums.map((a) => a.id));
  const client = createNotionClient(ORIGIN);
  console.log(`アルバムのジャケット: ${ALBUM_URL}`);
  const db = await client.openDatabase(ALBUM_URL);
  const key = schemaKey(db.schema, 'ジャケット');
  if (!key) throw new Error('列が見つかりません: ジャケット');

  const jobs = [];
  const missing = [];
  const unknown = [];
  for (const row of db.rows) {
    const id = shortId(row.id);
    const name = propText(row.properties, 'title');
    if (!known.has(id)) {
      unknown.push(name || id);
      continue;
    }
    const file = propFile(row.properties, key);
    if (!file) {
      missing.push(name || id);
      continue;
    }
    const folder = await privateFolder('albums', id);
    jobs.push({ id, name, pageId: row.id, url: file.url, folder, rel: `${folder}/1.webp` });
  }

  console.log(`添付あり ${jobs.length} / アルバム ${albums.length} / 添付なし ${missing.length} / ローカルに無い行 ${unknown.length}`);
  if (missing.length) for (const name of missing) console.log(`  添付なし: ${name}`);
  if (DRY) return;

  const saver = createImageSaver({ origin: db.origin || ORIGIN, enabled: true, force: FORCE, quality: 80 });
  const privateImages = {};
  const failed = [];
  await mapLimit(jobs, 4, async (job) => {
    const dir = path.join(IMAGE_OUT_DIR, 'private', job.folder);
    const [out] = await saver.save(job.url, job.pageId, [{ dir, webDir: job.folder, stem: '1', maxDim: 1000 }], { force: FORCE });
    if (!out) {
      failed.push(job.name || job.id);
      return;
    }
    privateImages[job.id] = { 1: job.rel };
  });

  await fs.mkdir(PRIVATE_DATA_DIR, { recursive: true });
  await fs.writeFile(path.join(PRIVATE_DATA_DIR, 'albums.images.json'), `${JSON.stringify(privateImages)}\n`);
  await fs.mkdir(IMAGE_OUT_DIR, { recursive: true });
  await fs.writeFile(
    path.join(IMAGE_OUT_DIR, 'report.albums.notion.json'),
    `${JSON.stringify({ generatedAt: new Date().toISOString(), saved: Object.keys(privateImages).length, missing, failed, unknown, stats: saver.stats }, null, 2)}\n`,
  );

  console.log(`保存 ${Object.keys(privateImages).length} / 再利用 ${saver.stats.reused} / 取得 ${saver.stats.fetched} / 失敗 ${failed.length}`);
  if (failed.length) for (const name of failed.slice(0, 20)) console.log(`  失敗: ${name}`);
  console.log(`索引: ${path.join(PRIVATE_DATA_DIR, 'albums.images.json')}`);
  console.log(`画像: ${path.join(IMAGE_OUT_DIR, 'private')}`);
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
