/**
 * DB ごとのインポートスクリプトで共通に使う小さな部品 (列の扱い一覧・JSON入出力・ID)。
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const repoRootOf = () => {
  try {
    return path.resolve(import.meta.dirname, '../..');
  } catch {
    return '';
  }
};

export const REPO_ROOT = repoRootOf();
export const DATA_DIR = path.join(REPO_ROOT || 'src/data', REPO_ROOT ? 'src/data' : '');

let jsonStore = null;

/** 作業環境の保存など、ファイル以外の置き場へ読み書きを切り替える。null でファイルに戻す。 */
export function useJsonStore(store) {
  jsonStore = store;
}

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
  if (jsonStore) return jsonStore.read(file, fallback);
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export async function writeJson(file, data, { pretty = false } = {}) {
  if (jsonStore) return jsonStore.write(file, data, { pretty });
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(data, null, pretty ? 2 : 0)}\n`);
}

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
