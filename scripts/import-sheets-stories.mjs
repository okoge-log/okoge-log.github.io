#!/usr/bin/env node
/**
 * Google スプレッドシート (公開 CSV エクスポート URL またはローカル CSV) から
 * 「シリーズDB」「ストーリーDB」を取り込み、src/data/{series,stories}.json 等を更新する。
 *
 * 使い方:
 *   SHEET_CSV_SERIES_URL="https://..." SHEET_CSV_STORIES_URL="https://..." npm run import:sheets:stories
 *   node scripts/import-sheets-stories.mjs --series-csv path/to/series.csv --stories-csv path/to/stories.csv
 *   node scripts/import-sheets-stories.mjs --allow-shrink --summary-md /tmp/summary.md
 *   node scripts/import-sheets-stories.mjs --dry-run
 *
 * オプション:
 *   --series-url <url>     シリーズシートの公開 CSV URL (環境変数 SHEET_CSV_SERIES_URL でも指定可)
 *   --stories-url <url>    ストーリーシートの公開 CSV URL (環境変数 SHEET_CSV_STORIES_URL でも指定可)
 *   --series-csv <path>    シリーズ CSV のローカルパス (テスト・オフライン用)
 *   --stories-csv <path>   ストーリー CSV のローカルパス (テスト・オフライン用)
 *   --include-future       互換のため残している。未来日付は常に取り込む
 *   --allow-shrink         件数が 10% 超減少した場合の自動停止を解除する
 *   --summary-md <path>    差分サマリの Markdown を追記出力するパス (PR 本文・Job Summary 用)
 *   --dry-run              JSON ファイルを書き換えずに差分チェックだけ実行する
 */

import path from 'node:path';
import { buildStoryLinks } from '../src/lib/story-links.ts';
import { DATA_DIR, compact, parseArgs, preserveFieldById, readJson, writeJson } from './lib/notion-import.mjs';
import { normalizeXPostUrl } from '../src/lib/x-post.ts';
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
import { MANUAL_ADDITIONS_FILE, manualOwnedIds, mergeManualAdditions } from './lib/manual-entry.mjs';

const { option, flag } = parseArgs();
const OPT = {
  seriesCsv: option('--series-csv', ''),
  seriesUrl: option('--series-url', '') || (process.env.SHEET_CSV_SERIES_URL || '').trim(),
  storiesCsv: option('--stories-csv', ''),
  storiesUrl: option('--stories-url', '') || (process.env.SHEET_CSV_STORIES_URL || '').trim(),
  includeFuture: flag('--include-future'),
  allowShrink: flag('--allow-shrink'),
  summaryMd: option('--summary-md', ''),
  dryRun: flag('--dry-run'),
  forceWrite: flag('--force-write'),
};
const hasSeriesInput = Boolean(OPT.seriesCsv || OPT.seriesUrl);
const hasStoriesInput = Boolean(OPT.storiesCsv || OPT.storiesUrl);

const SERIES_ALIASES = {
  id: 'id',
  ID: 'id',
  name: 'name',
  名前: 'name',
  タイトル: 'name',
  date: 'date',
  初出: 'date',
  order: 'order',
  並び順: 'order',
  categories: 'categories',
  カテゴリ: 'categories',
  media: 'media',
  メディア: 'media',
  altNames: 'altNames',
  検索用別名: 'altNames',
  検索用補足ワード: 'altNames',
  characters: 'characters',
  キャラクター: 'characters',
  hasStories: 'hasStories',
  ストーリーあり: 'hasStories',
  ストーリー: 'hasStories',
  isSerial: 'isSerial',
  シリーズ連作: 'isSerial',
  portalId: 'portalId',
  ポータル識別ID: 'portalId',
  wikiUrl: 'wikiUrl',
  'Wiki URL': 'wikiUrl',
  archiveUrl: 'archiveUrl',
  アーカイブURL: 'archiveUrl',
  otherUrl: 'otherUrl',
  その他URL: 'otherUrl',
  text: 'text',
  テキスト: 'text',
  note: 'note',
  備考: 'note',
  storyIds: 'storyIds',
  関連ストーリー: 'storyIds',
  relatedIds: 'relatedIds',
  関連シリーズ: 'relatedIds',
  refCards: 'refCards',
  '関連フォト&カード': 'refCards',
  refCostumes: 'refCostumes',
  関連衣装: 'refCostumes',
  refManga: 'refManga',
  関連漫画: 'refManga',
  public: 'public',
  公開: 'public',
  公開可否: 'public',
};

