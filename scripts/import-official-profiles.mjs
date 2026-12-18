/**
 * 呼称表キャラ一覧（スプレッドシート先頭シート）の「公式紹介ページ」を
 * characters.json の officialUrl へ名前で写す。
 *
 *   npm run import:official-profiles
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHEET_ID = '1FSSwZxzKEat74LBpexTgTgTiQvAR94Vq1_mNFlrU5iE';
const CSV_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv`;
const OUT = path.join(ROOT, 'src/data/characters.json');

const nameKey = (name) => String(name || '').normalize('NFKC').replace(/[\s\u3000]+/g, '');

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (c !== '\r') cell += c;
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const res = await fetch(CSV_URL, { redirect: 'follow' });
if (!res.ok) {
  console.error(`呼称表キャラ一覧の取得に失敗しました (${res.status})`);
  process.exit(1);
}
const rows = parseCsv(await res.text());
const header = rows[0] || [];
const nameCol = header.indexOf('名前');
const urlCol = header.indexOf('公式紹介ページ');
if (nameCol < 0 || urlCol < 0) {
  console.error('先頭シートに「名前」または「公式紹介ページ」がありません');
  process.exit(1);
}

const urls = new Map();
for (const row of rows.slice(1)) {
  const name = nameKey(row[nameCol]);
  const url = String(row[urlCol] || '').trim();
  if (!name || !url) continue;
  if (!/^https?:\/\//.test(url)) {
    console.warn(`URL ではないため無視: ${row[nameCol]} ${url}`);
    continue;
  }
  urls.set(name, url);
}

const characters = JSON.parse(fs.readFileSync(OUT, 'utf8'));
let set = 0;
let cleared = 0;
const missing = [];
for (const character of characters) {
  const url = urls.get(nameKey(character.name)) || '';
  if (url) {
    const next = {};
    let placed = false;
    for (const [key, value] of Object.entries(character)) {
      if (key === 'officialUrl') continue;
      if (key === 'notionUrl' && !placed) {
        next.officialUrl = url;
        placed = true;
      }
      next[key] = value;
    }
    if (!placed) next.officialUrl = url;
    if (character.officialUrl !== url) set++;
    Object.keys(character).forEach((key) => delete character[key]);
    Object.assign(character, next);
  } else if (character.officialUrl) {
    delete character.officialUrl;
    cleared++;
    missing.push(character.name);
  } else missing.push(character.name);
}

fs.writeFileSync(OUT, `${JSON.stringify(characters, null, 2)}\n`);
console.log(`公式紹介ページ: 設定 ${[...characters].filter((c) => c.officialUrl).length} 件 (更新 ${set}) / 削除 ${cleared}`);
if (missing.length) console.log(`一覧に URL が無いキャラクター: ${missing.join('、')}`);
