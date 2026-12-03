#!/usr/bin/env node
/**
 * Google スプレッドシートの公開 CSV から、依存順 (シリーズ/ストーリー → 衣装種類/衣装) に
 * 各 DB を一括同期するオーケストレータ。
 *
 * GitHub Actions (.github/workflows/sync-data.yml) およびローカルからの一括更新で使用する。
 * URL (またはローカル CSV) が未設定の DB はスキップし、設定済みの DB だけを更新する。
 *
 * 使い方:
 *   npm run sync:sheets
 *   npm run sync:sheets -- --target stories
 *   npm run sync:sheets -- --target all --allow-shrink --summary-md /tmp/sync-summary.md
 *   npm run sync:sheets -- --dry-run
 *
 * 環境変数 (公開 CSV URL):
 *   SHEET_CSV_SERIES_URL
 *   SHEET_CSV_STORIES_URL
 *   SHEET_CSV_COSTUME_TYPES_URL
 *   SHEET_CSV_COSTUMES_URL
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from './lib/notion-import.mjs';
import { appendSummaryFile } from './lib/diff-summary.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const { option, flag } = parseArgs();
const OPT = {
  target: (option('--target', 'all') || 'all').trim().toLowerCase(),
  allowShrink: flag('--allow-shrink'),
  dryRun: flag('--dry-run'),
  summaryMd: option('--summary-md', ''),
  seriesCsv: option('--series-csv', ''),
  storiesCsv: option('--stories-csv', ''),
  typesCsv: option('--types-csv', ''),
  costumesCsv: option('--costumes-csv', ''),
};

const VALID_TARGETS = new Set(['all', 'stories', 'costumes']);

function runNodeScript(scriptName, args) {
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(__dirname, scriptName);
    const child = spawn(process.execPath, [scriptPath, ...args], {
      stdio: 'inherit',
      env: process.env,
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${scriptName} exited with code ${code}`));
    });
  });
}

async function main() {
  if (!VALID_TARGETS.has(OPT.target)) {
    console.error(`エラー: --target は ${[...VALID_TARGETS].join(' | ')} のいずれかを指定してください (指定値: ${OPT.target})`);
    process.exit(1);
  }

  if (OPT.summaryMd) {
    await fs.mkdir(path.dirname(OPT.summaryMd), { recursive: true });
    await fs.writeFile(OPT.summaryMd, '', 'utf8');
  }

  const jobs = [];

  if (OPT.target === 'all' || OPT.target === 'stories') {
    const hasSeries = Boolean(OPT.seriesCsv || (process.env.SHEET_CSV_SERIES_URL || '').trim());
    const hasStories = Boolean(OPT.storiesCsv || (process.env.SHEET_CSV_STORIES_URL || '').trim());
    if (hasSeries || hasStories) {
      const args = [];
      if (OPT.seriesCsv) args.push('--series-csv', OPT.seriesCsv);
      if (OPT.storiesCsv) args.push('--stories-csv', OPT.storiesCsv);
      jobs.push({ name: 'ストーリー / シリーズ', script: 'import-sheets-stories.mjs', args });
    } else {
      console.log('スキップ: ストーリー/シリーズのシート URL (SHEET_CSV_SERIES_URL / SHEET_CSV_STORIES_URL) が未設定です');
    }
  }

  if (OPT.target === 'all' || OPT.target === 'costumes') {
    const hasTypes = Boolean(OPT.typesCsv || (process.env.SHEET_CSV_COSTUME_TYPES_URL || '').trim());
    const hasCostumes = Boolean(OPT.costumesCsv || (process.env.SHEET_CSV_COSTUMES_URL || '').trim());
    if (hasTypes || hasCostumes) {
      const args = [];
      if (OPT.typesCsv) args.push('--types-csv', OPT.typesCsv);
      if (OPT.costumesCsv) args.push('--costumes-csv', OPT.costumesCsv);
      jobs.push({ name: '衣装＆立ち絵 / 衣装種類', script: 'import-sheets-costumes.mjs', args });
    } else {
      console.log('スキップ: 衣装/衣装種類のシート URL (SHEET_CSV_COSTUME_TYPES_URL / SHEET_CSV_COSTUMES_URL) が未設定です');
    }
  }

  if (jobs.length === 0) {
    const msg = '同期対象のシート URL が 1 件も設定されていないため、処理をスキップしました。';
    console.log(msg);
    if (OPT.summaryMd) await appendSummaryFile(OPT.summaryMd, `_INFO: ${msg}_\n`);
    return;
  }

  for (const job of jobs) {
    console.log(`\n=== 同期開始: ${job.name} ===`);
    const commonArgs = [];
    if (OPT.allowShrink) commonArgs.push('--allow-shrink');
    if (OPT.dryRun) commonArgs.push('--dry-run');
    if (OPT.summaryMd) commonArgs.push('--summary-md', OPT.summaryMd);
    await runNodeScript(job.script, [...job.args, ...commonArgs]);
  }

  console.log(`\n=== スプレッドシート同期完了 (実行 ${jobs.length} グループ) ===`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
