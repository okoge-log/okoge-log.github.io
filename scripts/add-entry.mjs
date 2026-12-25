#!/usr/bin/env node
/**
 * ストーリー / シリーズを1件追加する。
 *
 *   npm run add:entry -- story --name "タイトル" --date 2026-12-17 --media ツアマス --category リアルイベント --character "天道 輝" --series "シリーズ名"
 *   npm run add:entry -- series --name "シリーズ名" --date 2026-12-17 --media ツアマス --character "天道 輝"
 *   npm run add:entry -- story --dry-run --name "タイトル" --date 2026-12-17
 *
 * 同じ処理を画面から使うときは npm run dev の /edit/ 。
 * 既存行は --id で上書きする。渡した項目だけ変わり、それ以外は残る。
 * 保存分は src/data/manual-additions.json にも残り、シート取り込み後も手元の内容で戻る。
 */
import { commitManualEntry } from './lib/manual-entry.mjs';
import { RECORD_KINDS, commitManualRecord } from './lib/manual-records.mjs';

const argv = process.argv.slice(2);

function help() {
  console.log(`使い方:
  npm run add:entry -- story  --name <名前> --date <YYYY-MM-DD> [オプション]
  npm run add:entry -- series --name <名前> [オプション]
  既存のストーリー・シリーズは --id <12桁hex> と、変える項目だけ。

衣装・資料・カード・ライト・楽曲も同じコマンドです。
  npm run add:entry -- document --name "称号A" --category 称号 --character "天道 輝"
  npm run add:entry -- light --name "テストライト" --light-type ユニット --light-kind コンサートライト --battery "CR2016 x 2"
  既存の行を直すときは --id <id> を付けます。

オプション:
  --media <名前>           ストーリーは1つ。シリーズは繰り返すかカンマ区切り
  --category <名前>        繰り返すかカンマ区切り
  --character <名前>       キャラクターDBの名前。繰り返すかカンマ区切り
  --series <idまたは名前>  ストーリーに紐づけるシリーズ
  --story <idまたは名前>   シリーズに紐づける既存ストーリー
  --song <idまたは名前>    ストーリー・シリーズに紐づける楽曲
  --album <idまたは名前>   ストーリー・シリーズに紐づけるアルバム
  --synopsis / --note / --text
  --official-url / --other-url / --wiki-url / --archive-url / --x-url
  --episode-no / --episode-label / --order
  --episode / --serial / --voice
  --dry-run                JSON を書き換えずに結果だけ表示
`);
}

function values(name) {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === name && argv[i + 1] && !argv[i + 1].startsWith('--')) out.push(argv[++i]);
  }
  return out;
}

function value(name) {
  const all = values(name);
  return all.length ? all[all.length - 1] : '';
}

function tokens(name) {
  return values(name).flatMap((v) => v.split(/[,、\n]/).map((s) => s.trim()).filter(Boolean));
}

const kind = argv[0];
const recordKind = Boolean(RECORD_KINDS[kind]);
if (argv.includes('--help') || argv.includes('-h') || (kind !== 'story' && kind !== 'series' && !recordKind)) {
  help();
  process.exit(kind === 'story' || kind === 'series' || recordKind ? 0 : 1);
}

