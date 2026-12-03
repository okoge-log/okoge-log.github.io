#!/usr/bin/env node
/**
 * 親ライト種別DB (src/data/lights.json) とユニットDB / キャラクターDBから、
 * Google スプレッドシートへそのまま貼り付けられる「個別ライトDB」の叩き台 CSV を生成する。
 *
 * 使い方:
 *   npm run lights:seed-csv                                    全37シリーズ分の叩き台を image-out/light-items-seed.csv に出力
 *   npm run lights:seed-csv -- --sample                        動作確認用の代表5シリーズだけ出力
 *   npm run lights:seed-csv -- --series c122c96b766a,db01ec70fc45 --out /tmp/seed.csv
 *   npm run lights:seed-csv -- --out -                         標準出力へ書き出し
 *
 * 出力列 (1行目ヘッダー = GAS JSON キーと同じ):
 *   id, seriesId, seriesName, variantType, label, name, units, characters, attribute,
 *   color, batteryType, batteryCount, needsDriver, order, shopUrl, note
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, parseArgs } from './lib/notion-import.mjs';
import { IMAGE_OUT_DIR } from './lib/page-images.mjs';

export const CSV_HEADERS = [
  'id',
  'seriesId',
  'seriesName',
  'variantType',
  'label',
  'name',
  'units',
  'characters',
  'attribute',
  'color',
  'batteryType',
  'batteryCount',
  'needsDriver',
  'order',
  'shopUrl',
  'note',
];

/** 動作確認用の代表5シリーズ (ユニット / アイドル / 属性 / その他 / 要ドライバー) */
const SAMPLE_SERIES_IDS = [
  'c122c96b766a', // 10th ユニットコンサートライト (ユニット16)
  'efcfe219bb74', // 10th 個人コンサートライト (アイドル49)
  'db01ec70fc45', // プロミ 2019 コンサートライト (属性3)
  'd4721475c7e7', // MOIW2025 公式マルチカラーライト (その他1)
  'f3714fc46d97', // 八景島シーパラダイス イワシイリュージョンバングル (その他1・要ドライバー)
];

/** 既存ユニットDBの色名 → 目安カラーコード (必要に応じてスプレッドシート側で調整) */
const UNIT_COLOR_HEX = {
  green: '#22c55e',
  orange: '#f97316',
  yellow: '#eab308',
  blue: '#38bdf8',
  purple: '#a855f7',
  red: '#ef4444',
  pink: '#ec4899',
  brown: '#92400e',
  gray: '#64748b',
  default: '',
};

/**
 * 親DBの type だけでは判定できない既知の特殊展開 (実商品確認済み)。
 * ユーザーはスプレッドシート上で他のシリーズの展開方式も自由に修正できる。
 */
const SERIES_OVERRIDES = {
  // プロミ2019 公式コンサートライト: 実商品は属性3本セット (フィジカル/インテリ/メンタル各1本、各LR44×3)
  db01ec70fc45: {
    mode: 'attribute',
    shopUrl: 'https://shop.asobistore.jp/products/detail/134342-00-00-00',
    note: '属性3本セットの1本',
  },
};

const ATTRIBUTE_PRESETS = [
  { name: 'フィジカル', color: '#ef4444', order: 1 },
  { name: 'インテリ', color: '#2563eb', order: 2 },
  { name: 'メンタル', color: '#eab308', order: 3 },
];

/** 確認済み個別商品URLサンプル (叩き台に例として含める) */
const ITEM_SHOP_EXAMPLES = {
  'efcfe219bb74-c04': 'https://shop.asobistore.jp/products/detail/217837-00-00-0t_as_sp', // 10th 個人 天道 輝
};

const pad2 = (n) => String(n).padStart(2, '0');
const oneLine = (s) => String(s ?? '').replace(/\s*\n+\s*/g, ' ').trim();

