import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { commitManualEntry, listManualOptions, mergeManualAdditions, planManualEntry } from '../scripts/lib/manual-entry.mjs';

const characters = [
  { name: '天道 輝', units: ['315 STARS'] },
  { name: '桜庭 薫', units: ['315 STARS'] },
];

const ctx = () => ({
  stories: [{ id: 'aaaaaaaaaaaa', name: '既存ストーリー', date: '2020-01-01', seriesIds: ['bbbbbbbbbbbb'] }],
  series: [{ id: 'bbbbbbbbbbbb', name: '既存シリーズ', date: '2020-01-01', storyIds: ['aaaaaaaaaaaa'], characters: [] }],
  characters,
});

test('ストーリーを既存シリーズへ両方向に結ぶ', () => {
  const plan = planManualEntry(
    {
      kind: 'story',
      name: '新しい話',
      date: '2026-12-17',
      media: 'ツアマス',
      categories: ['リアルイベント'],
      characters: ['天道 輝', '桜庭 薫'],
      series: ['既存シリーズ'],
      synopsis: 'あらすじ',
    },
    ctx(),
  );
  assert.equal(plan.ok, true);
  assert.match(plan.id, /^[0-9a-f]{12}$/);
  assert.equal(plan.href, `/stories/${plan.id}/`);
  assert.deepEqual(plan.seriesIds, ['bbbbbbbbbbbb']);
  assert.deepEqual(plan.story.characters, ['天道 輝', '桜庭 薫']);
  assert.deepEqual(plan.story.units, ['315 STARS']);
  assert.equal(plan.story.media, 'ツアマス');
  assert.equal(plan.story.synopsis, 'あらすじ');
  assert.equal(plan.story.published, undefined);
  assert.equal(plan.story.isEpisode, undefined);
});

test('未知のキャラクターと壊れた日付は保存しない', () => {
  const plan = planManualEntry(
    { kind: 'story', name: 'x', date: '2026/12/17', characters: ['存在しない'], series: ['無い'] },
    ctx(),
  );
  assert.equal(plan.ok, false);
  assert.ok(plan.errors.some((e) => e.includes('YYYY-MM-DD')));
  assert.ok(plan.errors.some((e) => e.includes('存在しない')));
  assert.ok(plan.errors.some((e) => e.includes('無い')));
});

test('楽曲とアルバムは名前で結び、未指定の関連は残す', () => {
  const songs = [
    { id: '111111111111', name: '曲A' },
    { id: '222222222222', name: '曲B' },
  ];
  const albums = [
    { id: '333333333333', name: '盤A' },
    { id: '444444444444', name: '盤B' },
  ];
  const base = {
    ...ctx(),
    songs,
    albums,
    stories: [{ id: 'aaaaaaaaaaaa', name: '既存ストーリー', date: '2020-01-01', seriesIds: ['bbbbbbbbbbbb'], songIds: ['111111111111'], albumIds: ['333333333333'] }],
  };
  const kept = planManualEntry({ kind: 'story', id: 'aaaaaaaaaaaa', name: '既存ストーリー' }, base);
  assert.equal(kept.ok, true);
  assert.deepEqual(kept.story.songIds, ['111111111111']);
  assert.deepEqual(kept.story.albumIds, ['333333333333']);
  const next = planManualEntry({ kind: 'story', id: 'aaaaaaaaaaaa', songs: ['曲B'], albums: [] }, base);
  assert.equal(next.ok, true);
  assert.deepEqual(next.story.songIds, ['222222222222']);
  assert.equal(next.story.albumIds, undefined);
  const seriesPlan = planManualEntry({ kind: 'series', id: 'bbbbbbbbbbbb', albums: ['盤B'] }, base);
  assert.equal(seriesPlan.ok, true);
  assert.deepEqual(seriesPlan.series.albumIds, ['444444444444']);
  const keptImages = planManualEntry({ kind: 'series', id: 'bbbbbbbbbbbb', name: '既存シリーズ' }, {
    ...base,
    series: [{ ...base.series[0], publicImages: { 1: 'series/bbbbbbbbbbbb/1.webp' } }],
  });
  assert.deepEqual(keptImages.series.publicImages, { 1: 'series/bbbbbbbbbbbb/1.webp' });
  const nextImages = planManualEntry(
    { kind: 'series', id: 'bbbbbbbbbbbb', publicImages: '1 series/bbbbbbbbbbbb/1.webp\n2 series/bbbbbbbbbbbb/2.webp' },
    { ...base, series: [{ ...base.series[0], publicImages: { 1: 'series/bbbbbbbbbbbb/1.webp' } }] },
  );
  assert.deepEqual(nextImages.series.publicImages, {
    1: 'series/bbbbbbbbbbbb/1.webp',
    2: 'series/bbbbbbbbbbbb/2.webp',
  });
  const missing = planManualEntry({ kind: 'series', id: 'bbbbbbbbbbbb', songs: ['無い曲'] }, base);
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some((e) => e.includes('無い曲')));
});

