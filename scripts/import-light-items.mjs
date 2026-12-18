#!/usr/bin/env node
/**
 * 個別ライトDB (Google スプレッドシートから書き出した CSV、または GAS API) を取り込み、
 * 静的フォールバックデータ src/data/light-items.json / src/data/light-items.meta.json を生成する。
 *
 * 使い方:
 *   npm run import:light-items -- --csv <file.csv>       CSV ファイルから取り込む
 *   npm run import:light-items -- --url <gas-api-url>    GAS Web アプリ URL から取り込む
 *
 * 仕様:
 *   - 英語ヘッダー (id, seriesId, variantType, ...) と日本語ヘッダー (ライトID, 親ID, 振り分け種別, ...) の両方に対応
 *   - 親DB (src/data/lights.json)・ユニットDB (src/data/units.json)・キャラクターDB (src/data/characters.json) と照合して警告を出す
 *   - アイドル別で units / attribute が空欄の行はキャラクターDBから自動補完する
 *   - 電池・ドライバーの上書き列が空欄の行はフィールドを省略し、表示・集計時に親DBの値を継承させる
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, parseArgs, writeJson } from './lib/notion-import.mjs';
import { keepManual } from './lib/manual-records.mjs';

const HEADER_ALIASES = {
  id: 'id',
  ライトid: 'id',
  'ライトID': 'id',
  seriesid: 'seriesId',
  親id: 'seriesId',
  '親ID': 'seriesId',
  親シリーズid: 'seriesId',
  seriesname: 'seriesName',
  親シリーズ名: 'seriesName',
  varianttype: 'variantType',
  振り分け種別: 'variantType',
  振り分け: 'variantType',
  label: 'label',
  個別名: 'label',
  表示名: 'label',
  name: 'name',
  正式名: 'name',
  商品名: 'name',
  units: 'units',
  unit: 'units',
  対象ユニット: 'units',
  ユニット: 'units',
  characters: 'characters',
  character: 'characters',
  対象キャラクター: 'characters',
  対象アイドル: 'characters',
  キャラクター: 'characters',
  アイドル: 'characters',
  attribute: 'attribute',
  対象属性: 'attribute',
  属性: 'attribute',
  color: 'color',
  カラー: 'color',
  発光色: 'color',
  batterytype: 'batteryType',
  電池上書き: 'batteryType',
  電池型番上書き: 'batteryType',
  batterycount: 'batteryCount',
  電池必要数上書き: 'batteryCount',
  必要数上書き: 'batteryCount',
  batteries: 'batteries',
  needsdriver: 'needsDriver',
  ドライバー上書き: 'needsDriver',
  要ドライバー上書き: 'needsDriver',
  order: 'order',
  並び順: 'order',
  shopurl: 'shopUrl',
  商品url: 'shopUrl',
  '商品URL': 'shopUrl',
  url: 'shopUrl',
  note: 'note',
  備考: 'note',
};

const VALID_VARIANTS = new Set(['ユニット', 'アイドル', '属性', 'その他']);

/** RFC 4180 準拠の CSV パーサ (BOM 除去、改行・カンマ含む引用セル対応) */
function parseCsv(text) {
  const src = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== '')) rows.push(row);
  if (rows.length === 0) return [];

  const headers = rows[0].map((h) => {
    const raw = h.trim();
    return HEADER_ALIASES[raw] ?? HEADER_ALIASES[raw.toLowerCase()] ?? raw;
  });

  return rows.slice(1).map((cols) => {
    const obj = {};
    headers.forEach((key, idx) => {
      if (!key) return;
      obj[key] = cols[idx] ?? '';
    });
    return obj;
  });
}

const str = (v) => (v == null ? '' : String(v).trim());

function toList(v) {
  if (Array.isArray(v)) return [...new Set(v.map(str).filter(Boolean))];
  return [...new Set(str(v).split(/[,、，]/).map((s) => s.trim()).filter(Boolean))];
}

