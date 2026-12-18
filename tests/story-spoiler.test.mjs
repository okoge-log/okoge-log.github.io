import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SPOILER_FACET_OPTIONS,
  SPOILER_OPEN_FACET,
  normalizeSpoilerFacet,
  addMonthsYmd,
  daysBetweenYmd,
  isYmd,
  monthsBetweenYmd,
  spoilerBuckets,
  spoilerEpisodeLabel,
  spoilerStatus,
  spoilerUnlockDate,
  todayJst,
} from '../src/lib/story-spoiler.ts';

test('todayJst は Asia/Tokyo の暦日 (UTC 夜は翌日)', () => {
  assert.equal(todayJst(new Date('2024-01-15T14:59:59.999Z')), '2024-01-15');
  assert.equal(todayJst(new Date('2024-01-15T15:00:00.000Z')), '2024-01-16');
  assert.equal(todayJst(new Date('2023-12-31T15:00:00.000Z')), '2024-01-01');
});

test('isYmd / daysBetweenYmd', () => {
  assert.equal(isYmd('2024-01-15'), true);
  assert.equal(isYmd('2024-1-15'), false);
  assert.equal(isYmd('2024-02-30'), false);
  assert.equal(daysBetweenYmd('2024-01-15', '2024-01-15'), 0);
  assert.equal(daysBetweenYmd('2024-01-15', '2024-01-16'), 1);
  assert.equal(daysBetweenYmd('2024-01-16', '2024-01-15'), -1);
  assert.equal(daysBetweenYmd('2024-01-31', '2024-03-01'), 30);
});

test('monthsBetweenYmd は完成した月数 (日が足りなければ繰り下げ)', () => {
  assert.equal(monthsBetweenYmd('2024-01-15', '2024-07-14'), 5);
  assert.equal(monthsBetweenYmd('2024-01-15', '2024-07-15'), 6);
  assert.equal(monthsBetweenYmd('2024-01-15', '2024-07-16'), 6);
  assert.equal(monthsBetweenYmd('2024-01-31', '2024-02-29'), 0);
  assert.equal(monthsBetweenYmd('2024-01-31', '2024-03-31'), 2);
  assert.equal(monthsBetweenYmd('2024-01-31', '2024-07-30'), 5);
  assert.equal(monthsBetweenYmd('2024-01-31', '2024-07-31'), 6);
  assert.equal(monthsBetweenYmd('2024-08-01', '2024-01-01'), 0);
});

test('addMonthsYmd は同日優先・末日クランプ', () => {
  assert.equal(addMonthsYmd('2024-01-15', 6), '2024-07-15');
  assert.equal(addMonthsYmd('2024-01-31', 1), '2024-02-29');
  assert.equal(addMonthsYmd('2023-01-31', 1), '2023-02-28');
  assert.equal(addMonthsYmd('2024-08-31', 6), '2025-02-28');
  assert.equal(addMonthsYmd('2024-11-25', 6), '2025-05-25');
});

test('spoilerUnlockDate は初出の 6 ヶ月後', () => {
  assert.equal(spoilerUnlockDate('2024-01-15'), '2024-07-15');
  assert.equal(spoilerUnlockDate('2025-11-25'), '2026-05-25');
});

test('有償: 公開経過月数 ≥ 6 で解禁、未満は残日数付き未解禁', () => {
  const paid = ['有償'];
  const unlocked = spoilerStatus(paid, '2024-01-15', '2024-07-15');
  assert.equal(unlocked.kind, 'unlocked');
  assert.equal(unlocked.bucket, '解禁済');
  assert.equal(unlocked.label, 'ネタバレ解禁済（公開後 半年経過）');

  const locked = spoilerStatus(paid, '2024-01-15', '2024-07-14');
  assert.equal(locked.kind, 'locked');
  assert.equal(locked.bucket, '未解禁');
  assert.equal(locked.daysUntilUnlock, 1);
  assert.equal(locked.unlockDate, '2024-07-15');
  assert.equal(locked.label, 'ネタバレ未解禁（解禁まであと1日）');

  const early = spoilerStatus(paid, '2025-11-25', '2025-12-05');
  assert.equal(early.kind, 'locked');
  assert.equal(early.daysUntilUnlock, daysBetweenYmd('2025-12-05', '2026-05-25'));
  assert.equal(early.label, `ネタバレ未解禁（解禁まであと${early.daysUntilUnlock}日）`);
});

test('有償+Extra なども有償ルール。無償はネタバレOK。それ以外は対象外', () => {
  assert.equal(spoilerStatus(['有償', 'Extra'], '2020-01-01', '2026-01-01').kind, 'unlocked');
  assert.deepEqual(spoilerStatus(['無償'], '2026-12-01', '2026-12-05'), {
    kind: 'ok',
    bucket: 'ネタバレOK',
    label: 'ネタバレOK',
  });
  assert.deepEqual(spoilerStatus(['Extra'], '2020-01-01', '2026-01-01'), { kind: 'none', bucket: null, label: null });
  assert.deepEqual(spoilerStatus([], '2020-01-01', '2026-01-01'), { kind: 'none', bucket: null, label: null });
  // 有償を優先 (データ上は併用なし想定)
  assert.equal(spoilerStatus(['有償', '無償'], '2020-01-01', '2026-01-01').kind, 'unlocked');
});

test('表示ラベルと絞り込みバケット', () => {
  assert.equal(spoilerEpisodeLabel(['無償'], '2026-01-01', '2026-01-02'), 'ネタバレOK');
  assert.equal(spoilerEpisodeLabel(['Extra'], '2020-01-01', '2026-01-01'), null);
  assert.deepEqual(spoilerBuckets(['有償'], '2024-01-15', '2024-07-15'), [SPOILER_OPEN_FACET]);
  assert.deepEqual(spoilerBuckets(['有償'], '2024-01-15', '2024-07-14'), ['未解禁']);
  assert.deepEqual(spoilerBuckets(['無償'], '2024-01-15', '2024-07-14'), [SPOILER_OPEN_FACET]);
  assert.deepEqual(spoilerBuckets(['Extra'], '2024-01-15', '2024-07-14'), []);
  assert.deepEqual(
    SPOILER_FACET_OPTIONS.map((o) => o.value),
    [SPOILER_OPEN_FACET, '未解禁'],
  );
  assert.equal(normalizeSpoilerFacet('解禁済'), SPOILER_OPEN_FACET);
  assert.equal(normalizeSpoilerFacet('ネタバレOK'), SPOILER_OPEN_FACET);
  assert.equal(normalizeSpoilerFacet('未解禁'), '未解禁');
});
