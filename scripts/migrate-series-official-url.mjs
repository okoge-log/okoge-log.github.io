#!/usr/bin/env node
/**
 * リアルイベントのシリーズ URL を officialUrl へ移す。
 *
 *   node scripts/migrate-series-official-url.mjs
 *   node scripts/migrate-series-official-url.mjs --dry-run
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, compact, parseArgs, readJson, writeJson } from './lib/notion-import.mjs';
import { migrateSeriesOfficialUrls } from './lib/series-official-url.mjs';

async function main() {
  const { flag } = parseArgs(process.argv.slice(2));
  const dryRun = flag('--dry-run');
  const seriesFile = path.join(DATA_DIR, 'series.json');
  const manualFile = path.join(DATA_DIR, 'manual-additions.json');
  const series = await readJson(seriesFile, []);
  const manual = await readJson(manualFile, { series: [] });
  const seriesChanged = migrateSeriesOfficialUrls(series);
  const manualChanged = migrateSeriesOfficialUrls(Array.isArray(manual?.series) ? manual.series : []);
  if (!dryRun) {
    if (seriesChanged) await writeJson(seriesFile, series.map(compact));
    if (manualChanged) await writeJson(manualFile, manual, { pretty: true });
  }
  console.log(
    `${dryRun ? '[dry-run] ' : ''}シリーズ ${seriesChanged} 件 / 手動追加 ${manualChanged} 件の公式 URL を揃えました`,
  );
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