function parseTriBool(v) {
  if (v === true) return true;
  if (v === false) return false;
  const s = str(v).toLowerCase();
  if (!s) return undefined;
  if (['true', 'yes', '1', '○', '要', 'あり'].includes(s)) return true;
  if (['false', 'no', '0', '×', '不要', 'なし'].includes(s)) return false;
  return undefined;
}

function parseOptionalNumber(v) {
  const s = str(v).replace(/,/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function sanitizeUrl(v) {
  const s = str(v);
  if (!s) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}

function normalizeVariant(v, { units, characters, attribute }) {
  const s = str(v);
  if (VALID_VARIANTS.has(s)) return s;
  if (s === '個人' || s === 'キャラ' || s === 'キャラクター') return 'アイドル';
  if (characters.length > 0) return 'アイドル';
  if (units.length > 0) return 'ユニット';
  if (attribute) return '属性';
  return 'その他';
}

function remapRowKeys(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw || {})) {
    const key = HEADER_ALIASES[k.trim()] ?? HEADER_ALIASES[k.trim().toLowerCase()] ?? k.trim();
    out[key] = v;
  }
  return out;
}

async function loadRawRows({ csvPath, url }) {
  if (csvPath) {
    const text = await fs.readFile(csvPath, 'utf8');
    return { source: `csv:${path.basename(csvPath)}`, rows: parseCsv(text) };
  }
  const targetUrl = url || process.env.PUBLIC_GAS_LIGHT_ITEMS_API_URL || '';
  if (!targetUrl) {
    throw new Error('取り込み元を指定してください: --csv <file.csv> または --url <gas-api-url>');
  }
  const res = await fetch(targetUrl);
  if (!res.ok) throw new Error(`GAS API の取得に失敗しました: HTTP ${res.status}`);
  const data = await res.json();
  const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : Array.isArray(data?.data) ? data.data : [];
  return { source: 'gas-api', rows: list.map(remapRowKeys) };
}