const STORY_ALIASES = {
  id: 'id',
  ID: 'id',
  name: 'name',
  名前: 'name',
  タイトル: 'name',
  date: 'date',
  初出: 'date',
  order: 'order',
  並び順: 'order',
  media: 'media',
  初出メディア: 'media',
  メディア: 'media',
  categories: 'categories',
  カテゴリ: 'categories',
  seriesIds: 'seriesIds',
  シリーズID: 'seriesIds',
  シリーズ: 'seriesIds',
  characters: 'characters',
  キャラクター: 'characters',
  pickupCharacters: 'pickupCharacters',
  ピックアップ: 'pickupCharacters',
  ピックアップ対象アイドル: 'pickupCharacters',
  paidTypes: 'paidTypes',
  有償タイプ: 'paidTypes',
  tags: 'tags',
  タグ: 'tags',
  synopsis: 'synopsis',
  あらすじ: 'synopsis',
  note: 'note',
  解説: 'note',
  '解説＆備考': 'note',
  備考: 'note',
  altNames: 'altNames',
  検索用別名: 'altNames',
  episodeNo: 'episodeNo',
  エピソード番号: 'episodeNo',
  episodeCount: 'episodeCount',
  エピソード数: 'episodeCount',
  episodeLabel: 'episodeLabel',
  エピソード数表示オプション: 'episodeLabel',
  stillCount: 'stillCount',
  スチル枚数: 'stillCount',
  hasVoice: 'hasVoice',
  ボイス: 'hasVoice',
  voiceMissing: 'voiceMissing',
  ボイスアーカイブ未収録: 'voiceMissing',
  isEpisode: 'isEpisode',
  個別エピソード: 'isEpisode',
  isMulti: 'isMulti',
  複数エピソード: 'isMulti',
  timelineHidden: 'timelineHidden',
  タイムライン非表示: 'timelineHidden',
  timelineOnly: 'timelineOnly',
  タイムラインのみ表示: 'timelineOnly',
  relatedIds: 'relatedIds',
  関連ストーリー: 'relatedIds',
  sourceId: 'sourceId',
  識別ID: 'sourceId',
  videoId: 'videoId',
  動画ID: 'videoId',
  videoStart: 'videoStart',
  動画開始秒: 'videoStart',
  '動画開始時間（秒）': 'videoStart',
  archiveMissing: 'archiveMissing',
  アーカイブ未収録: 'archiveMissing',
  officialUrl: 'officialUrl',
  公式ページURL: 'officialUrl',
  otherUrl: 'otherUrl',
  その他ページURL: 'otherUrl',
  xPostUrl: 'xPostUrl',
  X投稿URL: 'xPostUrl',
  X公式ポストURL: 'xPostUrl',
  '関連ポスト（X）': 'xPostUrl',
  magazineId: 'magazineId',
  関連雑誌ページ識別ID: 'magazineId',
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

function parseSeriesRows(rows, warn) {
  const out = [];
  const seen = new Set();
  const excluded = { unpublished: 0 };

  for (const r of rows) {
    if (parseTriBool(r.public) === false) {
      excluded.unpublished++;
      continue;
    }
    const id = String(r.id ?? '').trim();
    const name = String(r.name ?? '').trim();
    if (!id) throw new Error(`シリーズ行に id が空の行があります (行 ${r._line}: ${name || '(無題)'})`);
    if (!isValidId(id)) throw new Error(`シリーズ行の id が不正です (行 ${r._line}: "${id}")`);
    if (seen.has(id)) throw new Error(`シリーズ行の id が重複しています (行 ${r._line}: "${id}")`);
    seen.add(id);

    out.push({
      id,
      name: name || '(無題)',
      date: normalizeDateField(r.date, `series:${id}.date`, warn),
      categories: parseList(r.categories),
      media: parseList(r.media),
      altNames: parseList(r.altNames),
      characters: parseList(r.characters),
      hasStories: parseBool(r.hasStories),
      isSerial: parseBool(r.isSerial),
      portalId: String(r.portalId ?? '').trim(),
      wikiUrl: normalizeUrlField(r.wikiUrl, `series:${id}.wikiUrl`, warn),
      archiveUrl: normalizeUrlField(r.archiveUrl, `series:${id}.archiveUrl`, warn),
      otherUrl: normalizeUrlField(r.otherUrl, `series:${id}.otherUrl`, warn),
      text: String(r.text ?? '').trim(),
      note: String(r.note ?? '').trim(),
      order: parseNum(r.order),
      storyIds: parseList(r.storyIds),
      relatedIds: parseList(r.relatedIds),
      refs: {
        cards: parseList(r.refCards),
        costumes: parseList(r.refCostumes),
        manga: parseList(r.refManga),
      },
    });
  }
  return { rows: out, excluded };
}

function parseStoryRows(rows, warn) {
  const out = [];
  const seen = new Set();
  const excluded = { unpublished: 0, noDate: 0, future: 0 };

  for (const r of rows) {
    if (parseTriBool(r.public) === false) {
      excluded.unpublished++;
      continue;
    }
    const id = String(r.id ?? '').trim();
    const name = String(r.name ?? '').trim();
    if (!id) throw new Error(`ストーリー行に id が空の行があります (行 ${r._line}: ${name || '(無題)'})`);
    if (!isValidId(id)) throw new Error(`ストーリー行の id が不正です (行 ${r._line}: "${id}")`);
    if (seen.has(id)) throw new Error(`ストーリー行の id が重複しています (行 ${r._line}: "${id}")`);

    const date = normalizeDateField(r.date, `stories:${id}.date`, warn);
    if (!date) {
      excluded.noDate++;
      continue;
    }
    seen.add(id);

    out.push({
      id,
      name: name || '(無題)',
      date,
      media: String(r.media ?? '').trim(),
      categories: parseList(r.categories),
      seriesIds: parseList(r.seriesIds),
      characters: parseList(r.characters),
      pickupCharacters: parseList(r.pickupCharacters),
      units: [],
      paidTypes: parseList(r.paidTypes),
      tags: parseList(r.tags),
      synopsis: String(r.synopsis ?? '').trim(),
      note: String(r.note ?? '').trim(),
      altNames: parseList(r.altNames),
      episodeNo: parseNum(r.episodeNo),
      episodeCount: parseNum(r.episodeCount),
      episodeLabel: String(r.episodeLabel ?? '').trim(),
      stillCount: parseNum(r.stillCount),
      hasVoice: parseBool(r.hasVoice),
      voiceMissing: parseBool(r.voiceMissing),
      isEpisode: parseBool(r.isEpisode),
      isMulti: parseBool(r.isMulti),
      timelineHidden: parseBool(r.timelineHidden),
      timelineOnly: parseBool(r.timelineOnly),
      order: parseNum(r.order),
      relatedIds: parseList(r.relatedIds),
      sourceId: String(r.sourceId ?? '').trim(),
      videoId: String(r.videoId ?? '').trim(),
      videoStart: parseNum(r.videoStart),
      archiveMissing: parseBool(r.archiveMissing),
      officialUrl: normalizeUrlField(r.officialUrl, `stories:${id}.officialUrl`, warn),
      otherUrl: normalizeUrlField(r.otherUrl, `stories:${id}.otherUrl`, warn),
      xPostUrl: (() => {
        const raw = String(r.xPostUrl ?? '').trim();
        if (!raw) return '';
        const normalized = normalizeXPostUrl(raw);
        if (!normalized) warn(`X 投稿 URL の形式が不正です (stories:${id}.xPostUrl): ${raw}`);
        return normalized;
      })(),
      magazineId: String(r.magazineId ?? '').trim(),
    });
  }
  return { rows: out, excluded };
}

async function main() {
  if (!hasSeriesInput && !hasStoriesInput) {
    console.error(
      'エラー: 取り込み元が指定されていません。\n' +
        '  環境変数 SHEET_CSV_SERIES_URL / SHEET_CSV_STORIES_URL、または\n' +
        '  --series-url / --stories-url / --series-csv / --stories-csv を指定してください。',
    );
    process.exit(1);
  }

  const warnings = [];
  const warn = (m) => {
    if (!warnings.includes(m)) warnings.push(m);
    console.warn(`警告: ${m}`);
  };

  const characters = await readJson(path.join(DATA_DIR, 'characters.json'), []);
  const unitsOfChar = new Map(characters.map((c) => [c.name, c.units || []]));
  if (characters.length === 0) warn('src/data/characters.json が無いため units を算出できません');

  const prevSeries = await readJson(path.join(DATA_DIR, 'series.json'), []);
  const prevStories = await readJson(path.join(DATA_DIR, 'stories.json'), []);

  let seriesOut;
  let seriesMetaSource = 'existing-json';
  let seriesExcluded = { unpublished: 0 };
  if (hasSeriesInput) {
    console.log(`シリーズ CSV 取得: ${OPT.seriesCsv || OPT.seriesUrl}`);
    const parsed = await fetchSheetCsv({
      csvPath: OPT.seriesCsv || undefined,
      url: OPT.seriesCsv ? undefined : OPT.seriesUrl,
      label: 'シリーズDB',
      aliases: SERIES_ALIASES,
      requiredKeys: ['id', 'name'],
    });
    const res = parseSeriesRows(parsed.rows, warn);
    seriesOut = res.rows;
    seriesExcluded = res.excluded;
    seriesMetaSource = parsed.source;
  } else {
    seriesOut = prevSeries.map((s) => ({
      ...s,
      storyIds: [...(s.storyIds || [])],
      relatedIds: [...(s.relatedIds || [])],
      characters: [...(s.characters || [])],
      refs: {
        cards: [...(s.refs?.cards || [])],
        costumes: [...(s.refs?.costumes || [])],
        manga: [...(s.refs?.manga || [])],
      },
    }));
  }

  let storiesOut;
  let storiesMetaSource = 'existing-json';
  let storiesExcluded = { unpublished: 0, noDate: 0, future: 0 };
  let queriedStories = prevStories.length;
  if (hasStoriesInput) {
    console.log(`ストーリー CSV 取得: ${OPT.storiesCsv || OPT.storiesUrl}`);
    const parsed = await fetchSheetCsv({
      csvPath: OPT.storiesCsv || undefined,
      url: OPT.storiesCsv ? undefined : OPT.storiesUrl,
      label: 'ストーリーDB',
      aliases: STORY_ALIASES,
      requiredKeys: ['id', 'name', 'date'],
    });
    queriedStories = parsed.rows.length;
    const res = parseStoryRows(parsed.rows, warn);
    storiesOut = res.rows;
    storiesExcluded = res.excluded;
    storiesMetaSource = parsed.source;
  } else {
    storiesOut = prevStories.map((s) => ({
      ...s,
      seriesIds: [...(s.seriesIds || [])],
      relatedIds: [...(s.relatedIds || [])],
      characters: [...(s.characters || [])],
    }));
  }

  const manual = await readJson(path.join(DATA_DIR, MANUAL_ADDITIONS_FILE), { stories: [], series: [] });
  const kept = mergeManualAdditions(seriesOut, storiesOut, manual);
  if (kept.stories || kept.series || kept.replacedStories || kept.replacedSeries || kept.removedStories || kept.removedSeries) {
    console.log(
      `手動追加を維持: ストーリー 追加${kept.stories} 更新${kept.replacedStories} 削除${kept.removedStories} / シリーズ 追加${kept.series} 更新${kept.replacedSeries} 削除${kept.removedSeries}`,
    );
  }

  /* 双方向リレーション (ストーリー <-> シリーズ) の和集合正規化と units 再計算。
     手元で保存した行のリンク一覧は正とし、シート側からの付け直しでは戻さない。 */
  const seriesById = new Map(seriesOut.map((s) => [s.id, s]));
  const storyById = new Map(storiesOut.map((s) => [s.id, s]));
  const owned = manualOwnedIds(manual);

  for (const st of storiesOut) {
    const validSeries = [];
    for (const sid of st.seriesIds || []) {
      if (seriesById.has(sid)) {
        const ser = seriesById.get(sid);
        const storyOwned = owned.stories.has(st.id);
        const seriesOwned = owned.series.has(ser.id);
        if (seriesOwned && !storyOwned && !(ser.storyIds || []).includes(st.id)) continue;
        validSeries.push(sid);
        if (!(ser.storyIds || []).includes(st.id) && !(seriesOwned && !storyOwned)) {
          if (!Array.isArray(ser.storyIds)) ser.storyIds = [];
          ser.storyIds.push(st.id);
        }
      } else {
        warn(`ストーリー ${st.id} の seriesIds に存在しないシリーズID: ${sid}`);
      }
    }
    st.seriesIds = uniq(validSeries);
    st.units = uniq(st.characters.flatMap((n) => unitsOfChar.get(n) ?? []));
  }

  for (const ser of seriesOut) {
    const validStories = [];
    for (const stId of uniq(ser.storyIds || [])) {
      if (storyById.has(stId)) {
        const st = storyById.get(stId);
        const storyOwned = owned.stories.has(st.id);
        const seriesOwned = owned.series.has(ser.id);
        if (storyOwned && !seriesOwned && !(st.seriesIds || []).includes(ser.id)) continue;
        validStories.push(stId);
        if (!(st.seriesIds || []).includes(ser.id) && !(storyOwned && !seriesOwned)) {
          if (!Array.isArray(st.seriesIds)) st.seriesIds = [];
          st.seriesIds.push(ser.id);
        }
      }
    }
    ser.storyIds = validStories;
    ser.units = uniq(ser.characters.flatMap((n) => unitsOfChar.get(n) ?? []));
    ser.relatedIds = uniq(ser.relatedIds).filter((id) => seriesById.has(id) && id !== ser.id);
  }

  for (const st of storiesOut) {
    st.seriesIds = uniq(st.seriesIds);
    st.relatedIds = uniq(st.relatedIds).filter((id) => storyById.has(id) && id !== st.id);
  }

  preserveFieldById(prevStories, storiesOut, 'xPostUrl');

  /* 並び順: 初出の新しい順 → order の大きい順 (既存と同一) */
  storiesOut.sort((a, b) => b.date.localeCompare(a.date) || (b.order ?? 0) - (a.order ?? 0));
  seriesOut.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.order ?? 0) - (a.order ?? 0));

  const compactStories = storiesOut.map(compact);
  const compactSeries = seriesOut.map(compact);

  /* 差分サマリ & 急減ストップ */
  const summaries = [];
  if (hasSeriesInput) {
    summaries.push(
      computeDiffSummary({
        label: 'シリーズDB (`series.json`)',
        prevRows: prevSeries,
        nextRows: compactSeries,
        allowShrink: OPT.allowShrink,
      }),
    );
  }
  if (hasStoriesInput) {
    summaries.push(
      computeDiffSummary({
        label: 'ストーリーDB (`stories.json`)',
        prevRows: prevStories,
        nextRows: compactStories,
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

  /* リンク件数集計 */
  const linkStats = {};
  for (const s of storiesOut) {
    const wiki = seriesById.get(s.seriesIds[0])?.wikiUrl ?? '';
    for (const l of buildStoryLinks({ ...s, episodeNo: s.episodeNo ?? null, videoStart: s.videoStart ?? null }, wiki)) {
      linkStats[l.kind] = (linkStats[l.kind] ?? 0) + 1;
    }
  }

  /* カテゴリ一覧: 既存の story-categories.json の並び順・メディアを保持しつつ新カテゴリを追加 */
  const prevCatData = await readJson(path.join(DATA_DIR, 'story-categories.json'), { categories: [] });
  const catMap = new Map();
  let maxOrder = -1;
  for (const c of prevCatData.categories || []) {
    if (!c?.name) continue;
    catMap.set(c.name, { name: c.name, media: c.media || '', order: c.order ?? null });
    if (typeof c.order === 'number' && c.order > maxOrder) maxOrder = c.order;
  }
  for (const st of storiesOut) {
    for (const cat of st.categories) {
      if (!catMap.has(cat)) {
        maxOrder += 1;
        catMap.set(cat, { name: cat, media: st.media || '', order: maxOrder });
      }
    }
  }
  const categoriesList = [...catMap.values()].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));

  const fetchedAt = new Date().toISOString();
  const prevMeta = await readJson(path.join(DATA_DIR, 'stories.meta.json'), {});
  const meta = {
    source: {
      mode: 'google-sheets-csv',
      stories: hasStoriesInput ? { source: storiesMetaSource } : prevMeta.source?.stories || { source: 'existing-json' },
      series: hasSeriesInput ? { source: seriesMetaSource } : prevMeta.source?.series || { source: 'existing-json' },
    },
    fetchedAt,
    counts: {
      stories: compactStories.length,
      queriedStories,
      series: compactSeries.length,
      episodes: storiesOut.filter((s) => s.isEpisode).length,
    },
    excluded: { stories: storiesExcluded, series: seriesExcluded },
    linkStats,
    categories: categoriesList,
    warnings,
  };

  await writeJson(path.join(DATA_DIR, 'stories.json'), compactStories);
  await writeJson(path.join(DATA_DIR, 'series.json'), compactSeries);
  await writeJson(path.join(DATA_DIR, 'stories.meta.json'), meta, { pretty: true });
  await writeJson(path.join(DATA_DIR, 'story-categories.json'), { fetchedAt, categories: categoriesList }, { pretty: true });

  // カテゴリの色マップ: 既存設定は保持し、新しいカテゴリだけ空欄で追加
  const colorsFile = path.join(DATA_DIR, 'category-colors.json');
  const colors = await readJson(colorsFile, { colors: [] });
  const knownColors = new Set((colors.colors || []).map((c) => c.category));
  let addedColors = 0;
  for (const c of categoriesList) {
    if (!knownColors.has(c.name)) {
      colors.colors.push({ category: c.name, color: '' });
      addedColors++;
    }
  }
  if (addedColors > 0) await writeJson(colorsFile, colors, { pretty: true });

  console.log(`\n出力完了: ストーリー ${compactStories.length} 件 / シリーズ ${compactSeries.length} 件 / 警告 ${warnings.length} 件`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