test('同名シリーズは id を要求する', () => {
  const plan = planManualEntry(
    { kind: 'series', name: '新シリーズ', stories: ['同名'] },
    {
      ...ctx(),
      stories: [
        { id: 'aaaaaaaaaaaa', name: '同名', date: '2020-01-01' },
        { id: 'cccccccccccc', name: '同名', date: '2021-01-01' },
      ],
    },
  );
  assert.equal(plan.ok, false);
  assert.ok(plan.errors.some((e) => e.includes('複数')));
});

test('手元の追加は足し、同じ id は置き換え、削除印は外す', () => {
  const seriesOut = [{ id: 'bbbbbbbbbbbb', name: 'シート', storyIds: [], characters: [] }];
  const storiesOut = [
    { id: 'aaaaaaaaaaaa', name: 'シート', date: '2020-01-01', seriesIds: [], characters: [] },
    { id: 'ffffffffffff', name: '消す', date: '2020-02-01', seriesIds: [], characters: [] },
  ];
  const added = mergeManualAdditions(seriesOut, storiesOut, {
    series: [{ id: 'dddddddddddd', name: '手動シリーズ', storyIds: ['aaaaaaaaaaaa'], characters: ['天道 輝'] }],
    stories: [
      { id: 'eeeeeeeeeeee', name: '手動ストーリー', date: '2026-12-17', seriesIds: ['bbbbbbbbbbbb'], characters: [] },
      { id: 'aaaaaaaaaaaa', name: '手元が勝つ', date: '2020-01-01', seriesIds: ['bbbbbbbbbbbb'], characters: ['天道 輝'], tags: ['残す'] },
      { id: 'ffffffffffff', deleted: true },
    ],
  });
  assert.equal(added.stories, 1);
  assert.equal(added.series, 1);
  assert.equal(added.replacedStories, 1);
  assert.equal(added.removedStories, 1);
  assert.equal(seriesOut.map((s) => s.id).join(','), 'bbbbbbbbbbbb,dddddddddddd');
  assert.equal(storiesOut.map((s) => s.id).join(','), 'aaaaaaaaaaaa,eeeeeeeeeeee');
  assert.equal(storiesOut[0].name, '手元が勝つ');
  assert.deepEqual(storiesOut[0].tags, ['残す']);
  assert.deepEqual(storiesOut[1].seriesIds, ['bbbbbbbbbbbb']);
  assert.deepEqual(seriesOut[1].refs.cards, []);
});

test('ストーリーのエピソード数・スチル・ボイス・解説を保存する', () => {
  const plan = planManualEntry(
    {
      kind: 'story',
      name: '定型の1コマ',
      date: '2026-12-25',
      media: 'ポータル',
      categories: ['アイドルたちの1コマ'],
      episodeNo: '1',
      episodeCount: '1',
      stillCount: '2',
      hasVoice: true,
      voiceWatchable: false,
      note: '解説と備考',
    },
    ctx(),
  );
  assert.equal(plan.ok, true, JSON.stringify(plan));
  assert.equal(plan.story.episodeCount, 1);
  assert.equal(plan.story.stillCount, 2);
  assert.equal(plan.story.hasVoice, true);
  assert.equal(plan.story.voiceMissing, true);
  assert.equal(plan.story.note, '解説と備考');
  assert.equal(plan.story.episodeNo, 1);
  const ordered = planManualEntry(
    { kind: 'story', name: '同日の2件目', date: '2026-12-25', order: '2' },
    ctx(),
  );
  assert.equal(ordered.ok, true, JSON.stringify(ordered));
  assert.equal(ordered.story.order, 2);
  const watchable = planManualEntry(
    { kind: 'story', id: 'aaaaaaaaaaaa', name: '既存ストーリー', hasVoice: true, voiceWatchable: true },
    ctx(),
  );
  assert.equal(watchable.story.hasVoice, true);
  assert.equal(watchable.story.voiceMissing, undefined);
});

