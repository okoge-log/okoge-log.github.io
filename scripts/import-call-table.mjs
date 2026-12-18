/**
 * 呼称表 GAS の公開 JSON を src/data/call-table.json へ一度取り込む。
 * 以降の正本はこの JSON。再実行は手元の編集を上書きする。
 *
 *   npm run import:call-table
 *
 * URL は環境変数 PUBLIC_GAS_CALLTABLE_API_URL、無ければ .env.local。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, writeJson } from './lib/notion-import.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function envValue(name) {
  const fromEnv = process.env[name]?.trim();
  if (fromEnv) return fromEnv;
  let text = '';
  try {
    text = fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8');
  } catch {
    return '';
  }
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 0 || trimmed.slice(0, eq) !== name) continue;
    return trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
  }
  return '';
}

const url = envValue('PUBLIC_GAS_CALLTABLE_API_URL');
if (!url) {
  console.error('PUBLIC_GAS_CALLTABLE_API_URL がありません');
  process.exit(1);
}

const res = await fetch(url, { redirect: 'follow' });
if (!res.ok) {
  console.error(`呼称表 API の取得に失敗しました (HTTP ${res.status})`);
  process.exit(1);
}
const data = await res.json();
const items = Array.isArray(data.items) ? data.items : Array.isArray(data.entries) ? data.entries : null;
if (!items || !Array.isArray(data.brands) || !Array.isArray(data.units) || !Array.isArray(data.characters)) {
  console.error('呼称表 API の形が { brands, units, characters, items } ではありません');
  process.exit(1);
}

const dataset = {
  version: data.version ?? 2,
  ...(data.updatedAt ? { updatedAt: data.updatedAt } : {}),
  brands: data.brands,
  units: data.units,
  characters: data.characters,
  items,
};
await writeJson(path.join(DATA_DIR, 'call-table.json'), dataset, { pretty: true });
console.log(`call-table.json: 呼称 ${items.length} / キャラ ${data.characters.length} / ブランド ${data.brands.length} / ユニット ${data.units.length}`);
