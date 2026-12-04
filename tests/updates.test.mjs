import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectUpdates,
  extractOptInContentUpdates,
  normalizeManualUpdates,
  resolveUpdateScope,
} from '../src/lib/updates.ts';

test('resolveUpdateScope: auto は種別に応じて表示先を決める', () => {
  assert.equal(resolveUpdateScope('quote', 'auto'), 'top');
  assert.equal(resolveUpdateScope('blog', 'auto'), 'top');
  assert.equal(resolveUpdateScope('database', 'auto'), 'both');
  assert.equal(resolveUpdateScope('manual', 'auto'), 'both');
  assert.equal(resolveUpdateScope('manual', 'archive'), 'archive');
  assert.equal(resolveUpdateScope('database', 'top'), 'top');
});

test('extractOptInContentUpdates: showInNews=true の記事のみ抽出し newsAt と newsText を優先する', () => {
  const items = extractOptInContentUpdates([
    {
      id: 'typo-fix',
      kind: 'blog',
      href: '/blog/typo-fix/',
      title: '誤字修正のみの記事',
      pubDate: new Date('2026-12-04'),
      showInNews: false,
    },
    {
      id: 'default-off',
      kind: 'blog',
      href: '/blog/default-off/',
      title: '未指定の既存記事',
      pubDate: new Date('2026-12-04'),
    },
    {
      id: 'opt-in-custom',
      kind: 'blog',
      href: '/blog/opt-in-custom/',
      title: '元タイトル',
      pubDate: new Date('2026-11-01'),
      showInNews: true,
      newsAt: new Date('2026-12-03'),
      newsText: '解説セクションを追記しました',
    },
    {
      id: 'opt-in-fallback',
      kind: 'blog',
      href: '/blog/opt-in-fallback/',
      title: '新規記事タイトル',
      pubDate: new Date('2026-12-02'),
      showInNews: true,
    },
  ]);

  assert.equal(items.length, 2);
  assert.deepEqual(items[0], {
    date: '2026-12-03',
    kind: 'blog',
    title: '解説セクションを追記しました',
    href: '/blog/opt-in-custom/',
    scope: 'top',
  });
  assert.deepEqual(items[1], {
    date: '2026-12-02',
    kind: 'blog',
    title: '新規記事タイトル',
    href: '/blog/opt-in-fallback/',
    scope: 'top',
  });
});

test('normalizeManualUpdates: showInNews=true のみ掲載し newsText を優先する', () => {
  const items = normalizeManualUpdates([
    { showInNews: false, newsAt: '2026-12-05', kind: 'database', title: '非表示DB' },
    { showInNews: true, newsAt: '2026-12-04', kind: 'database', title: '楽曲DB', newsText: '楽曲DBを追加', href: '/songs/' },
    { showInNews: true, newsAt: '2026-12-03', kind: 'manual', title: 'お知らせのみ', scope: 'archive' },
  ]);

  assert.equal(items.length, 2);
  assert.equal(items[0].title, '楽曲DBを追加');
  assert.equal(items[0].scope, 'both');
  assert.equal(items[1].title, 'お知らせのみ');
  assert.equal(items[1].scope, 'archive');
});

test('collectUpdates: ページ別スコープでフィルタし newsAt 降順・上限件数で返す', () => {
  const manualItems = [
    { showInNews: true, newsAt: '2026-12-01', kind: 'database', title: 'DB1', href: '/stories/' },
    { showInNews: true, newsAt: '2026-12-04', kind: 'manual', title: 'アーカイブ限定', scope: 'archive' },
    { showInNews: true, newsAt: '2026-12-03', kind: 'manual', title: '全体お知らせ', scope: 'both' },
    { showInNews: true, newsAt: '2026-12-02', kind: 'quote', title: '語録追加', scope: 'auto' },
  ];
  const contentEntries = [
    { id: 'p1', kind: 'blog', href: '/blog/p1/', title: '記事A', showInNews: true, newsAt: '2026-12-05' },
  ];

  const topItems = collectUpdates({ manualItems, contentEntries, page: 'top', limit: 3 });
  assert.deepEqual(
    topItems.map((x) => `${x.date}:${x.title}`),
    ['2026-12-05:記事A', '2026-12-03:全体お知らせ', '2026-12-02:語録追加'],
  );

  const archiveItems = collectUpdates({ manualItems, contentEntries, page: 'archive', limit: 6 });
  assert.deepEqual(
    archiveItems.map((x) => `${x.date}:${x.title}`),
    ['2026-12-04:アーカイブ限定', '2026-12-03:全体お知らせ', '2026-12-01:DB1'],
  );
});
