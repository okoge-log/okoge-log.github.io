#!/usr/bin/env node
/**
 * Google スプレッドシート (公開 CSV エクスポート URL またはローカル CSV) から
 * 「衣装種類DB」「衣装＆立ち絵DB」のメタデータを取り込み、src/data/{costume-types,costumes}.json を更新する。
 *
 * 重要:
 *   - 画像は扱わない (メタデータと画像処理の完全分離)。
 *   - 既存の公開画像リンクは docs/manifests/{costumes,costume-types}.public.json から復元して結合するため、
 *     スプレッドシートからのメタデータ更新時に公開画像リンクが消えない。
 *   - 個人用画像のパス・枚数・秘匿情報は一切読み込まない・書き出さない。
 *
 * 使い方:
 *   SHEET_CSV_COSTUME_TYPES_URL="https://..." SHEET_CSV_COSTUMES_URL="https://..." npm run import:sheets:costumes
 *   node scripts/import-sheets-costumes.mjs --types-csv path/to/costume-types.csv --costumes-csv path/to/costumes.csv
 *   node scripts/import-sheets-costumes.mjs --allow-shrink --summary-md /tmp/summary.md
 *   node scripts/import-sheets-costumes.mjs --dry-run
 */

import path from 'node:path';
import { DATA_DIR, compact, parseArgs, readJson, writeJson } from './lib/notion-import.mjs';
import { readPublicImagesMap } from './lib/page-images.mjs';
import {
  fetchSheetCsv,
  isValidId,
  normalizeDate,
  parseBool,
  parseList,
  parseNum,
  parseTriBool,
  sanitizeHttpUrl,
} from './lib/sheets-csv.mjs';
import { appendSummaryFile, computeDiffSummary, formatDiffConsole, formatDiffMarkdown } from './lib/diff-summary.mjs';
import { keepManual } from './lib/manual-records.mjs';

const { option, flag } = parseArgs();
const OPT = {
  typesCsv: option('--types-csv', ''),
  typesUrl: option('--types-url', '') || (process.env.SHEET_CSV_COSTUME_TYPES_URL || '').trim(),
  costumesCsv: option('--costumes-csv', ''),
  costumesUrl: option('--costumes-url', '') || (process.env.SHEET_CSV_COSTUMES_URL || '').trim(),
  allowShrink: flag('--allow-shrink'),
  summaryMd: option('--summary-md', ''),
  dryRun: flag('--dry-run'),
  forceWrite: flag('--force-write'),
};
const hasTypesInput = Boolean(OPT.typesCsv || OPT.typesUrl);
const hasCostumesInput = Boolean(OPT.costumesCsv || OPT.costumesUrl);

const TYPE_ALIASES = {
  id: 'id',
  ID: 'id',
  name: 'name',
  名前: 'name',
  衣装名: 'name',
  date: 'date',
  初出: 'date',
  '初出（手動入力）': 'date',
  order: 'order',
  並び順: 'order',
  summary: 'summary',
  概要: 'summary',
  description: 'description',
  説明テキスト: 'description',
  説明: 'description',
  note: 'note',
  補足: 'note',
  備考: 'note',
  media: 'media',
  メディア: 'media',
  tags: 'tags',
  タグ: 'tags',
  gameLimited: 'gameLimited',
  ゲーム限定衣装: 'gameLimited',
  seriesIds: 'seriesIds',
  関連シリーズID: 'seriesIds',
  関連シリーズ: 'seriesIds',
  relatedTypeIds: 'relatedTypeIds',
  関連衣装ID: 'relatedTypeIds',
  関連衣装: 'relatedTypeIds',
  characters: 'characters',
  キャラクター: 'characters',
  wikiUrl: 'wikiUrl',
  'Wiki URL': 'wikiUrl',
  public: 'public',
  公開: 'public',
  公開可否: 'public',
};

