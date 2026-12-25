import assert from 'node:assert/strict';
import test from 'node:test';
import { attachLightSeries, lightEventKey, matchLightSeries } from '../scripts/lib/light-series.mjs';

const series = [
  { id: 'aaaaaaaaaaaa', name: 'THE IDOLM@STER SideM 8th STAGE ～ALL H@NDS TOGETHER～', categories: ['リアルイベント'], date: '2023-10-28' },
  { id: 'bbbbbbbbbbbb', name: 'THE IDOLM@STER SideM 6thLIVE TOUR ～NEXT DESTIN@TION!～ Side TOKYO', categories: ['リアルイベント'], date: '2022-01-08' },
  { id: 'cccccccccccc', name: 'THE IDOLM@STER SideM 6thLIVE TOUR ～NEXT DESTIN@TION!～ Side KOBE', categories: ['リアルイベント'], date: '2021-11-06' },
  { id: 'dddddddddddd', name: 'THE IDOLM@STER SideM PRODUCER MEETING WELCOME TO PLEASURE 315 G＠RDEN!!!', categories: ['リアルイベント'], date: '2021-03-13' },
  { id: 'eeeeeeeeeeee', name: '315 Production presents F＠NTASTIC COMBINATION LIVE ～AtoZto!!～', categories: ['リアルイベント'], date: '2025-05-18' },
  { id: 'ffffffffffff', name: 'IDOL WORLD SUPER FESTIVAL 2026', categories: ['リアルイベント'], date: '2026-07-24' },
  { id: '111111111111', name: '6thLIVE TOUR ～NEXT DESTIN@TION!～ガシャ', categories: ['ガシャ・キャンペーン'], date: '2022-01-01' },
];

test('表記ゆれを除いて同じイベント名にする', () => {
  assert.equal(
    lightEventKey('THE IDOLM@STER SideM PM WELCOME TO PLEASURE 315 G@RDEN!!!'),
    lightEventKey('THE IDOLM@STER SideM PRODUCER MEETING WELCOME TO PLEASURE 315 G＠RDEN!!!'),
  );
  assert.equal(lightEventKey('15 Production presents F@NTASTIC COMBINATION LIVE ～AtoZto!!～'), lightEventKey(series[4].name));
});

test('完全一致と公演違いの前方一致を結びつける', () => {
  assert.deepEqual(matchLightSeries({ event: 'THE IDOLM@STER SideM 8th STAGE ～ALL H@NDS TOGETHER～' }, series), ['aaaaaaaaaaaa']);
  assert.deepEqual(
    matchLightSeries({ event: 'THE IDOLM@STER SideM 6thLIVE TOUR ～NEXT DESTIN@TION!～' }, series),
    ['bbbbbbbbbbbb', 'cccccccccccc'],
  );
  assert.deepEqual(matchLightSeries({ event: 'THE IDOLM@STER SideM PM WELCOME TO PLEASURE 315 G@RDEN!!!' }, series), ['dddddddddddd']);
});

test('名前が違うときは同じ日のリアルイベントが1件なら結びつける', () => {
  assert.deepEqual(
    matchLightSeries({ event: 'THE IDOLM@STER 20th Anniversary MORE RE@LITY LIVE IWSF2026', date: '2026-07-24' }, series),
    ['ffffffffffff'],
  );
  assert.deepEqual(matchLightSeries({ event: '横浜・八景島シーパラダイス×アイドルマスター SideM　コラボイベント', date: '2023-02-04' }, series), []);
});

test('既にある seriesIds は force なしでは残す', () => {
  const lights = [{ id: '1', event: 'THE IDOLM@STER SideM 8th STAGE ～ALL H@NDS TOGETHER～', seriesIds: ['zzzzzzzzzzzz'] }];
  assert.equal(attachLightSeries(lights, series), 0);
  assert.deepEqual(lights[0].seriesIds, ['zzzzzzzzzzzz']);
  assert.equal(attachLightSeries(lights, series, { force: true }), 1);
  assert.deepEqual(lights[0].seriesIds, ['aaaaaaaaaaaa']);
});
