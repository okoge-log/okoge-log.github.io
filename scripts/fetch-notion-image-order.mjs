#!/usr/bin/env node
/**
 * 公開 Notion ページを読み、画像ブロックの表示順を .notion-assets/image-order.json に保存する。
 * トークンは不要。原本の再ダウンロードはしない。
 *
 *   npm run images:costumes:order
 *   npm run images:costumes:order -- --limit 20
 *
 * 保存済みのページは取り直さない。全部取り直すときは --force。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { REPO_ROOT, parseArgs } from './lib/notion-import.mjs';
import { createNotionClient, mapLimit, normUuid } from './lib/notion-public.mjs';
import { listImageBlockIds } from './lib/notion-image-order.mjs';

const { option, flag } = parseArgs();
const ASSETS = path.resolve(option('--assets', path.join(REPO_ROOT, '.notion-assets')));
const ORIGIN = option('--origin', 'https://okoge-p.notion.site');
const LIMIT = Math.max(0, Number(option('--limit', '0')) || 0);
const CONCURRENCY = Math.max(1, Number(option('--concurrency', '4')) || 4);
const FORCE = flag('--force');
const ORDER_FILE = path.join(ASSETS, 'image-order.json');

async function readOrder() {
  try {
    const doc = JSON.parse(await fs.readFile(ORDER_FILE, 'utf8'));
    if (doc && typeof doc.pages === 'object' && doc.pages) return doc;
  } catch {
    /* 初回 */
  }
  return { version: 1, pages: {} };
}

async function main() {
  const manifest = JSON.parse(await fs.readFile(path.join(ASSETS, 'manifest.json'), 'utf8'));
  const pageIds = [...new Set((manifest.items || []).filter((it) => it?.status === 'ok' && it.role === 'block' && it.pageId).map((it) => normUuid(it.pageId)).filter(Boolean))];
  const doc = await readOrder();
  const pending = pageIds.filter((id) => FORCE || !Array.isArray(doc.pages[id]));
  const targets = LIMIT > 0 ? pending.slice(0, LIMIT) : pending;
  console.log(`ページ ${pageIds.length} / 取得済み ${pageIds.length - pending.length} / 今回 ${targets.length}`);
  if (targets.length === 0) return;

  const client = createNotionClient(ORIGIN);
  let done = 0;
  let failed = 0;
  let writeChain = Promise.resolve();
  const save = () => {
    doc.updatedAt = new Date().toISOString();
    const body = `${JSON.stringify(doc)}\n`;
    const run = writeChain.then(() => fs.writeFile(ORDER_FILE, body));
    writeChain = run.catch(() => {});
    return run;
  };
  await mapLimit(targets, CONCURRENCY, async (pageId) => {
    try {
      doc.pages[pageId] = await listImageBlockIds(client, pageId);
    } catch (err) {
      failed++;
      console.error(`エラー: ${pageId}: ${err.message || err}`);
    }
    done++;
    if (done % 50 === 0 || done === targets.length) {
      await save();
      console.error(`取得 ${done}/${targets.length} (失敗 ${failed})`);
    }
  });
  await save();
  console.log(`保存: ${ORDER_FILE}`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