const COSTUME_ALIASES = {
  id: 'id',
  ID: 'id',
  name: 'name',
  名前: 'name',
  date: 'date',
  初出: 'date',
  '初出（手動入力）': 'date',
  order: 'order',
  並び順: 'order',
  typeId: 'typeId',
  衣装ID: 'typeId',
  衣装種類ID: 'typeId',
  character: 'character',
  キャラクター: 'character',
  relatedCharacters: 'relatedCharacters',
  関連キャラクター: 'relatedCharacters',
  seriesIds: 'seriesIds',
  シリーズID: 'seriesIds',
  シリーズ: 'seriesIds',
  cardIds: 'cardIds',
  関連カードID: 'cardIds',
  '関連フォト&カード': 'cardIds',
  media: 'media',
  メディア: 'media',
  kinds: 'kinds',
  表示種別: 'kinds',
  variant: 'variant',
  '通常 / アナザー': 'variant',
  アナザー: 'variant',
  storyOnly: 'storyOnly',
  ストーリー専用: 'storyOnly',
  role: 'role',
  役名: 'role',
  '劇中劇 役名': 'role',
  photoName: 'photoName',
  フォト名: 'photoName',
  'フォト名（手動設定）': 'photoName',
  note: 'note',
  備考: 'note',
  imageCredit: 'imageCredit',
  画像提供: 'imageCredit',
  wikiUrl: 'wikiUrl',
  'Wiki URL': 'wikiUrl',
  public: 'public',
  公開: 'public',
  公開可否: 'public',
};

const uniq = (arr) => [...new Set(arr.filter(Boolean))];

function normalizeUrlField(val, label, warn) {
  const res = sanitizeHttpUrl(val);
  if (res.invalid) {
    warn(`不正な URL を除外しました (${label}): ${String(val ?? '').trim()}`);
    return '';
  }
  return res.value;
}

function normalizeDateField(val, label, warn) {
  const res = normalizeDate(val);
  if (res.invalid) {
    warn(`日付の書式が不正です (${label}): ${String(val ?? '').trim()}`);
    return '';
  }
  return res.value;
}

