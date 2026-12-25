#!/usr/bin/env node
/**
 * 移行用 CSV 3 点から、ライト大種別・個別ライト・カラー対応表を再生成する。
 *
 *   npm run import:lights:csv
 *   npm run import:lights:csv -- --lights-csv <file> --variants-csv <file> --colors-csv <file>
 *
 * 既存 lights.json は名前が一致する行の id と公開画像パスを引き継ぐ。
 * 個別ライト id は DATA_SPEC の `<親12桁>-<連番2桁>`。
 * バリエーション名は colors.json の対応名と突き合わせ、一致した色を color / colors に書く。
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, parseArgs, readJson, writeJson } from './lib/notion-import.mjs';
import { keepManual } from './lib/manual-records.mjs';
import { attachLightSeries } from './lib/light-series.mjs';

const { option } = parseArgs();
const DOWNLOADS = path.join(process.env.HOME || '', 'Downloads');

const warnings = [];
const warn = (m) => {
  warnings.push(m);
  console.warn(`警告: ${m}`);
};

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
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== '')) rows.push(row);
  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((cols) => {
    const obj = {};
    headers.forEach((key, idx) => {
      if (key) obj[key] = cols[idx] ?? '';
    });
    return obj;
  });
}

async function resolveCsv(flag, hint) {
  const given = option(flag, '');
  if (given) return given;
  const files = await fs.readdir(DOWNLOADS);
  const hit = files.find((f) => f.includes(hint) && f.endsWith('.csv'));
  if (!hit) throw new Error(`${DOWNLOADS} に「${hint}」を含む CSV がありません`);
  return path.join(DOWNLOADS, hit);
}

/** スプレッドシートが 315 を連番化した名前と、引用符の漏れを戻す */
function cleanName(raw) {
  let s = String(raw ?? '').normalize('NFC').replace(/^\uFEFF/, '').trim();
  s = s.replace(/^"+/, '').replace(/"+$/, '').trim();
  s = s.replace(/^t315 Production/, '315 Production');
  s = s.replace(/^15 Production presents/, '315 Production presents');
  s = s.replace(/^(\d{3}) Production presents (F[@＠]NTASTIC)/, (all, n, rest) => {
    const num = Number(n);
    return num >= 316 && num <= 399 ? `315 Production presents ${rest}` : all;
  });
  return s.trim();
}

