#!/usr/bin/env node
/**
 * 既存の src/data/*.json から Google スプレッドシート初期投入用の UTF-8 BOM 付き CSV を生成する。
 * 既存の 12桁 id をそのまま維持するため、移行後も既存のページURL (/stories/<id>/ 等) が壊れない。
 * 個人用画像・画像枚数・秘匿データは一切出力しない (公開メタデータのみ)。
 *
 * 使い方:
 *   npm run sheets:export-seed
 *   npm run sheets:export-seed -- --db stories,series --out ~/sheets-seed
 *   npm run sheets:export-seed -- --db call-table
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, parseArgs, readJson } from './lib/notion-import.mjs';
import { IMAGE_OUT_DIR } from './lib/page-images.mjs';
import { joinCsvList, toCsv } from './lib/sheets-csv.mjs';

const args = parseArgs();
const OUT_DIR = path.resolve(args.option('--out', path.join(IMAGE_OUT_DIR, 'sheets-seed')));
const TARGETS = new Set(
  args
    .option('--db', 'all')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);
const want = (name) => TARGETS.has('all') || TARGETS.has(name);

const boolCell = (v) => (v ? 'TRUE' : '');
const numCell = (v) => (v === null || v === undefined ? '' : String(v));

const EXPORTERS = {
  series: {
    file: 'series.csv',
    headers: [
      'id',
      'public',
      'name',
      'date',
      'order',
      'media',
      'categories',
      'characters',
      'hasStories',
      'isSerial',
      'portalId',
      'wikiUrl',
      'archiveUrl',
      'otherUrl',
      'text',
      'note',
      'altNames',
      'storyIds',
      'relatedIds',
      'refCards',
      'refCostumes',
      'refManga',
    ],
    async build() {
      const rows = await readJson(path.join(DATA_DIR, 'series.json'), []);
      return rows.map((r) => ({
        id: r.id ?? '',
        public: 'TRUE',
        name: r.name ?? '',
        date: r.date ?? '',
        order: numCell(r.order),
        media: joinCsvList(r.media),
        categories: joinCsvList(r.categories),
        characters: joinCsvList(r.characters),
        hasStories: boolCell(r.hasStories),
        isSerial: boolCell(r.isSerial),
        portalId: r.portalId ?? '',
        wikiUrl: r.wikiUrl ?? '',
        archiveUrl: r.archiveUrl ?? '',
        otherUrl: r.otherUrl ?? '',
        text: r.text ?? '',
        note: r.note ?? '',
        altNames: joinCsvList(r.altNames),
        storyIds: joinCsvList(r.storyIds),
        relatedIds: joinCsvList(r.relatedIds),
        refCards: joinCsvList(r.refs?.cards),
        refCostumes: joinCsvList(r.refs?.costumes),
        refManga: joinCsvList(r.refs?.manga),
      }));
    },
  },

  stories: {
    file: 'stories.csv',
    headers: [
      'id',
      'public',
      'name',
      'date',
      'order',
      'media',
      'categories',
      'seriesIds',
      'characters',
      'pickupCharacters',
      'paidTypes',
      'tags',
      'synopsis',
      'note',
      'altNames',
      'episodeNo',
      'episodeCount',
      'episodeLabel',
      'stillCount',
      'hasVoice',
      'voiceMissing',
      'isEpisode',
      'isMulti',
      'timelineHidden',
      'timelineOnly',
      'archiveMissing',
      'relatedIds',
      'sourceId',
      'videoId',
      'videoStart',
      'officialUrl',
      'otherUrl',
      'xPostUrl',
      'magazineId',
    ],
    async build() {
      const rows = await readJson(path.join(DATA_DIR, 'stories.json'), []);
      return rows.map((r) => ({
        id: r.id ?? '',
        public: 'TRUE',
        name: r.name ?? '',
        date: r.date ?? '',
        order: numCell(r.order),
        media: r.media ?? '',
        categories: joinCsvList(r.categories),
        seriesIds: joinCsvList(r.seriesIds),
        characters: joinCsvList(r.characters),
        pickupCharacters: joinCsvList(r.pickupCharacters),
        paidTypes: joinCsvList(r.paidTypes),
        tags: joinCsvList(r.tags),
        synopsis: r.synopsis ?? '',
        note: r.note ?? '',
        altNames: joinCsvList(r.altNames),
        episodeNo: numCell(r.episodeNo),
        episodeCount: numCell(r.episodeCount),
        episodeLabel: r.episodeLabel ?? '',
        stillCount: numCell(r.stillCount),
        hasVoice: boolCell(r.hasVoice),
        voiceMissing: boolCell(r.voiceMissing),
        isEpisode: boolCell(r.isEpisode),
        isMulti: boolCell(r.isMulti),
        timelineHidden: boolCell(r.timelineHidden),
        timelineOnly: boolCell(r.timelineOnly),
        archiveMissing: boolCell(r.archiveMissing),
        relatedIds: joinCsvList(r.relatedIds),
        sourceId: r.sourceId ?? '',
        videoId: r.videoId ?? '',
        videoStart: numCell(r.videoStart),
        officialUrl: r.officialUrl ?? '',
        otherUrl: r.otherUrl ?? '',
        xPostUrl: r.xPostUrl ?? '',
        magazineId: r.magazineId ?? '',
      }));
    },
  },

  'costume-types': {
    file: 'costume-types.csv',
    headers: [
      'id',
      'public',
      'name',
      'date',
      'order',
      'summary',
      'description',
      'note',
      'media',
      'tags',
      'gameLimited',
      'seriesIds',
      'relatedTypeIds',
      'characters',
      'wikiUrl',
    ],
    async build() {
      const rows = await readJson(path.join(DATA_DIR, 'costume-types.json'), []);
      return rows.map((r) => ({
        id: r.id ?? '',
        public: 'TRUE',
        name: r.name ?? '',
        date: r.date ?? '',
        order: numCell(r.order),
        summary: r.summary ?? '',
        description: r.description ?? '',
        note: r.note ?? '',
        media: joinCsvList(r.media),
        tags: joinCsvList(r.tags),
        gameLimited: boolCell(r.gameLimited),
        seriesIds: joinCsvList(r.seriesIds),
        relatedTypeIds: joinCsvList(r.relatedTypeIds),
        characters: joinCsvList(r.characters),
        wikiUrl: r.wikiUrl ?? '',
      }));
    },
  },

  costumes: {
    file: 'costumes.csv',
    headers: [
      'id',
      'public',
      'name',
      'typeId',
      'character',
      'relatedCharacters',
      'seriesIds',
      'cardIds',
      'media',
      'kinds',
      'variant',
      'storyOnly',
      'role',
      'photoName',
      'note',
      'imageCredit',
      'wikiUrl',
      'order',
      'date',
    ],
    async build() {
      const rows = await readJson(path.join(DATA_DIR, 'costumes.json'), []);
      return rows.map((r) => ({
        id: r.id ?? '',
        public: 'TRUE',
        name: r.name ?? '',
        typeId: r.typeId ?? '',
        character: r.character ?? '',
        relatedCharacters: joinCsvList(r.relatedCharacters),
        seriesIds: joinCsvList(r.seriesIds),
        cardIds: joinCsvList(r.cardIds),
        media: joinCsvList(r.media),
        kinds: joinCsvList(r.kinds),
        variant: r.variant ?? '',
        storyOnly: boolCell(r.storyOnly),
        role: r.role ?? '',
        photoName: r.photoName ?? '',
        note: r.note ?? '',
        imageCredit: r.imageCredit ?? '',
        wikiUrl: r.wikiUrl ?? '',
        order: numCell(r.order),
        date: r.date ?? '',
      }));
    },
  },

  'call-table': {
    file: 'call-table.csv',
    // HANDOFF.md 3.5「呼称」シートの正式列構成に準拠 (正式移行時は migration_workbook.xlsx を使用)
    headers: ['ID', '名前', 'メインキャラID', '対象キャラID', '対象グループ名', '呼び方', '優先度', '備考・ソース'],
    async build() {
      const raw = await readJson(path.join(DATA_DIR, 'call-table.sample.json'), []);
      const rows = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
      return rows.map((r, i) => ({
        ID: r.id || `R${String(i + 1).padStart(5, '0')}`,
        名前: `${r.caller ?? ''} → ${r.targetGroup || r.target || ''}`,
        メインキャラID: r.callerId || r.caller || '',
        対象キャラID: Array.isArray(r.targetIds) && r.targetIds.length ? r.targetIds.join(',') : r.targetId || r.target || '',
        対象グループ名: r.targetGroup ?? '',
        呼び方: r.callName ?? '',
        優先度: numCell(r.priority ?? ''),
        '備考・ソース': r.note ?? '',
      }));
    },
  },
};

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  let written = 0;
  for (const [name, exp] of Object.entries(EXPORTERS)) {
    if (!want(name)) continue;
    const rows = await exp.build();
    const outPath = path.join(OUT_DIR, exp.file);
    await fs.writeFile(outPath, toCsv(exp.headers, rows), 'utf8');
    console.log(`出力: ${outPath} (${rows.length} 行)`);
    written++;
  }
  if (written === 0) {
    console.error(`対象 DB が見つかりません。指定可能: all, ${Object.keys(EXPORTERS).join(', ')}`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