if (recordKind) {
  const input = {
    kind,
    id: value('--id'),
    name: value('--name'),
    date: value('--date'),
    character: values('--character').length === 1 ? values('--character')[0] : '',
    characters: tokens('--character'),
    relatedCharacters: tokens('--related-character'),
    mainCharacters: tokens('--main-character'),
    units: tokens('--unit'),
    seriesIds: tokens('--series'),
    media: tokens('--media'),
    kinds: tokens('--light-kind').length ? tokens('--light-kind') : tokens('--kind-tag'),
    categories: tokens('--category'),
    category: value('--category'),
    typeId: value('--type'),
    variant: value('--variant'),
    variantType: value('--variant-type'),
    role: value('--role'),
    label: value('--label'),
    seriesId: value('--light'),
    note: value('--note'),
    text: value('--text'),
    url: value('--url'),
    wikiUrl: value('--wiki-url'),
    officialUrl: value('--official-url'),
    video: value('--video'),
    shop: value('--shop'),
    reading: value('--reading'),
    albumIds: tokens('--album'),
    songIds: tokens('--song'),
    composerIds: tokens('--composer'),
    lyricistIds: tokens('--lyricist'),
    arrangerIds: tokens('--arranger'),
    costumeIds: tokens('--costume'),
    costumeTypeIds: tokens('--costume-type'),
    cardIds: tokens('--card'),
    batteries: tokens('--battery'),
    color: value('--color'),
    colors: tokens('--colors'),
    type: value('--light-type'),
    shortName: value('--short-name'),
    order: value('--order'),
    trackNo: value('--track-no'),
    tags: tokens('--tag'),
    aliases: tokens('--alias'),
    storyOnly: argv.includes('--story-only'),
    needsDriver: argv.includes('--driver') ? 'yes' : value('--driver'),
    publicImages: tokens('--image'),
    published: value('--published'),
    callName: value('--call-name') || value('--name'),
    callerId: value('--caller'),
    targetId: value('--target'),
    targetGroup: value('--target-group'),
    targetIds: tokens('--member'),
    firstPerson: value('--first-person'),
    brandIds: tokens('--brand'),
    unitIds: tokens('--call-unit'),
  };
  const result = await commitManualRecord(input, { dryRun: argv.includes('--dry-run') });
  if (!result.ok) {
    for (const message of result.errors) console.error(`エラー: ${message}`);
    process.exit(1);
  }
  for (const message of result.warnings) console.warn(`警告: ${message}`);
  console.log(`${result.dryRun ? '確認のみ（未保存）' : result.updated ? '更新しました' : '保存しました'}: ${result.id}  ${result.href}`);
  process.exit(0);
}

const input = { kind };
const put = (key, val) => {
  if (Array.isArray(val) ? val.length > 0 : val) input[key] = val;
};
put('id', value('--id'));
put('name', value('--name'));
put('date', value('--date'));
put('media', tokens('--media'));
put('categories', tokens('--category'));
put('characters', tokens('--character'));
put('pickupCharacters', tokens('--pickup'));
put('series', tokens('--series'));
put('stories', tokens('--story'));
put('songs', tokens('--song'));
put('albums', tokens('--album'));
put('synopsis', value('--synopsis'));
put('note', value('--note'));
put('text', value('--text'));
put('officialUrl', value('--official-url'));
put('otherUrl', value('--other-url'));
put('wikiUrl', value('--wiki-url'));
put('archiveUrl', value('--archive-url'));
put('xPostUrl', value('--x-url'));
put('sourceId', value('--source-id'));
put('videoId', value('--video-id'));
put('episodeNo', value('--episode-no'));
put('episodeLabel', value('--episode-label'));
put('order', value('--order'));
put('portalId', value('--portal-id'));
put('altNames', tokens('--alt'));
put('tags', tokens('--tag'));
if (argv.includes('--episode')) input.isEpisode = true;
if (argv.includes('--serial')) input.isSerial = true;
if (argv.includes('--voice')) input.hasVoice = true;
put('published', value('--published'));

const result = await commitManualEntry(input, { dryRun: argv.includes('--dry-run') });
if (!result.ok) {
  for (const e of result.errors) console.error(`エラー: ${e}`);
  process.exit(1);
}
for (const w of result.warnings) console.warn(`警告: ${w}`);
const saved = result.dryRun ? '確認のみ（未保存）' : result.updated ? '更新しました' : '保存しました';
console.log(`${saved}: ${result.id}  ${result.href}`);
if (result.story) console.log(JSON.stringify(result.story, null, 2));
if (result.series) console.log(JSON.stringify(result.series, null, 2));
