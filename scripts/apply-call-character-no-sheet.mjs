/**
 * No シートの値がある行だけ、呼称表キャラクターの `no` を上書きする。
 * 空欄の No は既存値を消さない。シートに無い No は作らない。
 *
 *   npm run apply:call-character-nos
 *   npm run apply:call-character-nos:check
 *   node scripts/apply-call-character-no-sheet.mjs --csv path.csv --dry-run
 *   node scripts/apply-call-character-no-sheet.mjs --check
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, writeJson } from './lib/notion-import.mjs';
import { parseNum, parseSheetCsv } from './lib/sheets-csv.mjs';

const SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1FSSwZxzKEat74LBpexTgTgTiQvAR94Vq1_mNFlrU5iE/export?format=csv&gid=1116228976';

const norm = (value) => String(value ?? '').replace(/[\s\u3000]+/g, '');
const text = (value) => String(value ?? '').trim();

function sheetName(row) {
  return text(row['キャラクター名'] || row['名前']);
}

function sheetNoRaw(row) {
  return text(row['No'] ?? row['no']);
}

function brandIdsOf(label, brands) {
  const names = text(label)
    .split(/[,、]/)
    .map((part) => part.trim())
    .filter(Boolean);
  const ids = [];
  for (const name of names) {
    const brand = brands.find((row) => row.name === name || row.shortName === name);
    if (!brand) throw new Error(`ブランドが見つかりません: ${name}`);
    if (!ids.includes(brand.id)) ids.push(brand.id);
  }
  return ids;
}

function nameHits(row, characters) {
  const name = norm(sheetName(row));
  if (!name) return [];
  return characters.filter((character) => norm(character.name) === name);
}

/** No が直前以下に戻ったらブランドの区切りとみなす */
export function splitNoGroups(rows) {
  const groups = [];
  let current = [];
  let prevNo = null;
  for (const row of rows) {
    const raw = sheetNoRaw(row);
    const n = raw ? parseNum(raw) : null;
    if (current.length && n !== null && prevNo !== null && n <= prevNo) {
      groups.push(current);
      current = [];
    }
    current.push(row);
    if (n !== null) prevNo = n;
  }
  if (current.length) groups.push(current);
  return groups;
}

function groupBrandIds(groupRows, characters, brands) {
  const ids = new Set();
  for (const row of groupRows) {
    if (text(row['ブランド'])) {
      for (const id of brandIdsOf(row['ブランド'], brands)) ids.add(id);
      continue;
    }
    const hits = nameHits(row, characters);
    if (hits.length === 1) {
      for (const id of hits[0].brandIds || []) ids.add(id);
    }
  }
  return ids;
}

function matchCharacters(row, characters, brands, inferredBrandIds) {
  const hits = nameHits(row, characters);
  if (hits.length <= 1) return hits;
  if (text(row['ブランド'])) {
    const wanted = new Set(brandIdsOf(row['ブランド'], brands));
    const branded = hits.filter((character) => (character.brandIds || []).some((id) => wanted.has(id)));
    return branded.length ? branded : hits;
  }
  if (inferredBrandIds.size) {
    const branded = hits.filter((character) => (character.brandIds || []).some((id) => inferredBrandIds.has(id)));
    if (branded.length) return branded;
  }
  return hits;
}

export function applyCallCharacterNoSheet(dataset, rows) {
  const characters = dataset.characters || [];
  const brands = dataset.brands || [];
  const summary = { updated: 0, skipped: 0, unchanged: 0, unmatched: [], ambiguous: [] };

  for (const group of splitNoGroups(rows)) {
    const inferredBrandIds = groupBrandIds(group, characters, brands);
    for (const row of group) {
      const name = sheetName(row);
      if (!name) {
        summary.skipped += 1;
        continue;
      }
      const raw = sheetNoRaw(row);
      if (!raw) {
        summary.skipped += 1;
        continue;
      }
      const no = parseNum(raw);
      if (no === null) throw new Error(`${name} の No が数値ではありません: ${raw}`);

      const hits = matchCharacters(row, characters, brands, inferredBrandIds);
      if (!hits.length) {
        summary.unmatched.push(name);
        continue;
      }
      if (hits.length > 1) {
        summary.ambiguous.push(`${name}: ${hits.map((hit) => hit.id).join(', ')}`);
        continue;
      }

      const character = hits[0];
      if (character.no === no) {
        summary.unchanged += 1;
        continue;
      }
      character.no = no;
      summary.updated += 1;
    }
  }
  return summary;
}

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] || '' : '';
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const csvPath = option('--csv');
  const check = process.argv.includes('--check');
  const dryRun = check || process.argv.includes('--dry-run');
  const csvText = csvPath
    ? fs.readFileSync(path.resolve(csvPath), 'utf8')
    : await fetch(SHEET_URL).then(async (res) => {
        if (!res.ok) throw new Error(`シートを取得できませんでした: HTTP ${res.status}`);
        return res.text();
      });
  const parsed = parseSheetCsv(csvText);
  const file = path.join(DATA_DIR, 'call-table.json');
  const dataset = JSON.parse(fs.readFileSync(file, 'utf8'));
  const summary = applyCallCharacterNoSheet(dataset, parsed.rows);
  if (!dryRun) await writeJson(file, dataset, { pretty: true });
  console.log(
    `${check ? '[check] ' : dryRun ? '[dry-run] ' : ''}更新 ${summary.updated} 人 / 変更なし ${summary.unchanged} / スキップ ${summary.skipped}`,
  );
  if (summary.unmatched.length) console.log(`未一致: ${summary.unmatched.join('、')}`);
  if (summary.ambiguous.length) console.log(`同名のため未反映: ${summary.ambiguous.join('、')}`);
  if (summary.unmatched.length || summary.ambiguous.length || (check && summary.updated)) {
    process.exitCode = 1;
  }
}
