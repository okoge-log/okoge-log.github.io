#!/usr/bin/env node
/**
 * 呼称表を src/data/call-table.json に書き出す。
 *
 *   npm run import:call-table -- --url "$PUBLIC_GAS_CALLTABLE_API_URL"
 *   npm run import:call-table -- --json path/to/call-table.json
 *   npm run import:call-table -- --csv-dir path/to/dir
 *   npm run import:call-table -- --json src/data/call-table.json --patterns-csv path/to/呼称.csv
 *
 * CSV は キャラクター.csv / ブランド.csv / ユニット.csv / 呼称.csv
 * （characters.csv / brands.csv / units.csv / items.csv でも可）。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, parseArgs, writeJson } from './lib/notion-import.mjs';
import { parseRawCsv } from './lib/sheets-csv.mjs';
import { applyCsvCallDetails, canonicalCallTable, canonicalFromSheets } from './lib/call-table-data.mjs';

const { option, flag } = parseArgs();
const dryRun = flag('--dry-run');
const outPath = path.resolve(option('--out', path.join(DATA_DIR, 'call-table.json')));

function rowsToObjects(text) {
  const rows = parseRawCsv(text);
  if (rows.length < 2) return [];
  const headers = rows[0].map((cell) => String(cell || '').trim());
  const out = [];
  for (const line of rows.slice(1)) {
    const obj = {};
    let any = false;
    headers.forEach((header, index) => {
      if (!header || header.startsWith('（参考）') || header === '変換メモ') return;
      const value = line[index] ?? '';
      if (String(value).trim() !== '') any = true;
      obj[header] = value;
    });
    if (any) out.push(obj);
  }
  return out;
}

async function readCsv(dir, names) {
  for (const name of names) {
    try {
      return rowsToObjects(await fs.readFile(path.join(dir, name), 'utf8'));
    } catch (error) {
      if (error && error.code !== 'ENOENT') throw error;
    }
  }
  throw new Error(`${dir} に ${names.join(' / ')} がありません。`);
}

async function loadSource() {
  const jsonPath = option('--json', '');
  if (jsonPath) return canonicalCallTable(JSON.parse(await fs.readFile(jsonPath, 'utf8')));
  const csvDir = option('--csv-dir', '');
  if (csvDir) {
    const dir = path.resolve(csvDir);
    return canonicalFromSheets({
      characters: await readCsv(dir, ['キャラクター.csv', 'characters.csv']),
      brands: await readCsv(dir, ['ブランド.csv', 'brands.csv']),
      units: await readCsv(dir, ['ユニット.csv', 'units.csv']),
      items: await readCsv(dir, ['呼称.csv', 'items.csv']),
    });
  }
  const url = option('--url', process.env.PUBLIC_GAS_CALLTABLE_API_URL || '');
  if (!url) throw new Error('--url、--json、--csv-dir のいずれかが必要です。');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`取得に失敗しました: HTTP ${res.status}`);
  return canonicalCallTable(await res.json());
}

let dataset = await loadSource();
const patternsCsv = option('--patterns-csv', '');
if (patternsCsv) {
  const applied = applyCsvCallDetails(dataset, rowsToObjects(await fs.readFile(path.resolve(patternsCsv), 'utf8')));
  dataset = applied.dataset;
  console.log(`CSV の呼称パターン・敬称パターン・備考を ${applied.linked} 件割り当てました`);
}
const summary = `ブランド ${dataset.brands.length} / ユニット ${dataset.units.length} / キャラクター ${dataset.characters.length} / 呼称 ${dataset.items.length}`;
if (dryRun) {
  console.log(`[dry-run] ${summary}`);
} else {
  await writeJson(outPath, dataset, { pretty: true });
  console.log(`${path.relative(process.cwd(), outPath)} を更新しました。${summary}`);
}