async function main() {
  const { option } = parseArgs();
  const csvPath = option('--csv', '');
  const url = option('--url', '');
  const sourceNote = option('--note', '');

  const [lights, units, characters, loaded] = await Promise.all([
    fs.readFile(path.join(DATA_DIR, 'lights.json'), 'utf8').then(JSON.parse),
    fs.readFile(path.join(DATA_DIR, 'units.json'), 'utf8').then(JSON.parse),
    fs.readFile(path.join(DATA_DIR, 'characters.json'), 'utf8').then(JSON.parse),
    loadRawRows({ csvPath, url }),
  ]);

  const seriesIndex = new Map(lights.map((l, i) => [l.id, { entry: l, idx: i }]));
  const unitMap = new Map(units.map((u) => [u.name, u]));
  const charMap = new Map(characters.map((c) => [c.name, c]));

  const warnings = [];
  const warn = (m) => {
    warnings.push(m);
    console.warn(`警告: ${m}`);
  };

  const seenIds = new Set();
  const items = [];

  loaded.rows.forEach((raw, rowIdx) => {
    const rowNo = rowIdx + 2; // ヘッダー行が1行目
    const id = str(raw.id);
    const seriesId = str(raw.seriesId);
    if (!id || !seriesId) {
      warn(`行 ${rowNo}: id または seriesId が空のためスキップしました`);
      return;
    }
    if (seenIds.has(id)) {
      warn(`行 ${rowNo}: 重複する id "${id}" をスキップしました`);
      return;
    }
    seenIds.add(id);

    if (!seriesIndex.has(seriesId)) {
      warn(`行 ${rowNo} (${id}): 親ライト種別DBに存在しない seriesId "${seriesId}" のためスキップしました`);
      return;
    }

    const charactersList = toList(raw.characters);
    let unitsList = toList(raw.units);
    let attribute = str(raw.attribute);

    for (const cName of charactersList) {
      const ch = charMap.get(cName);
      if (!ch) {
        warn(`行 ${rowNo} (${id}): キャラクターDBに未登録の名前 "${cName}"`);
        continue;
      }
      if (unitsList.length === 0 && Array.isArray(ch.units)) {
        unitsList = [...ch.units];
      }
      if (!attribute && ch.attribute) {
        attribute = ch.attribute;
      }
    }

    for (const uName of unitsList) {
      if (!unitMap.has(uName)) {
        warn(`行 ${rowNo} (${id}): ユニットDBに未登録のユニット名 "${uName}"`);
      }
    }

    const variantType = normalizeVariant(raw.variantType, {
      units: unitsList,
      characters: charactersList,
      attribute,
    });

    const name = str(raw.name);
    const label = str(raw.label) || charactersList[0] || unitsList[0] || attribute || name;

    let order = parseOptionalNumber(raw.order);
    if (order == null) {
      if (charactersList[0] && charMap.get(charactersList[0])?.no != null) {
        order = charMap.get(charactersList[0]).no;
      } else if (unitsList[0] && unitMap.get(unitsList[0])?.no != null) {
        order = unitMap.get(unitsList[0]).no;
      } else {
        order = 9999;
      }
    }

    const rawUrl = str(raw.shopUrl);
    const shopUrl = sanitizeUrl(rawUrl);
    if (rawUrl && !shopUrl) {
      warn(`行 ${rowNo} (${id}): 不正な商品URL "${rawUrl}" を除外しました`);
    }

    // 電池上書き (未入力ならプロパティを省略し親DBから継承)
    let batteries;
    if (Array.isArray(raw.batteries) && raw.batteries.length > 0) {
      batteries = raw.batteries
        .map((b) => ({ type: str(b?.type), count: parseOptionalNumber(b?.count) ?? 0 }))
        .filter((b) => b.type);
      if (batteries.length === 0) batteries = undefined;
    } else {
      const bType = str(raw.batteryType);
      if (bType) {
        batteries = [{ type: bType, count: parseOptionalNumber(raw.batteryCount) ?? 0 }];
      }
    }

    const needsDriver = parseTriBool(raw.needsDriver);

    const item = {
      id,
      seriesId,
      name,
      label,
      variantType,
      units: unitsList,
      characters: charactersList,
      attribute,
      color: str(raw.color),
      ...(batteries ? { batteries } : {}),
      ...(needsDriver !== undefined ? { needsDriver } : {}),
      order,
      shopUrl,
      note: str(raw.note),
    };
    items.push(item);
  });

  items.sort((a, b) => {
    const sa = seriesIndex.get(a.seriesId)?.idx ?? 9999;
    const sb = seriesIndex.get(b.seriesId)?.idx ?? 9999;
    if (sa !== sb) return sa - sb;
    if (a.order !== b.order) return a.order - b.order;
    return a.id.localeCompare(b.id, 'ja');
  });

  const coveredSeries = [...new Set(items.map((i) => i.seriesId))];
  const variantCounts = {};
  for (const it of items) variantCounts[it.variantType] = (variantCounts[it.variantType] || 0) + 1;

  const meta = {
    source: loaded.source,
    ...(sourceNote ? { note: sourceNote } : {}),
    fetchedAt: new Date().toISOString(),
    count: items.length,
    seriesCovered: coveredSeries.length,
    totalSeries: lights.length,
    variantCounts,
    warnings,
  };

  await keepManual({ lightItems: items });
  await writeJson(path.join(DATA_DIR, 'light-items.json'), items);
  await writeJson(path.join(DATA_DIR, 'light-items.meta.json'), meta);

  console.log(`取り込み完了: ${items.length} 件 (対象シリーズ ${coveredSeries.length}/${lights.length})`);
  console.log('  内訳:', variantCounts);
  if (warnings.length) console.log(`  警告: ${warnings.length} 件`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