async function main() {
  if (!hasTypesInput && !hasCostumesInput) {
    console.error(
      'エラー: 取り込み元が指定されていません。\n' +
        '  環境変数 SHEET_CSV_COSTUME_TYPES_URL / SHEET_CSV_COSTUMES_URL、または\n' +
        '  --types-url / --costumes-url / --types-csv / --costumes-csv を指定してください。',
    );
    process.exit(1);
  }

  const warnings = [];
  const warn = (m) => {
    if (!warnings.includes(m)) warnings.push(m);
    console.warn(`警告: ${m}`);
  };

  const characters = await readJson(path.join(DATA_DIR, 'characters.json'), []);
  const series = await readJson(path.join(DATA_DIR, 'series.json'), []);
  if (characters.length === 0 || series.length === 0) {
    throw new Error('src/data/characters.json または src/data/series.json が見つかりません');
  }
  const unitsOfChar = new Map(characters.map((c) => [c.name, c.units || []]));
  const seriesDate = new Map(series.map((s) => [s.id, s.date || '']));
  const seriesName = new Map(series.map((s) => [s.id, s.name]));
  const namesOf = (ids) => ids.map((id) => seriesName.get(id)).filter(Boolean);
  const earliest = (ids) => ids.map((id) => seriesDate.get(id)).filter(Boolean).sort()[0] || '';

  const prevTypes = await readJson(path.join(DATA_DIR, 'costume-types.json'), []);
  const prevCostumes = await readJson(path.join(DATA_DIR, 'costumes.json'), []);

  /* 公開マニフェストから既存の公開画像リンクを復元 (メタデータ単独更新で消えないようにする) */
  const pubTypeImages = await readPublicImagesMap('costume-types');
  const pubCostumeImages = await readPublicImagesMap('costumes');

  let typeOut;
  let typesMetaSource = 'existing-json';
  let typesExcluded = { unpublished: 0 };
  if (hasTypesInput) {
    console.log(`衣装種類 CSV 取得: ${OPT.typesCsv || OPT.typesUrl}`);
    const parsed = await fetchSheetCsv({
      csvPath: OPT.typesCsv || undefined,
      url: OPT.typesCsv ? undefined : OPT.typesUrl,
      label: '衣装種類DB',
      aliases: TYPE_ALIASES,
      requiredKeys: ['id', 'name'],
    });
    typesMetaSource = parsed.source;
    const seen = new Set();
    typeOut = [];
    for (const r of parsed.rows) {
      if (parseTriBool(r.public) === false) {
        typesExcluded.unpublished++;
        continue;
      }
      const id = String(r.id ?? '').trim();
      const name = String(r.name ?? '').trim();
      if (!id) throw new Error(`衣装種類行に id が空の行があります (行 ${r._line}: ${name || '(無題)'})`);
      if (!isValidId(id)) throw new Error(`衣装種類行の id が不正です (行 ${r._line}: "${id}")`);
      if (seen.has(id)) throw new Error(`衣装種類行の id が重複しています (行 ${r._line}: "${id}")`);
      seen.add(id);

      const rawSeriesIds = parseList(r.seriesIds);
      const seriesIds = rawSeriesIds.filter((sid) => {
        if (!seriesDate.has(sid)) {
          warn(`衣装種類 ${id} の seriesIds に存在しないシリーズID: ${sid}`);
          return false;
        }
        return true;
      });
      const pub = pubTypeImages[id];
      typeOut.push({
        id,
        name: name || '(無題)',
        summary: String(r.summary ?? '').trim(),
        description: String(r.description ?? '').trim(),
        note: String(r.note ?? '').trim(),
        media: parseList(r.media),
        tags: parseList(r.tags),
        gameLimited: parseBool(r.gameLimited),
        seriesIds,
        seriesNames: namesOf(seriesIds),
        relatedTypeIds: parseList(r.relatedTypeIds),
        characters: parseList(r.characters),
        wikiUrl: normalizeUrlField(r.wikiUrl, `costume-types:${id}.wikiUrl`, warn),
        order: parseNum(r.order),
        date: normalizeDateField(r.date, `costume-types:${id}.date`, warn) || earliest(seriesIds),
        publicImages: pub && Object.keys(pub).length > 0 ? pub : undefined,
      });
    }
  } else {
    typeOut = prevTypes.map((t) => ({ ...t }));
  }

  const typeIds = new Set(typeOut.map((t) => t.id));
  for (const t of typeOut) {
    if (Array.isArray(t.relatedTypeIds)) {
      t.relatedTypeIds = uniq(t.relatedTypeIds).filter((id) => typeIds.has(id) && id !== t.id);
    }
  }

  let rowOut;
  let costumesMetaSource = 'existing-json';
  let costumesExcluded = { unpublished: 0 };
  if (hasCostumesInput) {
    console.log(`衣装＆立ち絵 CSV 取得: ${OPT.costumesCsv || OPT.costumesUrl}`);
    const parsed = await fetchSheetCsv({
      csvPath: OPT.costumesCsv || undefined,
      url: OPT.costumesCsv ? undefined : OPT.costumesUrl,
      label: '衣装＆立ち絵DB',
      aliases: COSTUME_ALIASES,
      requiredKeys: ['id', 'name'],
    });
    costumesMetaSource = parsed.source;
    const seen = new Set();
    rowOut = [];
    for (const r of parsed.rows) {
      if (parseTriBool(r.public) === false) {
        costumesExcluded.unpublished++;
        continue;
      }
      const id = String(r.id ?? '').trim();
      const name = String(r.name ?? '').trim();
      if (!id) throw new Error(`衣装行に id が空の行があります (行 ${r._line}: ${name || '(無題)'})`);
      if (!isValidId(id)) throw new Error(`衣装行の id が不正です (行 ${r._line}: "${id}")`);
      if (seen.has(id)) throw new Error(`衣装行の id が重複しています (行 ${r._line}: "${id}")`);
      seen.add(id);

      const typeId = String(r.typeId ?? '').trim();
      if (typeId && !typeIds.has(typeId)) warn(`衣装種類が見つかりません: ${typeId} (${name})`);
      const character = String(r.character ?? '').trim();
      const rawSeriesIds = parseList(r.seriesIds);
      const seriesIds = rawSeriesIds.filter((sid) => {
        if (!seriesDate.has(sid)) {
          warn(`衣装 ${id} の seriesIds に存在しないシリーズID: ${sid}`);
          return false;
        }
        return true;
      });
      const pub = pubCostumeImages[id];
      rowOut.push({
        id,
        name: name || '(無題)',
        typeId: typeIds.has(typeId) ? typeId : '',
        character,
        relatedCharacters: parseList(r.relatedCharacters),
        units: character ? uniq(unitsOfChar.get(character) ?? []) : [],
        seriesIds,
        seriesNames: namesOf(seriesIds),
        cardIds: parseList(r.cardIds),
        media: parseList(r.media),
        kinds: parseList(r.kinds),
        variant: String(r.variant ?? '').trim(),
        storyOnly: parseBool(r.storyOnly),
        role: String(r.role ?? '').trim(),
        photoName: String(r.photoName ?? '').trim(),
        note: String(r.note ?? '').trim(),
        imageCredit: String(r.imageCredit ?? '').trim(),
        wikiUrl: normalizeUrlField(r.wikiUrl, `costumes:${id}.wikiUrl`, warn),
        order: parseNum(r.order),
        date: normalizeDateField(r.date, `costumes:${id}.date`, warn) || earliest(seriesIds),
        publicImages: pub && Object.keys(pub).length > 0 ? pub : undefined,
      });
    }
  } else {
    rowOut = prevCostumes.map((c) => ({ ...c }));
  }

  /* 並び順: 衣装種類は order → 名前、立ち絵は初出の新しい順 → order → 名前 (既存と同一) */
  rowOut.sort(
    (a, b) =>
      (b.date || '').localeCompare(a.date || '') ||
      (a.order ?? 0) - (b.order ?? 0) ||
      (a.name || '').localeCompare(b.name || '', 'ja'),
  );
  typeOut.sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999) || (a.name || '').localeCompare(b.name || '', 'ja'));

  await keepManual({ costumes: rowOut, costumeTypes: typeOut });

  const compactCostumes = rowOut.map(compact);
  const compactTypes = typeOut.map(compact);

  /* 差分サマリ & 急減ストップ */
  const summaries = [];
  if (hasTypesInput) {
    summaries.push(
      computeDiffSummary({
        label: '衣装種類DB (`costume-types.json`)',
        prevRows: prevTypes,
        nextRows: compactTypes,
        allowShrink: OPT.allowShrink,
      }),
    );
  }
  if (hasCostumesInput) {
    summaries.push(
      computeDiffSummary({
        label: '衣装＆立ち絵DB (`costumes.json`)',
        prevRows: prevCostumes,
        nextRows: compactCostumes,
        allowShrink: OPT.allowShrink,
      }),
    );
  }

  for (const s of summaries) console.log(formatDiffConsole(s));
  if (OPT.summaryMd) {
    for (const s of summaries) await appendSummaryFile(OPT.summaryMd, formatDiffMarkdown(s));
  }

  const blocked = summaries.filter((s) => s.shrinkBlocked);
  if (blocked.length > 0) {
    for (const s of blocked) console.error(`エラー: ${s.label} — ${s.shrinkReason}`);
    process.exit(1);
  }

  if (OPT.dryRun) {
    console.log('\n--dry-run のためファイルは書き換えずに終了しました。');
    return;
  }

  const hasDataChange = summaries.some((s) => s.hasChanges);
  if (!hasDataChange && !OPT.forceWrite) {
    console.log('\nデータ差分なし: 既存 JSON / meta ファイルは変更せず終了しました。');
    return;
  }

  const prevMeta = await readJson(path.join(DATA_DIR, 'costumes.meta.json'), {});
  const meta = {
    source: {
      mode: 'google-sheets-csv',
      costumes: hasCostumesInput ? { source: costumesMetaSource } : prevMeta.source?.costumes || { source: 'existing-json' },
      types: hasTypesInput ? { source: typesMetaSource } : prevMeta.source?.types || { source: 'existing-json' },
    },
    fetchedAt: new Date().toISOString(),
    counts: { costumes: compactCostumes.length, types: compactTypes.length },
    excluded: { costumes: costumesExcluded, types: typesExcluded },
    warnings,
  };

  await writeJson(path.join(DATA_DIR, 'costumes.json'), compactCostumes);
  await writeJson(path.join(DATA_DIR, 'costume-types.json'), compactTypes);
  await writeJson(path.join(DATA_DIR, 'costumes.meta.json'), meta, { pretty: true });
  console.log(`\n出力完了: 衣装＆立ち絵 ${compactCostumes.length} 件 / 衣装種類 ${compactTypes.length} 件 / 警告 ${warnings.length} 件`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
