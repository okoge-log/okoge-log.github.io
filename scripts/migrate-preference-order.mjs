#!/usr/bin/env node
/**
 * 好き＆嫌いの order を、キャラクター内の各カテゴリごとに 0 から振り直す。
 *
 *   node scripts/migrate-preference-order.mjs
 *   node scripts/migrate-preference-order.mjs --dry-run
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, parseArgs, readJson, writeJson } from './lib/notion-import.mjs';
import { comparePreferenceRows, PREFERENCE_CATEGORIES } from './lib/call-lists.mjs';

function renumber(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = `${row.character}\0${row.category}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const out = rows.map((row) => ({ ...row }));
  for (const group of groups.values()) {
    group.sort(comparePreferenceRows);
    group.forEach((row, order) => {
      const index = out.findIndex((item) => item.id === row.id);
      if (index >= 0) out[index] = { ...out[index], order };
    });
  }
  return out;
}

async function main() {
  const { flag } = parseArgs(process.argv.slice(2));
  const dryRun = flag('--dry-run');
  const file = path.join(DATA_DIR, 'preferences.json');
  const rows = await readJson(file, []);
  const next = renumber(Array.isArray(rows) ? rows : []);
  let changed = 0;
  for (let i = 0; i < next.length; i += 1) {
    if (Number(next[i]?.order) !== Number(rows[i]?.order)) changed += 1;
  }
  if (!dryRun) await writeJson(file, next, { pretty: true });
  console.log(
    `${dryRun ? '[dry-run] ' : ''}好き＆嫌い ${next.length} 件。カテゴリ別 order を ${changed} 行で更新（${PREFERENCE_CATEGORIES.join(' / ')}）`,
  );
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}