test('半角の日常での1コマは全角のカテゴリに揃える', () => {
  const plan = planManualEntry(
    { kind: 'series', name: '1コマシリーズ', categories: ['日常での1コマ'] },
    ctx(),
  );
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.series.categories, ['日常での１コマ']);
});

test('既存ストーリーは同じ id のまま、渡していない項目を残す', () => {
  const plan = planManualEntry(
    { kind: 'story', id: 'aaaaaaaaaaaa', name: '直した話', synopsis: '新しいあらすじ' },
    {
      ...ctx(),
      stories: [{
        id: 'aaaaaaaaaaaa',
        name: '既存ストーリー',
        date: '2020-01-01',
        seriesIds: ['bbbbbbbbbbbb'],
        characters: ['天道 輝'],
        tags: ['残す'],
        relatedIds: ['cccccccccccc'],
        officialUrl: 'https://example.com/old',
      }],
    },
  );
  assert.equal(plan.ok, true);
  assert.equal(plan.updated, true);
  assert.equal(plan.id, 'aaaaaaaaaaaa');
  assert.equal(plan.story.name, '直した話');
  assert.equal(plan.story.date, '2020-01-01');
  assert.equal(plan.story.synopsis, '新しいあらすじ');
  assert.deepEqual(plan.story.tags, ['残す']);
  assert.deepEqual(plan.story.relatedIds, ['cccccccccccc']);
  assert.deepEqual(plan.seriesIds, ['bbbbbbbbbbbb']);
  assert.equal(plan.story.officialUrl, 'https://example.com/old');
  assert.equal(plan.warnings.some((w) => w.includes('既にあります')), false);
});

test('commit は JSON と手動追加ファイルを書き、リンクを両方向にする', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'okoge-entry-'));
  await fs.writeFile(path.join(dir, 'stories.json'), '[{"id":"aaaaaaaaaaaa","name":"既存ストーリー","date":"2020-01-01"}]\n');
  await fs.writeFile(path.join(dir, 'series.json'), '[{"id":"bbbbbbbbbbbb","name":"既存シリーズ","date":"2020-01-01","storyIds":["aaaaaaaaaaaa"]}]\n');
  await fs.writeFile(path.join(dir, 'characters.json'), `${JSON.stringify(characters)}\n`);

  const dry = await commitManualEntry(
    { kind: 'story', name: '下書き', date: '2026-12-17', series: 'bbbbbbbbbbbb', characters: '天道 輝' },
    { dataDir: dir, dryRun: true },
  );
  assert.equal(dry.ok, true);
  assert.equal(dry.dryRun, true);
  const untouched = JSON.parse(await fs.readFile(path.join(dir, 'stories.json'), 'utf8'));
  assert.equal(untouched.length, 1);

  const saved = await commitManualEntry(
    { kind: 'story', name: '下書き', date: '2026-12-17', series: '既存シリーズ', characters: '天道 輝', officialUrl: 'https://example.com/a' },
    { dataDir: dir },
  );
  assert.equal(saved.ok, true);
  const stories = JSON.parse(await fs.readFile(path.join(dir, 'stories.json'), 'utf8'));
  const series = JSON.parse(await fs.readFile(path.join(dir, 'series.json'), 'utf8'));
  const manual = JSON.parse(await fs.readFile(path.join(dir, 'manual-additions.json'), 'utf8'));
  assert.equal(stories.length, 2);
  assert.deepEqual(stories[1].seriesIds, ['bbbbbbbbbbbb']);
  assert.deepEqual(stories[1].units, ['315 STARS']);
  assert.ok(series[0].storyIds.includes(saved.id));
  assert.equal(manual.stories[0].id, saved.id);
  assert.equal(manual.stories[0].officialUrl, 'https://example.com/a');

  const updated = await commitManualEntry(
    { kind: 'story', id: saved.id, name: '直した下書き', series: [], synopsis: '更新後' },
    { dataDir: dir },
  );
  assert.equal(updated.ok, true);
  assert.equal(updated.updated, true);
  const stories2 = JSON.parse(await fs.readFile(path.join(dir, 'stories.json'), 'utf8'));
  const series2 = JSON.parse(await fs.readFile(path.join(dir, 'series.json'), 'utf8'));
  const manual2 = JSON.parse(await fs.readFile(path.join(dir, 'manual-additions.json'), 'utf8'));
  assert.equal(stories2.length, 2);
  assert.equal(stories2[1].name, '直した下書き');
  assert.equal(stories2[1].synopsis, '更新後');
  assert.equal(stories2[1].officialUrl, 'https://example.com/a');
  assert.deepEqual(stories2[1].seriesIds, undefined);
  assert.equal(series2[0].storyIds.includes(saved.id), false);
  assert.equal(manual2.stories.length, 1);
  assert.equal(manual2.stories[0].name, '直した下書き');
});