function matchKey(raw) {
  return cleanName(raw)
    .normalize('NFKC')
    .replace(/[＠@]/g, '@')
    .replace(/[～〜]/g, '~')
    .replace(/[‐‑‒–—―−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function splitList(v) {
  return [...new Set(String(v ?? '').split(/[,、，]/).map((s) => s.trim()).filter(Boolean))];
}

function yes(v) {
  return ['yes', 'true', '1', '○'].includes(String(v ?? '').trim().toLowerCase());
}

function toIso(v) {
  const m = String(v ?? '').trim().match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  if (!m) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

function hexId(seed) {
  return crypto.createHash('sha1').update(seed).digest('hex').slice(0, 12);
}

function normalizeHex(v) {
  const s = String(v ?? '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return '';
  return `#${s.toLowerCase()}`;
}

function imageFileName(encoded) {
  const s = String(encoded ?? '').trim();
  if (!s) return '';
  try {
    const decoded = decodeURIComponent(s);
    const base = decoded.split('/').pop() || '';
    return base.trim();
  } catch {
    return '';
  }
}

function labelOf(parts) {
  if (parts.length <= 1) return parts[0] || '';
  if (parts.length <= 3) return parts.join('、');
  return `${parts[0]} ほか${parts.length - 1}`;
}

async function main() {
  const lightsCsv = await resolveCsv('--lights-csv', '必要電池リスト');
  const variantsCsv = await resolveCsv('--variants-csv', 'ライト種類詳細');
  const colorsCsv = await resolveCsv('--colors-csv', 'カラー対応表');
  console.log(`ライト: ${path.basename(lightsCsv)}`);
  console.log(`バリエーション: ${path.basename(variantsCsv)}`);
  console.log(`カラー: ${path.basename(colorsCsv)}`);

  const [lightRows, variantRows, colorRows, prevLights, characters, units] = await Promise.all([
    fs.readFile(lightsCsv, 'utf8').then(parseCsv),
    fs.readFile(variantsCsv, 'utf8').then(parseCsv),
    fs.readFile(colorsCsv, 'utf8').then(parseCsv),
    readJson(path.join(DATA_DIR, 'lights.json'), []),
    readJson(path.join(DATA_DIR, 'characters.json'), []),
    readJson(path.join(DATA_DIR, 'units.json'), []),
  ]);

  const charNames = new Set(characters.map((c) => c.name));
  const unitNames = new Set(units.map((u) => u.name));

  const colors = [];
  const colorByName = new Map();
  const usedColorIds = new Set();
  colorRows.forEach((row, index) => {
    const name = String(row['対応名'] ?? '').trim();
    const kind = String(row['種別'] ?? '').trim();
    const hex = normalizeHex(row['カラーコード']);
    const order = Number(String(row.order ?? index).trim());
    if (!name || !kind || !hex) {
      warn(`カラー対応表の不完全な行をスキップ: ${name || `(${index + 2}行目)`}`);
      return;
    }
    let id = hexId(`color:${kind}:${name}`);
    while (usedColorIds.has(id)) id = hexId(`color:${id}`);
    usedColorIds.add(id);
    const entry = { id, name, kind, hex, order: Number.isFinite(order) ? order : index };
    if (colorByName.has(name)) warn(`カラー対応表の対応名が重複: ${name}`);
    colorByName.set(name, entry);
    colors.push(entry);
  });

  for (const u of units) {
    const hit = colorByName.get(u.name);
    if (!hit || hit.kind !== 'ユニット') warn(`ユニット「${u.name}」に種別「ユニット」のカラーがありません`);
  }
  for (const c of characters) {
    if (!c.hasIdolNo) continue;
    const hit = colorByName.get(c.name);
    if (!hit || hit.kind !== '個人') warn(`アイドル「${c.name}」に種別「個人」のカラーがありません`);
  }

  const prevByKey = new Map();
  for (const light of prevLights) {
    const key = matchKey(light.name);
    const list = prevByKey.get(key) ?? [];
    list.push(light);
    prevByKey.set(key, list);
  }
  const consumedPrev = new Set();
  const usedLightIds = new Set();
  const imageByFile = new Map();
  for (const light of prevLights) {
    const fileKey = (light.imageName || '').normalize('NFC').toLowerCase();
    if (fileKey && light.image && !imageByFile.has(fileKey)) imageByFile.set(fileKey, light.image);
  }

  const lights = lightRows.flatMap((row) => {
    const name = cleanName(row['名前']);
    const batteryType = String(row['電池'] ?? '').trim();
    const count = Number(String(row['必要数'] ?? '').replace(/,/g, ''));
    const kind = String(row['ライト種別'] ?? '').trim();
    // 同名の2行目は LR44×3 のコンサートライトになっていた。正はバングルライトの CR2016×2。
    if (
      name.includes('PM WELCOME TO PLEASURE 315 G@RDEN') &&
      name.includes('バングルライト') &&
      !(batteryType === 'CR2016' && count === 2 && kind === 'バングルライト')
    ) {
      warn(`プロミ2021 バングルライトの誤行を除外（正は CR2016×2）: ${kind || '種別なし'} ${batteryType || '電池なし'}×${Number.isFinite(count) ? count : '?'}`);
      return [];
    }
    return [row];
  }).map((row) => {
    const name = cleanName(row['名前']);
    const batteryType = String(row['電池'] ?? '').trim();
    const count = Number(String(row['必要数'] ?? '').replace(/,/g, ''));
    const kind = String(row['ライト種別'] ?? '').trim();
    if (!name) {
      warn('名前が空のライト行をスキップ');
      return null;
    }
    if (!batteryType || !Number.isFinite(count)) warn(`電池の型番または必要数が空: ${name}`);
    const key = matchKey(name);
    const pool = (prevByKey.get(key) ?? []).filter((p) => !consumedPrev.has(p.id));
    const prev = pool.find((p) => (p.batteries?.[0]?.type || '') === batteryType && (p.kinds?.[0] || '') === kind) || pool[0];
    let id;
    if (prev) {
      id = prev.id;
      consumedPrev.add(prev.id);
    } else {
      id = hexId(`light:${key}:${batteryType}:${kind}:${String(row['略称'] ?? '').trim()}`);
      while (usedLightIds.has(id) || prevLights.some((p) => p.id === id)) id = hexId(`light:${id}`);
    }
    usedLightIds.add(id);
    const fixed = cleanName(row['名前']) !== String(row['名前'] ?? '').trim();
    if (fixed) warn(`ライト名を正規化: 「${String(row['名前']).trim().slice(0, 40)}」→「${name.slice(0, 40)}」`);
    return {
      id,
      name,
      shortName: String(row['略称'] ?? '').trim(),
      kinds: kind ? [kind] : [],
      colorType: String(row['カラータイプ'] ?? '').trim(),
      type: String(row['タイプ'] ?? '').trim(),
      batteries: batteryType ? [{ type: batteryType, count: Number.isFinite(count) ? count : 0 }] : [],
      needsDriver: yes(row['ドライバー']),
      hiddenInTable: yes(row['一覧表表示対象外']),
      event: String(row['関連イベント'] ?? '').trim(),
      date: toIso(row['関連初出']),
      image: prev?.image || imageByFile.get(imageFileName(row['画像']).normalize('NFC').toLowerCase()) || '',
      imageName: prev?.imageName || imageFileName(row['画像']).normalize('NFC'),
      _key: key,
    };
  }).filter(Boolean);

  const dropped = prevLights.filter((p) => !consumedPrev.has(p.id));
  for (const p of dropped) warn(`CSV に無く既存から外したライト: ${p.name}`);

  const lightsByKey = new Map();
  for (const light of lights) {
    const list = lightsByKey.get(light._key) ?? [];
    list.push(light);
    lightsByKey.set(light._key, list);
  }
  for (const [key, list] of lightsByKey) {
    if (list.length > 1) warn(`同名のライトが ${list.length} 件あります（バリエーションは両方に紐づけます）: ${list[0].name}`);
  }

  const seenVariant = new Set();
  const itemsBySeries = new Map();
  let variantSkipped = 0;
  let renamedVariants = 0;
  for (const row of variantRows) {
    const rawName = String(row['ライト名'] ?? '');
    const name = cleanName(rawName);
    if (!name) continue;
    if (name !== rawName.trim().replace(/^"+/, '').replace(/"+$/, '').trim() || /^["t]?\d*315|^15 Production|^t315|^\d{3} Production/.test(rawName.trim())) {
      if (cleanName(rawName) !== rawName.trim()) renamedVariants++;
    }
    const parts = splitList(row['バリエーション']);
    if (parts.length === 0) {
      variantSkipped++;
      continue;
    }
    const parents = lightsByKey.get(matchKey(name));
    if (!parents) {
      warn(`バリエーションの親ライトが見つかりません: ${name}`);
      continue;
    }
    const dedupeKey = `${matchKey(name)}|${parts.join(',')}|${row['関連キャラクター'] || ''}|${row['関連ユニット'] || ''}`;
    if (seenVariant.has(dedupeKey)) continue;
    seenVariant.add(dedupeKey);

    const relatedChars = splitList(row['関連キャラクター']).filter((n) => {
      if (charNames.has(n)) return true;
      if (!colorByName.has(n) && !unitNames.has(n)) warn(`個別ライトのキャラクターが未登録: ${n}`);
      return false;
    });
    const relatedUnits = splitList(row['関連ユニット']).filter((n) => {
      if (unitNames.has(n)) return true;
      if (!colorByName.has(n)) warn(`個別ライトのユニットが未登録: ${n}`);
      return false;
    });
    const colorHits = [];
    const missingColor = [];
    for (const part of parts) {
      const hit = colorByName.get(part);
      if (hit) colorHits.push(hit);
      else missingColor.push(part);
    }
    if (missingColor.length) warn(`カラー対応表に無いバリエーション: ${name} / ${missingColor.join('、')}`);
    colorHits.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'ja'));
    const hexes = [...new Set(colorHits.map((c) => c.hex))];

    const attribute = parts.length === 1 && colorByName.get(parts[0])?.kind === '属性' ? parts[0] : '';
    const parentType = parents[0].type;
    let variantType = 'その他';
    if (parentType === '個人' || (relatedChars.length > 0 && relatedUnits.length === 0 && !attribute)) variantType = 'アイドル';
    else if (parentType === '属性' || attribute) variantType = '属性';
    else if (parentType === 'ユニット' || relatedUnits.length > 0) variantType = 'ユニット';

    for (const parent of parents) {
      const list = itemsBySeries.get(parent.id) ?? [];
      list.push({
        seriesId: parent.id,
        label: labelOf(parts),
        variantType,
        units: relatedUnits,
        characters: relatedChars,
        attribute,
        ...(hexes.length === 1 ? { color: hexes[0] } : {}),
        ...(hexes.length > 1 ? { colors: hexes } : {}),
      });
      itemsBySeries.set(parent.id, list);
    }
  }
  if (renamedVariants) console.log(`バリエーション名の正規化: ${renamedVariants} 行`);

  const items = [];
  for (const light of lights) {
    const list = itemsBySeries.get(light.id) ?? [];
    list.forEach((item, i) => {
      items.push({
        id: `${light.id}-${String(i + 1).padStart(2, '0')}`,
        ...item,
        order: i + 1,
      });
    });
  }

  const publicLights = lights.map(({ _key, ...rest }) => {
    const prev = prevLights.find((row) => row.id === rest.id);
    if (Array.isArray(prev?.seriesIds) && prev.seriesIds.length) rest.seriesIds = prev.seriesIds;
    return rest;
  });
  const seriesRows = await readJson(path.join(DATA_DIR, 'series.json'), []);
  attachLightSeries(publicLights, seriesRows);
  await keepManual({ lights: publicLights, lightItems: items, colors });
  const linked = items.filter((it) => it.color || (it.colors && it.colors.length > 0)).length;

  await writeJson(path.join(DATA_DIR, 'colors.json'), colors, { pretty: true });
  await writeJson(path.join(DATA_DIR, 'colors.meta.json'), {
    source: `csv:${path.basename(colorsCsv)}`,
    fetchedAt: new Date().toISOString(),
    count: colors.length,
    kinds: colors.reduce((acc, c) => {
      acc[c.kind] = (acc[c.kind] || 0) + 1;
      return acc;
    }, {}),
    note: 'ユニット・ブランド・個人（キャラクター）・属性・天地四心伝・その他の色の正本。表示は名前で引く。',
  }, { pretty: true });
  await writeJson(path.join(DATA_DIR, 'lights.json'), publicLights);
  await writeJson(path.join(DATA_DIR, 'lights.meta.json'), {
    source: `csv:${path.basename(lightsCsv)}`,
    fetchedAt: new Date().toISOString(),
    counts: {
      lights: publicLights.length,
      hiddenInTable: publicLights.filter((r) => r.hiddenInTable).length,
      withImage: publicLights.filter((r) => r.image).length,
      reusedIds: consumedPrev.size,
      added: publicLights.length - consumedPrev.size,
      removed: dropped.length,
    },
    warnings: warnings.filter((w) => w.startsWith('CSV') || w.startsWith('同名') || w.startsWith('電池') || w.startsWith('ライト名')),
  }, { pretty: true });
  await writeJson(path.join(DATA_DIR, 'light-items.json'), items);
  await writeJson(path.join(DATA_DIR, 'light-items.meta.json'), {
    source: `csv:${path.basename(variantsCsv)}`,
    fetchedAt: new Date().toISOString(),
    count: items.length,
    seriesCovered: new Set(items.map((it) => it.seriesId)).size,
    totalSeries: publicLights.length,
    withColor: linked,
    variantCounts: items.reduce((acc, it) => {
      acc[it.variantType] = (acc[it.variantType] || 0) + 1;
      return acc;
    }, {}),
    skippedEmpty: variantSkipped,
    note: '色はカラー対応表の対応名とバリエーション名の一致で紐づけ。1色は color、複数色は colors。',
  }, { pretty: true });

  console.log(`カラー ${colors.length} 件`);
  console.log(`ライト ${publicLights.length} 件（既存ID引き継ぎ ${consumedPrev.size} / 追加 ${publicLights.length - consumedPrev.size} / 削除 ${dropped.length}）`);
  console.log(`個別ライト ${items.length} 件（色の紐づけ ${linked}）`);
  console.log(`警告 ${warnings.length} 件`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
