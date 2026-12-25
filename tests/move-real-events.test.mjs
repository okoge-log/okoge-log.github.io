import test from 'node:test';
import assert from 'node:assert/strict';
import { moveRealEventsToSeries } from '../scripts/lib/move-real-events.mjs';

const live = () => ({
  id: 'aaa',
  name: 'Live',
  date: '2024-01-01',
  categories: ['リアルイベント'],
  characters: ['天ヶ瀬 冬馬', 'Other'],
  units: ['Jupiter'],
  relatedIds: ['bbb'],
  seriesIds: ['ser1'],
  officialUrl: 'https://idolmaster-official.jp/x',
  note: 'メモ',
  tags: ['TAG'],
  altNames: ['略'],
  paidTypes: ['Extra'],
  order: 3,
});

test('リアルイベントはシリーズになり、別ストーリーとのリンクは両方向で残る', () => {
  const stories = [live(), { id: 'bbb', name: 'Story', categories: ['雑誌'], relatedIds: ['aaa'], seriesIds: ['ser1'] }];
  const series = [{ id: 'ser1', name: '既存', storyIds: ['aaa', 'bbb'], relatedIds: [] }];
  assert.equal(moveRealEventsToSeries(stories, series), 1);
  assert.deepEqual(stories.map((s) => s.id), ['bbb']);
  assert.equal(stories[0].relatedIds, undefined);
  assert.deepEqual(stories[0].seriesIds, ['ser1', 'aaa']);
  const ev = series.find((s) => s.id === 'aaa');
  assert.deepEqual(ev.storyIds, ['bbb']);
  assert.deepEqual(ev.relatedIds, ['ser1']);
  assert.equal(ev.officialUrl, 'https://idolmaster-official.jp/x');
  assert.equal(ev.archiveUrl, undefined);
  assert.deepEqual(ev.characters, ['天ヶ瀬 冬馬']);
  assert.deepEqual(ev.altNames, ['略', 'TAG']);
  assert.match(ev.note, /メモ/);
  assert.match(ev.note, /Extra/);
  const prev = series.find((s) => s.id === 'ser1');
  assert.deepEqual(prev.storyIds, ['bbb']);
  assert.deepEqual(prev.relatedIds, ['aaa']);
});

test('同じIDのシリーズがあるときは移さない', () => {
  const stories = [live()];
  const series = [{ id: 'aaa', name: '既存', storyIds: [], relatedIds: [] }];
  assert.throws(() => moveRealEventsToSeries(stories, series), /aaa/);
});

test('前回残した公演同士の関連は、移し直しても両方向で残る', () => {
  const osaka = { ...live(), id: 'osaka', name: '大阪公演', relatedIds: ['bbb'], seriesIds: [] };
  const makuhari = { ...live(), id: 'makuhari', name: '幕張公演', relatedIds: ['bbb'], seriesIds: [] };
  const stories = [osaka, makuhari, { id: 'bbb', name: 'Story', categories: ['雑誌'], relatedIds: ['osaka', 'makuhari'], seriesIds: [] }];
  const series = [];
  const prev = [
    { id: 'osaka', relatedIds: ['makuhari'] },
    { id: 'makuhari', relatedIds: ['osaka'] },
  ];
  moveRealEventsToSeries(stories, series, prev);
  assert.deepEqual(series.find((s) => s.id === 'osaka').relatedIds, ['makuhari']);
  assert.deepEqual(series.find((s) => s.id === 'makuhari').relatedIds, ['osaka']);
});

test('クラスのヒーローは幕張公演の収録から外れる', () => {
  const stories = [
    { ...live(), id: 'd76fded744eb', name: '幕張公演', relatedIds: ['ef5718f84f8d', 'bbb'], seriesIds: [] },
    { id: 'ef5718f84f8d', name: 'クラスのヒーロー', categories: ['アイドルたちの1コマ'], relatedIds: ['d76fded744eb'], seriesIds: ['d76fded744eb'] },
    { id: 'bbb', name: 'Story', categories: ['雑誌'], relatedIds: ['d76fded744eb'], seriesIds: [] },
  ];
  const series = [];
  moveRealEventsToSeries(stories, series);
  const hero = stories.find((s) => s.id === 'ef5718f84f8d');
  const event = series.find((s) => s.id === 'd76fded744eb');
  assert.equal(hero.seriesIds, undefined);
  assert.equal((hero.relatedIds || []).includes('d76fded744eb'), false);
  assert.deepEqual(event.storyIds, ['bbb']);
  assert.deepEqual(stories.find((s) => s.id === 'bbb').seriesIds, ['d76fded744eb']);
});

test('2回目は何も移さない', () => {
  const stories = [live(), { id: 'bbb', name: 'Story', categories: ['雑誌'], relatedIds: ['aaa'], seriesIds: [] }];
  const series = [];
  moveRealEventsToSeries(stories, series);
  assert.equal(moveRealEventsToSeries(stories, series), 0);
});