test('削除は行を外し、相手のリンクと削除印を残す', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'okoge-entry-delete-'));
  await fs.writeFile(path.join(dir, 'stories.json'), '[{"id":"aaaaaaaaaaaa","name":"既存ストーリー","date":"2020-01-01","seriesIds":["bbbbbbbbbbbb"]}]\n');
  await fs.writeFile(path.join(dir, 'series.json'), '[{"id":"bbbbbbbbbbbb","name":"既存シリーズ","date":"2020-01-01","storyIds":["aaaaaaaaaaaa"]}]\n');
  await fs.writeFile(path.join(dir, 'characters.json'), `${JSON.stringify(characters)}\n`);
  const { deleteManualEntry } = await import('../scripts/lib/manual-entry.mjs');
  const removed = await deleteManualEntry('story', 'aaaaaaaaaaaa', { dataDir: dir });
  assert.equal(removed.ok, true);
  const stories = JSON.parse(await fs.readFile(path.join(dir, 'stories.json'), 'utf8'));
  const series = JSON.parse(await fs.readFile(path.join(dir, 'series.json'), 'utf8'));
  const manual = JSON.parse(await fs.readFile(path.join(dir, 'manual-additions.json'), 'utf8'));
  assert.equal(stories.length, 0);
  assert.deepEqual(series[0].storyIds, []);
  assert.deepEqual(manual.stories, [{ id: 'aaaaaaaaaaaa', deleted: true }]);
});

test('リアルイベントのシリーズは公式URLに保存し、アーカイブURLは空にする', () => {
  const plan = planManualEntry(
    {
      kind: 'series',
      name: '公演',
      categories: ['リアルイベント'],
      officialUrl: 'https://idolmaster-official.jp/live_event/sidem11th/',
      archiveUrl: 'https://example.org/old',
    },
    ctx(),
  );
  assert.equal(plan.ok, true, JSON.stringify(plan));
  assert.equal(plan.series.officialUrl, 'https://idolmaster-official.jp/live_event/sidem11th/');
  assert.equal(plan.series.archiveUrl, undefined);
});

test('ストーリー編集のキャラクター候補は No 順', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'okoge-story-chars-'));
  await fs.writeFile(path.join(dir, 'stories.json'), '[]\n');
  await fs.writeFile(path.join(dir, 'series.json'), '[]\n');
  await fs.writeFile(path.join(dir, 'characters.json'), '[{"id":"4","no":4,"name":"天道 輝","reading":"てんどう あきら"},{"id":"1","no":1,"name":"天ヶ瀬 冬馬","reading":"あまがせ とうま"}]\n');
  await fs.writeFile(path.join(dir, 'story-categories.json'), '{"categories":[]}\n');
  await fs.writeFile(path.join(dir, 'songs.json'), '[]\n');
  await fs.writeFile(path.join(dir, 'albums.json'), '[]\n');
  const listed = await listManualOptions({ dataDir: dir });
  assert.deepEqual(listed.characters, ['天ヶ瀬 冬馬', '天道 輝']);
  assert.deepEqual(listed.characterCatalog.map((row) => row.value), ['天ヶ瀬 冬馬', '天道 輝']);
});
