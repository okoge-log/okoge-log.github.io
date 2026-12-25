#!/usr/bin/env node
/**
 * キャラクターDBの好き・苦手の文字列を、好き＆嫌いの一覧 src/data/preferences.json にする。
 * 既にある一覧は残し、足りない項目だけ末尾に足す。
 *
 *   npm run migrate:preferences
 *   npm run migrate:preferences -- --dry-run
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, parseArgs, readJson, writeJson } from './lib/notion-import.mjs';
import { migratePreferences } from './lib/call-lists.mjs';

async function main() {
  const { option, flag } = parseArgs(process.argv.slice(2));
  const dryRun = flag('--dry-run');
  const file = path.join(DATA_DIR, 'preferences.json');
  const preferences = await readJson(file, []);
  const charactersRaw = await readJson(path.join(DATA_DIR, 'characters.json'), []);
  const characters = Array.isArray(charactersRaw) ? charactersRaw : charactersRaw.characters || [];
  const call = await readJson(path.join(DATA_DIR, 'call-table.json'), { characters: [] });
  const notesFile = option('--notes', '');
  const notes = notesFile ? await readJson(path.resolve(notesFile), []) : [];
  const next = migratePreferences({
    preferences: Array.isArray(preferences) ? preferences : [],
    characters,
    callCharacters: call.characters || [],
    notes: Array.isArray(notes) ? notes : [],
  });
  if (!dryRun) await writeJson(file, next, { pretty: true });
  console.log(`${dryRun ? '[dry-run] ' : ''}好き＆嫌い ${next.length} 件（追加 ${next.length - (Array.isArray(preferences) ? preferences.length : 0)} 件）`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
