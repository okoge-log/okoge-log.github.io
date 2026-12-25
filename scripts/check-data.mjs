#!/usr/bin/env node
/**
 * src/data/*.json のデータ整合性・リレーション・秘匿キー混入を横断検査する品質ガード。
 *
 * 使い方:
 *   npm run check:data
 *   node scripts/check-data.mjs --strict               警告もエラー扱いにする
 *   node scripts/check-data.mjs --summary-md <path>    結果を Markdown 形式で追記出力する
 *
 * 終了コード:
 *   0: Fail なし (Warn は許容。--strict 時は Warn でも 1)
 *   1: Fail あり (JSON破損・0件・ID重複/空/不正文字・必須項目欠落・秘匿キー混入など)
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, parseArgs } from './lib/notion-import.mjs';
import { appendSummaryFile } from './lib/diff-summary.mjs';
import { normalizeXPostUrl } from '../src/lib/x-post.ts';

const args = parseArgs();
const STRICT = args.flag('--strict');
const SUMMARY_MD = args.option('--summary-md', '');

const FORBIDDEN_KEY_RE =
  /^(privateImages|privatePath|imagePaths|imageCount|imagesCount|imageTotal|totalImages|galleryCount|photoCount|privateImageCount|privateCount|hasImages?|hasPrivateImages?|withImages?|withPrivateImages?|imageFlag|imageNum|lyrics?|lyricsText|jacket|jacketImage|jacketPath|artwork|albumArtwork|artworkPath|cover|coverImage|coverPath)$/;
const NOTION_IMAGE_HOST_RE = /prod-files-secure|file\.notion\.so|s3\.us-west-2\.amazonaws\.com\/secure\.notion/;
const BAD_ID_RE = /[/?#\s\\]|[\u0000-\u001f]/;

const failures = [];
const warnings = [];
const fail = (msg) => failures.push(msg);
const warn = (msg) => warnings.push(msg);

const REQUIRED_DBS = [
  { file: 'characters.json', label: 'キャラクターDB', nameKey: 'name' },
  { file: 'units.json', label: 'ユニットDB', nameKey: 'name' },
  { file: 'stories.json', label: 'ストーリーDB', nameKey: 'name' },
  { file: 'series.json', label: 'シリーズDB', nameKey: 'name' },
  { file: 'costumes.json', label: '衣装＆立ち絵DB', nameKey: 'name' },
  { file: 'costume-types.json', label: '衣装種類DB', nameKey: 'name' },
  { file: 'documents.json', label: '資料関係DB', nameKey: 'name' },
  { file: 'cards.json', label: 'フォト&カードDB', nameKey: 'name' },
  { file: 'manga.json', label: '漫画DB', nameKey: 'name' },
  { file: 'manga-authors.json', label: '漫画作者DB', nameKey: 'name' },
  { file: 'lights.json', label: 'ライト大種別DB', nameKey: 'name', skipCountKeyCheck: true },
  { file: 'light-items.json', label: '個別ライトDB', nameKey: 'label', allowEmpty: true, skipCountKeyCheck: true },
  { file: 'songs.json', label: '楽曲DB', nameKey: 'name' },
  { file: 'albums.json', label: 'アルバムDB', nameKey: 'name' },
  { file: 'music-creators.json', label: '楽曲クリエイターDB', nameKey: 'name' },
  { file: 'quotes.json', label: '語録まとめDB', nameKey: 'title', allowKeys: ['cover'] },
];

async function readData(file) {
  const full = path.join(DATA_DIR, file);
  let raw;
  try {
    raw = await fs.readFile(full, 'utf8');
  } catch (e) {
    fail(`${file}: ファイルを読み込めません (${e.message})`);
    return null;
  }
  try {
    return { raw, data: JSON.parse(raw) };
  } catch (e) {
    fail(`${file}: JSON構文エラー (${e.message})`);
    return null;
  }
}

function isHttpUrl(v) {
  if (!v) return true;
  try {
    const u = new URL(String(v));
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function summarizeMisses(label, misses) {
  if (misses.length === 0) return;
  const head = misses.slice(0, 5).join(', ');
  warn(`${label}: ${misses.length} 件 (${head}${misses.length > 5 ? ` …ほか ${misses.length - 5} 件` : ''})`);
}

async function main() {
  const loaded = new Map();

  for (const spec of REQUIRED_DBS) {
    const res = await readData(spec.file);
    if (!res) continue;
    const { raw, data } = res;
    if (!Array.isArray(data)) {
      fail(`${spec.label} (${spec.file}): 配列ではありません`);
      continue;
    }
    if (!spec.allowEmpty && data.length === 0) {
      fail(`${spec.label} (${spec.file}): レコード件数が 0 件です`);
      continue;
    }
    if (NOTION_IMAGE_HOST_RE.test(raw)) {
      fail(`${spec.label} (${spec.file}): Notion 画像ホストURLが混入しています`);
    }

    const seen = new Set();
    const dupIds = [];
    const badIds = [];
    const emptyNames = [];
    const forbiddenKeys = new Set();

    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      if (!row || typeof row !== 'object') {
        fail(`${spec.label} (${spec.file}): 行 ${i} がオブジェクトではありません`);
        continue;
      }
      const id = String(row.id ?? '').trim();
      if (!id || BAD_ID_RE.test(id)) {
        badIds.push(id || `(空: index ${i})`);
      } else if (seen.has(id)) {
        dupIds.push(id);
      } else {
        seen.add(id);
      }

      const nameVal = String(row[spec.nameKey] ?? row.name ?? '').trim();
      if (!nameVal) emptyNames.push(id || `index ${i}`);

      for (const k of Object.keys(row)) {
        if (!spec.skipCountKeyCheck && FORBIDDEN_KEY_RE.test(k) && !(spec.allowKeys || []).includes(k)) forbiddenKeys.add(k);
        if (k === 'publicImages' && row[k] && typeof row[k] === 'object') {
          for (const p of Object.values(row[k])) {
            if (String(p).startsWith('private/')) fail(`${spec.label} (${spec.file}): id=${id} の publicImages に private/ パスが混入しています`);
          }
        }
      }
    }

    if (badIds.length) fail(`${spec.label} (${spec.file}): 不正または空の id が ${badIds.length} 件 (${badIds.slice(0, 5).join(', ')})`);
    if (dupIds.length) fail(`${spec.label} (${spec.file}): 重複 id が ${dupIds.length} 件 (${dupIds.slice(0, 5).join(', ')})`);
    if (emptyNames.length) warn(`${spec.label} (${spec.file}): ${spec.nameKey} が空の行が ${emptyNames.length} 件 (${emptyNames.slice(0, 5).join(', ')})`);
    if (forbiddenKeys.size) fail(`${spec.label} (${spec.file}): 禁止キーが混入しています (${[...forbiddenKeys].join(', ')})`);

    loaded.set(spec.file, data);
  }

  // ---- DB間リレーション整合性検査 ----
  const characters = loaded.get('characters.json') || [];
  const units = loaded.get('units.json') || [];
  const stories = loaded.get('stories.json') || [];
  const series = loaded.get('series.json') || [];
  const costumes = loaded.get('costumes.json') || [];
  const costumeTypes = loaded.get('costume-types.json') || [];
  const lights = loaded.get('lights.json') || [];
  const lightItems = loaded.get('light-items.json') || [];

  const charNames = new Set(characters.map((c) => c.name));
  const unitNames = new Set(units.map((u) => u.name));
  const storyMap = new Map(stories.map((s) => [s.id, s]));
  const seriesMap = new Map(series.map((s) => [s.id, s]));
  const costumeTypeIds = new Set(costumeTypes.map((t) => t.id));
  const lightIds = new Set(lights.map((l) => l.id));

  // ストーリーDB の参照
  const storyMissingSeries = [];
  const storyMissingChar = [];
  const storyMissingRel = [];
  const storyOneWaySeries = [];
  const badStoryUrls = [];
  for (const s of stories) {
    for (const sid of s.seriesIds || []) {
      const ser = seriesMap.get(sid);
      if (!ser) storyMissingSeries.push(`${s.id}->${sid}`);
      else if (!(ser.storyIds || []).includes(s.id)) storyOneWaySeries.push(`${s.id}<->${sid}`);
    }
    for (const c of [...(s.characters || []), ...(s.pickupCharacters || [])]) {
      if (!charNames.has(c)) storyMissingChar.push(`${s.id}:${c}`);
    }
    for (const rid of s.relatedIds || []) {
      if (!storyMap.has(rid)) storyMissingRel.push(`${s.id}->${rid}`);
    }
    for (const u of [s.officialUrl, s.otherUrl]) {
      if (u && !isHttpUrl(u)) badStoryUrls.push(`${s.id}:${u}`);
    }
    if (s.xPostUrl && !normalizeXPostUrl(s.xPostUrl)) badStoryUrls.push(`${s.id}:xPostUrl:${s.xPostUrl}`);
  }
  summarizeMisses('ストーリー→未登録シリーズID', storyMissingSeries);
  summarizeMisses('ストーリー→未登録キャラクター名', storyMissingChar);
  summarizeMisses('ストーリー→未登録関連ストーリーID', storyMissingRel);
  summarizeMisses('ストーリー↔シリーズ片方向参照', storyOneWaySeries);
  summarizeMisses('ストーリー不正URL', badStoryUrls);

  // シリーズDB の参照
  const seriesMissingStory = [];
  const seriesMissingChar = [];
  const seriesOneWayStory = [];
  const badSeriesUrls = [];
  for (const ser of series) {
    for (const stId of ser.storyIds || []) {
      const st = storyMap.get(stId);
      if (!st) seriesMissingStory.push(`${ser.id}->${stId}`);
      else if (!(st.seriesIds || []).includes(ser.id)) seriesOneWayStory.push(`${ser.id}<->${stId}`);
    }
    for (const c of ser.characters || []) {
      if (!charNames.has(c)) seriesMissingChar.push(`${ser.id}:${c}`);
    }
    for (const u of [ser.wikiUrl, ser.archiveUrl, ser.officialUrl, ser.otherUrl]) {
      if (u && !isHttpUrl(u)) badSeriesUrls.push(`${ser.id}:${u}`);
    }
  }
  summarizeMisses('シリーズ→未登録ストーリーID', seriesMissingStory);
  summarizeMisses('シリーズ→未登録キャラクター名', seriesMissingChar);
  summarizeMisses('シリーズ↔ストーリー片方向参照', seriesOneWayStory);
  summarizeMisses('シリーズ不正URL', badSeriesUrls);

  // 衣装＆立ち絵DB・衣装種類DB の参照
  const costumeMissingType = [];
  const costumeMissingSeries = [];
  const costumeMissingChar = [];
  const badCostumeUrls = [];
  for (const c of costumes) {
    if (c.typeId && !costumeTypeIds.has(c.typeId)) costumeMissingType.push(`${c.id}->${c.typeId}`);
    for (const sid of c.seriesIds || []) {
      if (!seriesMap.has(sid)) costumeMissingSeries.push(`${c.id}->${sid}`);
    }
    for (const ch of [c.character, ...(c.relatedCharacters || [])].filter(Boolean)) {
      if (!charNames.has(ch)) costumeMissingChar.push(`${c.id}:${ch}`);
    }
    if (c.wikiUrl && !isHttpUrl(c.wikiUrl)) badCostumeUrls.push(`${c.id}:${c.wikiUrl}`);
  }
  summarizeMisses('衣装＆立ち絵→未登録衣装種類ID', costumeMissingType);
  summarizeMisses('衣装＆立ち絵→未登録シリーズID', costumeMissingSeries);
  summarizeMisses('衣装＆立ち絵→未登録キャラクター名', costumeMissingChar);
  summarizeMisses('衣装＆立ち絵不正URL', badCostumeUrls);

  const typeMissingSeries = [];
  const typeMissingChar = [];
  for (const t of costumeTypes) {
    for (const sid of t.seriesIds || []) {
      if (!seriesMap.has(sid)) typeMissingSeries.push(`${t.id}->${sid}`);
    }
    for (const ch of t.characters || []) {
      if (!charNames.has(ch)) typeMissingChar.push(`${t.id}:${ch}`);
    }
  }
  summarizeMisses('衣装種類→未登録シリーズID', typeMissingSeries);
  summarizeMisses('衣装種類→未登録キャラクター名', typeMissingChar);

  // 個別ライトDB の参照
  const lightItemMissingSeries = [];
  const lightItemMissingChar = [];
  const lightItemMissingUnit = [];
  for (const item of lightItems) {
    if (!lightIds.has(item.seriesId)) lightItemMissingSeries.push(`${item.id}->${item.seriesId}`);
    for (const ch of item.characters || []) if (!charNames.has(ch)) lightItemMissingChar.push(`${item.id}:${ch}`);
    for (const u of item.units || []) if (!unitNames.has(u)) lightItemMissingUnit.push(`${item.id}:${u}`);
  }
  summarizeMisses('個別ライト→未登録親ライトID', lightItemMissingSeries);
  summarizeMisses('個別ライト→未登録キャラクター名', lightItemMissingChar);
  summarizeMisses('個別ライト→未登録ユニット名', lightItemMissingUnit);

  const lightMissingSeries = [];
  for (const light of lights) {
    for (const sid of light.seriesIds || []) {
      if (!seriesMap.has(sid)) lightMissingSeries.push(`${light.id}->${sid}`);
    }
  }
  summarizeMisses('ライト→未登録シリーズID', lightMissingSeries);

  // 公式ライトは CSV 取り込みが現行。Notion 再取得や .png パスへの巻き戻りを止める。
  const lightsMetaRes = await readData('lights.meta.json');
  const lightItemsMetaRes = await readData('light-items.meta.json');
  const lightsSource = lightsMetaRes?.data?.source;
  if (typeof lightsSource !== 'string' || !lightsSource.startsWith('csv:')) {
    fail('lights.meta.json: 取り込み元が CSV ではありません。npm run import:lights:csv で再生成してください');
  }
  const lightItemsSource = lightItemsMetaRes?.data?.source;
  if (typeof lightItemsSource !== 'string' || !lightItemsSource.startsWith('csv:')) {
    fail('light-items.meta.json: 取り込み元が CSV ではありません。npm run import:lights:csv で再生成してください');
  }
  if (lightsMetaRes?.data?.counts?.lights !== lights.length) {
    fail(`lights.json: 件数 ${lights.length} が lights.meta.json の ${lightsMetaRes?.data?.counts?.lights ?? 'なし'} と一致しません`);
  }
  if (lightItemsMetaRes?.data?.count !== lightItems.length) {
    fail(`light-items.json: 件数 ${lightItems.length} が light-items.meta.json の ${lightItemsMetaRes?.data?.count ?? 'なし'} と一致しません`);
  }
  const pngLights = lights.filter((light) => String(light.image || '').endsWith('.png')).map((light) => light.id);
  if (pngLights.length) fail(`lights.json: 画像パスが .png の行が ${pngLights.length} 件 (${pngLights.slice(0, 5).join(', ')})。公開 R2 は .webp`);

  // 漫画 × X ポストの対応表 (src/data/manga-x-links.json)
  const xLinksRes = await readData('manga-x-links.json');
  if (xLinksRes) {
    const mangaIds = new Set((loaded.get('manga.json') || []).map((m) => m.id));
    const mangaById = new Map((loaded.get('manga.json') || []).map((m) => [m.id, m]));
    const badLinks = [];
    const missingManga = [];
    const overridden = [];
    for (const [id, link] of Object.entries(xLinksRes.data?.links ?? {})) {
      if (!normalizeXPostUrl(link?.url)) badLinks.push(`${id}:${link?.url}`);
      if (!mangaIds.has(id)) missingManga.push(id);
      else if (normalizeXPostUrl(mangaById.get(id).xPostUrl) || normalizeXPostUrl(mangaById.get(id).archiveUrl)) overridden.push(id);
    }
    if (badLinks.length) fail(`manga-x-links.json: 不正なポスト URL が ${badLinks.length} 件 (${badLinks.slice(0, 5).join(', ')})`);
    summarizeMisses('漫画×Xポスト対応表→未登録の漫画ID', missingManga);
    summarizeMisses('漫画×Xポスト対応表: 漫画側に既に X のリンクがある (対応表は使われない)', overridden);
  }

  // カテゴリの色 (未設定カテゴリの通知)
  const catColorsRes = await readData('category-colors.json');
  if (catColorsRes && Array.isArray(catColorsRes.data?.colors)) {
    const unset = catColorsRes.data.colors.filter((c) => !String(c.color || '').trim()).map((c) => c.category);
    if (unset.length) warn(`category-colors.json で色未設定のカテゴリが ${unset.length} 件 (${unset.slice(0, 8).join(', ')}${unset.length > 8 ? ' …' : ''})`);
  }

  // 結果出力
  console.log(`=== データ整合性チェック (対象 ${loaded.size} DB) ===`);
  for (const f of failures) console.log(`NG   ${f}`);
  for (const w of warnings) console.log(`WARN ${w}`);
  if (failures.length === 0 && warnings.length === 0) console.log('OK   すべての検査に合格しました');
  console.log(`\n結果: Fail ${failures.length} 件 / Warn ${warnings.length} 件`);

  if (SUMMARY_MD) {
    const md = [
      '### データ整合性チェック (`npm run check:data`)',
      `- Fail: **${failures.length} 件** / Warn: **${warnings.length} 件**`,
      ...(failures.length ? ['', '#### エラー (Fail)', ...failures.map((f) => `- ${f}`)] : []),
      ...(warnings.length ? ['', '#### 警告 (Warn)', ...warnings.map((w) => `- ${w}`)] : []),
    ].join('\n');
    await appendSummaryFile(SUMMARY_MD, md);
  }

  const shouldFail = failures.length > 0 || (STRICT && warnings.length > 0);
  process.exit(shouldFail ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
