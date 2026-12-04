/**
 * DB ごとのインポートスクリプトで共通に使う小さな部品 (列の扱い一覧・JSON入出力・ID)。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { isEmptyProp } from './notion-public.mjs';

export const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
export const DATA_DIR = path.join(REPO_ROOT, 'src/data');

export const parseArgs = (argv = process.argv.slice(2)) => ({
  flag: (name) => argv.includes(name),
  option: (name, fallback) => {
    const i = argv.indexOf(name);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
  },
});

export const schemaKey = (schema, name) => Object.entries(schema).find(([, s]) => s.name === name)?.[0];

/** Notion のページIDの末尾12桁 (URL・結合キー用の短いID) */
export const shortId = (id) => String(id || '').replace(/-/g, '').slice(-12);

export async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export async function writeJson(file, data, { pretty = false } = {}) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(data, null, pretty ? 2 : 0)}\n`);
}

/**
 * 列の扱い一覧 (docs/databases.md と *.meta.json 用)。
 * mapping: { 列名: { status: 'migrated'|'derived'|'ignored', field, note } }。
 * mapping に無い列は、数式なら自動で「無視」、それ以外は warn して「未分類」にする。
 */
export function describeProperties(db, mapping, warn = () => {}) {
  const out = [];
  for (const [key, def] of Object.entries(db.schema)) {
    const m = mapping[def.name];
    let status;
    let field;
    let note;
    if (m) {
      ({ status, field, note } = m);
    } else if (def.type === 'formula') {
      status = 'ignored';
      field = '-';
      note = '数式 (表示用に整形された値。素のプロパティから表示側で整形する方針)';
    } else {
      status = 'unclassified';
      field = '-';
      note = '';
      warn(`未分類の列: ${def.name} (${def.type})`);
    }
    const filled = db.rows.filter((r) => !isEmptyProp(r.properties?.[key])).length;
    out.push({ name: def.name, type: def.type, status, field: field ?? '-', note: note ?? '', filled, total: db.rows.length });
  }
  for (const name of Object.keys(mapping)) {
    if (!Object.values(db.schema).some((s) => s.name === name)) warn(`列の定義にあるが DB に存在しない列: ${name}`);
  }
  return out;
}

/** 空文字・null・false・空配列・空オブジェクトのキーを省く (読み込み側の normalize が既定値を補う) */
/** 再取り込み時に JSON 側だけで持つ補助フィールドを id で引き継ぐ (Notion 列が無くても消えない) */
export function preserveFieldById(prevRows, nextRows, field) {
  const map = new Map();
  for (const r of prevRows) {
    const v = r[field];
    if (v) map.set(r.id, v);
  }
  for (const row of nextRows) {
    if (!row[field] && map.has(row.id)) row[field] = map.get(row.id);
  }
}

export function compact(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === '' || v === null || v === undefined || v === false) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const inner = compact(v);
      if (Object.keys(inner).length === 0) continue;
      out[k] = inner;
    } else out[k] = v;
  }
  return out;
}