function csvCell(value) {
  const s = String(value ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildRowsForSeries(series, idolUnits, idols) {
  const seriesName = oneLine(series.shortName || series.name);
  const override = SERIES_OVERRIDES[series.id];

  if (override?.mode === 'attribute') {
    return ATTRIBUTE_PRESETS.map((attr) => ({
      id: `${series.id}-a${pad2(attr.order)}`,
      seriesId: series.id,
      seriesName,
      variantType: '属性',
      label: attr.name,
      name: '',
      units: '',
      characters: '',
      attribute: attr.name,
      color: attr.color,
      batteryType: '',
      batteryCount: '',
      needsDriver: '',
      order: attr.order,
      shopUrl: override.shopUrl || '',
      note: override.note || '',
    }));
  }

  if (series.type === 'ユニット') {
    return idolUnits.map((u, idx) => {
      const no = Number.isFinite(u.no) ? u.no : idx + 1;
      const id = `${series.id}-u${pad2(no)}`;
      return {
        id,
        seriesId: series.id,
        seriesName,
        variantType: 'ユニット',
        label: u.name,
        name: '',
        units: u.name,
        characters: '',
        attribute: '',
        color: UNIT_COLOR_HEX[u.color] ?? '',
        batteryType: '',
        batteryCount: '',
        needsDriver: '',
        order: no,
        shopUrl: ITEM_SHOP_EXAMPLES[id] ?? '',
        note: '',
      };
    });
  }

  if (series.type === '個人') {
    return idols.map((c, idx) => {
      const no = Number.isFinite(c.no) ? c.no : idx + 1;
      const id = `${series.id}-c${pad2(no)}`;
      return {
        id,
        seriesId: series.id,
        seriesName,
        variantType: 'アイドル',
        label: c.name,
        name: '',
        units: Array.isArray(c.units) ? c.units.join(',') : '',
        characters: c.name,
        attribute: c.attribute || '',
        color: '',
        batteryType: '',
        batteryCount: '',
        needsDriver: '',
        order: no,
        shopUrl: ITEM_SHOP_EXAMPLES[id] ?? '',
        note: '',
      };
    });
  }

  // その他 (単一商品)
  const id = `${series.id}-01`;
  return [
    {
      id,
      seriesId: series.id,
      seriesName,
      variantType: 'その他',
      label: seriesName,
      name: series.name,
      units: '',
      characters: '',
      attribute: '',
      color: '',
      batteryType: '',
      batteryCount: '',
      needsDriver: '',
      order: 1,
      shopUrl: ITEM_SHOP_EXAMPLES[id] ?? '',
      note: '',
    },
  ];
}

async function main() {
  const { option, flag } = parseArgs();
  const useSample = flag('--sample');
  const seriesOpt = option('--series', '');
  const outOpt = option('--out', path.join(IMAGE_OUT_DIR, 'light-items-seed.csv'));

  const [lights, units, characters] = await Promise.all([
    fs.readFile(path.join(DATA_DIR, 'lights.json'), 'utf8').then(JSON.parse),
    fs.readFile(path.join(DATA_DIR, 'units.json'), 'utf8').then(JSON.parse),
    fs.readFile(path.join(DATA_DIR, 'characters.json'), 'utf8').then(JSON.parse),
  ]);

  const idolUnits = units
    .filter((u) => u.name !== '315プロダクション')
    .sort((a, b) => (a.no ?? 999) - (b.no ?? 999));
  const idols = characters
    .filter((c) => c.hasIdolNo || c.attribute)
    .sort((a, b) => (a.no ?? 999) - (b.no ?? 999));

  let targetSeries = lights;
  if (seriesOpt) {
    const ids = new Set(seriesOpt.split(',').map((s) => s.trim()).filter(Boolean));
    targetSeries = lights.filter((l) => ids.has(l.id));
    const missing = [...ids].filter((id) => !lights.some((l) => l.id === id));
    if (missing.length) console.warn(`警告: lights.json に見つからない seriesId: ${missing.join(', ')}`);
  } else if (useSample) {
    const ids = new Set(SAMPLE_SERIES_IDS);
    targetSeries = lights.filter((l) => ids.has(l.id));
  }

  const rows = [];
  for (const s of targetSeries) {
    rows.push(...buildRowsForSeries(s, idolUnits, idols));
  }

  const lines = [
    CSV_HEADERS.join(','),
    ...rows.map((r) => CSV_HEADERS.map((h) => csvCell(r[h])).join(',')),
  ];
  const csv = `\uFEFF${lines.join('\r\n')}\r\n`;

  if (outOpt === '-') {
    process.stdout.write(csv);
    return;
  }

  await fs.mkdir(path.dirname(outOpt), { recursive: true });
  await fs.writeFile(outOpt, csv, 'utf8');
  console.log(`叩き台 CSV を出力しました: ${outOpt}`);
  console.log(`  対象シリーズ: ${targetSeries.length} 件 / 生成行数: ${rows.length} 行`);
  console.log('  次の手順: Google スプレッドシートにインポートして精査・編集後、GAS で公開するか CSV を npm run import:light-items -- --csv <file> で取り込んでください。');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
