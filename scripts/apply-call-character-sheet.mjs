/**
 * キャラクターシートの入力がある項目だけを、呼称表の既存キャラクターへ上書きする。
 * 空欄は既存の値を消さない。シンデレラの CV 空欄も上書きしない。
 *
 *   npm run apply:call-characters
 *   npm run apply:call-characters:check
 *   node scripts/apply-call-character-sheet.mjs --csv path.csv --dry-run
 *   node scripts/apply-call-character-sheet.mjs --check
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, writeJson } from './lib/notion-import.mjs';
import { parseNum, parseSheetCsv, sanitizeHttpUrl } from './lib/sheets-csv.mjs';

const SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1FSSwZxzKEat74LBpexTgTgTiQvAR94Vq1_mNFlrU5iE/export?format=csv&gid=1529472671';

const norm = (value) => String(value ?? '').replace(/[\s\u3000]+/g, '');
const text = (value) => String(value ?? '').trim();

const TEXT_FIELDS = [
  ['よみがな', 'reading'],
  ['ローマ字表記', 'romaji'],
  ['CV', 'cv'],
  ['キャラクタータイプ', 'type'],
  ['利き手', 'handedness'],
  ['年齢特殊', 'ageLabel'],
  ['血液型', 'bloodType'],
  ['出身地', 'birthplace'],
  ['趣味', 'hobby'],
  ['特技', 'skill'],
  ['好きなもの', 'likes'],
  ['所属', 'affiliation'],
  ['所属（その他）', 'otherAffiliation'],
  ['備考', 'note'],
  ['スリーサイズ(B)(特殊表記）', 'bustLabel'],
  ['スリーサイズ(W)(特殊表記）', 'waistLabel'],
  ['スリーサイズ(H)(特殊表記）', 'hipLabel'],
  ['星座(特殊表記）', 'zodiacLabel'],
  ['属性', 'attribute'],
];

const NUMBER_FIELDS = [
  ['年齢', 'age'],
  ['誕生日（月）', 'birthMonth'],
  ['誕生日（日）', 'birthDay'],
  ['身長', 'height'],
  ['体重', 'weight'],
  ['スリーサイズ(B)', 'bust'],
  ['スリーサイズ(W)', 'waist'],
  ['スリーサイズ(H)', 'hip'],
  ['学年', 'grade'],
  ['No', 'no'],
];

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

function resolveRelated(label, characters, self) {
  const ids = [];
  const missing = [];
  for (const part of text(label).split(/[,、]/)) {
    const name = part.trim();
    if (!name) continue;
    const hits = characters.filter((row) => norm(row.name) === norm(name));
    const sameBrand = hits.filter((row) => (row.brandIds || []).some((id) => (self.brandIds || []).includes(id)));
    const picked = hits.length === 1 ? hits[0] : sameBrand.length === 1 ? sameBrand[0] : null;
    if (!picked) {
      missing.push(name);
      continue;
    }
    if (picked.id !== self.id && !ids.includes(picked.id)) ids.push(picked.id);
  }
  return { ids, missing };
}

function matchCharacters(row, characters, brands) {
  const name = norm(row['名前']);
  const hits = characters.filter((character) => norm(character.name) === name);
  if (!text(row['ブランド'])) return hits;
  const wanted = new Set(brandIdsOf(row['ブランド'], brands));
  return hits.filter((character) => (character.brandIds || []).some((id) => wanted.has(id)));
}

export function applyCallCharacterSheet(dataset, rows) {
  const characters = dataset.characters || [];
  const brands = dataset.brands || [];
  const summary = { updated: 0, skipped: 0, fields: 0, unmatched: [], ambiguous: [], missingRelated: [] };

  for (const row of rows) {
    const name = text(row['名前']);
    if (!name) {
      summary.skipped += 1;
      continue;
    }
    const hits = matchCharacters(row, characters, brands);
    if (!hits.length) {
      summary.unmatched.push(name);
      continue;
    }
    if (hits.length > 1) summary.ambiguous.push(`${name}: ${hits.map((hit) => hit.id).join(', ')}`);

    for (const character of hits) {
      let changed = 0;
      const set = (key, value) => {
        if (value === '' || value === null || value === undefined) return;
        if (Array.isArray(value) && value.length === 0) return;
        const prev = character[key];
        const same = Array.isArray(value) ? JSON.stringify(prev || []) === JSON.stringify(value) : prev === value;
        if (same) return;
        character[key] = value;
        changed += 1;
      };

      if (text(row['名前']) && text(row['名前']) !== character.name) set('name', text(row['名前']));
      for (const [column, key] of TEXT_FIELDS) set(key, text(row[column]));
      for (const [column, key] of NUMBER_FIELDS) {
        const raw = text(row[column]);
        if (!raw) continue;
        const n = parseNum(raw);
        if (n === null) throw new Error(`${name} の ${column} が数値ではありません: ${raw}`);
        set(key, n);
      }
      const weightLabel = text(row['体重（特殊表記）']) || text(row['体重(特殊表記）']);
      set('weightLabel', weightLabel);
      if (text(row['ブランド'])) set('brandIds', brandIdsOf(row['ブランド'], brands));
      if (text(row['関連キャラクター'])) {
        const related = resolveRelated(row['関連キャラクター'], characters, character);
        for (const miss of related.missing) summary.missingRelated.push(`${name}: ${miss}`);
        set('relatedIds', related.ids);
      }
      const color = text(row['個人カラーコード']).replace(/^#/, '');
      if (color) {
        if (!/^[0-9a-fA-F]{6}$/.test(color)) throw new Error(`${name} の個人カラーコードが不正です: ${color}`);
        set('color', `#${color.toLowerCase()}`);
      }
      const official = text(row['公式紹介ページ']);
      if (official) {
        const parsed = sanitizeHttpUrl(official);
        if (parsed.invalid || !parsed.value) throw new Error(`${name} の公式紹介ページが不正です: ${official}`);
        set('officialUrl', parsed.value);
      }
      if (changed) {
        summary.updated += 1;
        summary.fields += changed;
      }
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
  const summary = applyCallCharacterSheet(dataset, parsed.rows);
  if (!dryRun) await writeJson(file, dataset, { pretty: true });
  console.log(
    `${check ? '[check] ' : dryRun ? '[dry-run] ' : ''}更新 ${summary.updated} 人 / 項目 ${summary.fields} / 名前なし ${summary.skipped}`,
  );
  if (summary.unmatched.length) console.log(`未一致: ${summary.unmatched.join('、')}`);
  if (summary.ambiguous.length) console.log(`同名のため両方へ反映: ${summary.ambiguous.join('、')}`);
  if (summary.missingRelated.length) console.log(`関連キャラクター未解決: ${summary.missingRelated.join('、')}`);
  if (summary.unmatched.length || summary.missingRelated.length || (check && summary.fields)) {
    process.exitCode = 1;
  }
}
