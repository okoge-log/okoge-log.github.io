#!/usr/bin/env node
/**
 * ストーリーの「リアルイベント」をシリーズDBへ移す。
 *   node scripts/move-real-events.mjs
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compact, readJson, writeJson } from './lib/notion-import.mjs';
import { moveRealEventsToSeries } from './lib/move-real-events.mjs';

const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data');

const stories = await readJson(path.join(DATA_DIR, 'stories.json'), []);
const series = await readJson(path.join(DATA_DIR, 'series.json'), []);
const moved = moveRealEventsToSeries(stories, series);
if (moved === 0) {
  console.log('移すリアルイベントはありません');
} else {
  await writeJson(path.join(DATA_DIR, 'stories.json'), stories.map(compact));
  await writeJson(path.join(DATA_DIR, 'series.json'), series.map(compact));
  console.log(`リアルイベント ${moved} 件をシリーズへ移しました (ストーリー ${stories.length} / シリーズ ${series.length})`);
}
