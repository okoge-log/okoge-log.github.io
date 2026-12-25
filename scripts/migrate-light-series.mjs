#!/usr/bin/env node
/**
 * ライトの関連イベントをシリーズ id へ結びつける。
 *
 *   node scripts/migrate-light-series.mjs
 *   node scripts/migrate-light-series.mjs --dry-run
 *   node scripts/migrate-light-series.mjs --force
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, parseArgs, readJson, writeJson } from './lib/notion-import.mjs';
import { attachLightSeries } from './lib/light-series.mjs';

async function main() {
  const { flag } = parseArgs(process.argv.slice(2));
  const dryRun = flag('--dry-run');
  const force = flag('--force');
  const lightsFile = path.join(DATA_DIR, 'lights.json');
  const seriesFile = path.join(DATA_DIR, 'series.json');
  const manualFile = path.join(DATA_DIR, 'manual-additions.json');
  const lights = await readJson(lightsFile, []);
  const series = await readJson(seriesFile, []);
  const manual = await readJson(manualFile, { lights: [] });
  const lightChanged = attachLightSeries(lights, series, { force });
  const manualChanged = attachLightSeries(Array.isArray(manual?.lights) ? manual.lights : [], series, { force });
  if (!dryRun) {
    if (lightChanged) await writeJson(lightsFile, lights);
    if (manualChanged) await writeJson(manualFile, manual, { pretty: true });
  }
  const linked = lights.filter((row) => Array.isArray(row.seriesIds) && row.seriesIds.length).length;
  console.log(
    `${dryRun ? '[dry-run] ' : ''}ライト ${lightChanged} 件 / 手動追加 ${manualChanged} 件を更新。シリーズ付き ${linked} / ${lights.length}`,
  );
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
