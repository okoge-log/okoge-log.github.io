import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ENTRY_KIND_LABEL,
  ENTRY_TYPES,
  MANGA_ONLY_PARAMS,
  STORY_KIND_LABEL,
  STORY_ONLY_PARAMS,
  compareMixed,
  legacyMangaQuery,
  mangaHasArchive,
  matchesType,
  onlyFor,
  onlyLabel,
  paramsDisabledFor,
} from '../src/lib/story-manga.ts';
import { compareStoriesNewest, compareStoriesOldest } from '../src/lib/story-sort.ts';
import { renderArchiveLink } from '../src/lib/story-view-link.ts';

const story = (id, date, extra = {}) => {
  const s = { date, media: 'モバエム', seriesOrder: null, orderValue: null, episodeNo: null, ...extra };
  return { kind: 'story', id, date, name: id, story: s };
};
const manga = (id, date, order = 0, name = id) => ({ kind: 'manga', id, date, name, order });

test('漫画以外の種別の表記は 1 か所の定数で、「ストーリー」と書かず定数から表示する', () => {
  assert.equal(STORY_KIND_LABEL, 'メイン');
  assert.equal(ENTRY_KIND_LABEL.story, STORY_KIND_LABEL);
  assert.equal(onlyLabel('story'), `${STORY_KIND_LABEL}検索のみ`);
  assert.equal(onlyLabel('manga'), '漫画検索のみ');
  const page = read('src/pages/stories/index.astro');
  const script = read('src/scripts/stories.ts');
  assert.doesNotMatch(page, /ストーリー(のみ|タグ|\/漫画)|>ストーリー</, '一覧ページに種別名の直書きがない');
  assert.doesNotMatch(script, /'ストーリー(のみ|タグ)'|>ストーリー<|「ストーリー」/, '一覧スクリプトに種別名の直書きがない');
});

test('カードと詳細ページには、種別の見える文字バッジを出さない (種別はアイコンで示し、読み上げ用の隠しテキストだけ残す)', () => {
  const script = read('src/scripts/stories.ts');
  assert.doesNotMatch(script, /KIND_BADGE/);
  assert.match(script, /KIND_SR/);
  assert.doesNotMatch(script, /bg-sky-100 px-1\.5 py-0\.5 text-\[10px\] font-bold/, 'ストーリーカードの種別バッジ');
  assert.doesNotMatch(script, /bg-(?:violet|manga)-600 px-1\.5 py-0\.5 text-\[10px\] font-bold/, '漫画カードの種別バッジ');
  assert.match(script, /class="sr-only">\$\{esc\(ENTRY_KIND_LABEL\.story\)\}/);
  const detail = read('src/pages/manga/[id].astro');
  assert.doesNotMatch(detail, /bg-(?:violet|manga)-600[^"]*"[^>]*>漫画</, '漫画詳細の種別バッジ');
  assert.match(detail, /<span class="sr-only">\{ENTRY_KIND_LABEL\.manga\}<\/span>/);
  assert.doesNotMatch(read('src/pages/stories/[id].astro'), /ENTRY_KIND_LABEL|STORY_KIND_LABEL/, 'ストーリー詳細に種別バッジは無い');
});

test('種別の絞り込み: すべて / メイン (漫画以外) / 漫画', () => {
  assert.deepEqual(
    ENTRY_TYPES.map((t) => [t.value, t.label]),
    [
      ['story', STORY_KIND_LABEL],
      ['manga', '漫画'],
    ],
  );
  assert.equal(matchesType('story', ''), true);
  assert.equal(matchesType('manga', ''), true);
  assert.equal(matchesType('story', 'story'), true);
  assert.equal(matchesType('manga', 'story'), false);
  assert.equal(matchesType('manga', 'manga'), true);
  assert.equal(matchesType('story', 'manga'), false);
  assert.equal(matchesType('manga', 'bogus'), true);
});

test('ストーリーのタグと漫画タグは別の条件 (param) で、種別専用の条件は重ならない', () => {
  assert.ok(STORY_ONLY_PARAMS.includes('tag'));
  assert.ok(MANGA_ONLY_PARAMS.includes('mangaTag'));
  assert.ok(!MANGA_ONLY_PARAMS.includes('tag'));
  for (const p of STORY_ONLY_PARAMS) assert.ok(!MANGA_ONLY_PARAMS.includes(p), p);
  for (const p of ['paid', 'spoiler', 'voice', 'still', 'major', 'category']) assert.ok(STORY_ONLY_PARAMS.includes(p), p);
  for (const p of ['author', 'scene']) assert.ok(MANGA_ONLY_PARAMS.includes(p), p);
  // 共通の条件 (キャラクター・ユニット・メディア・年・アーカイブ収録・シリーズ) は種別専用にしない
  for (const p of ['character', 'unit', 'media', 'year', 'archive', 'series', 'q']) {
    assert.ok(!STORY_ONLY_PARAMS.includes(p) && !MANGA_ONLY_PARAMS.includes(p), p);
  }
});

test('種別を選ぶと、もう一方の種別専用の条件を解除する', () => {
  assert.deepEqual(paramsDisabledFor(''), []);
  assert.deepEqual(paramsDisabledFor('manga'), STORY_ONLY_PARAMS);
  assert.deepEqual(paramsDisabledFor('story'), MANGA_ONLY_PARAMS);
});

test('種別専用の条件は、別の種別の項目には当てはまらない (漫画は有償/無償・ボイスの条件で除外)', () => {
  const paid = onlyFor('story', (e, v) => e.paidTypes.includes(v));
  assert.equal(paid({ kind: 'story', paidTypes: ['有償'] }, '有償'), true);
  assert.equal(paid({ kind: 'story', paidTypes: ['無償'] }, '有償'), false);
  assert.equal(paid({ kind: 'manga' }, '有償'), false);
  const voiceNo = onlyFor('story', (e, v) => (v === 'no' ? !e.hasVoice : e.hasVoice));
  assert.equal(voiceNo({ kind: 'manga' }, 'no'), false, '「ボイスなし」でも漫画は含めない');
  const mangaTag = onlyFor('manga', (e, v) => e.tags.includes(v));
  assert.equal(mangaTag({ kind: 'manga', tags: ['雑誌P'] }, '雑誌P'), true);
  assert.equal(mangaTag({ kind: 'story', tags: ['雑誌P'] }, '雑誌P'), false, 'ストーリーのタグは漫画タグとして扱わない');
});

test('漫画のアーカイブ収録は http(s) のアーカイブURLがあるもの', () => {
  assert.equal(mangaHasArchive('https://asobistory.asobistore.jp/comic/viewer/x/1/1'), true);
  assert.equal(mangaHasArchive(' http://example.com '), true);
  assert.equal(mangaHasArchive(''), false);
  assert.equal(mangaHasArchive('/relative/path'), false);
});

test('混在の並び: 初出の新しい順、同じ日はストーリーが先、漫画どうしは order → タイトル、日付不明は末尾', () => {
  const list = [manga('m-old', '2019-01-01'), story('s-new', '2024-05-01'), manga('m-b', '2024-05-01', 2), manga('m-a', '2024-05-01', 1), manga('m-none', ''), story('s-none', '')];
  assert.deepEqual(
    [...list].sort((a, b) => compareMixed(a, b, 'desc')).map((x) => x.id),
    ['s-new', 'm-a', 'm-b', 'm-old', 's-none', 'm-none'],
  );
  assert.deepEqual(
    [...list].sort((a, b) => compareMixed(a, b, 'asc')).map((x) => x.id),
    ['m-old', 's-new', 'm-a', 'm-b', 's-none', 'm-none'],
  );
  assert.equal(compareMixed(manga('x', '2020-01-01', 0, 'あ'), manga('y', '2020-01-01', 0, 'い')) < 0, true);
});

test('ストーリーだけを並べたときは、従来のストーリーの並びと同じ', () => {
  const list = [
    story('a', '2024-01-01', { media: 'サイスタ', orderValue: 1 }),
    story('b', '2024-01-01', { media: 'モバエム', orderValue: 2 }),
    story('c', '2024-01-01', { media: 'モバエム', orderValue: 5 }),
    story('d', '2023-12-31', { media: 'ポータル', episodeNo: 2 }),
    story('e', '2023-12-31', { media: 'ポータル', episodeNo: 1 }),
    story('f', ''),
  ];
  const byOld = (cmp) => [...list].sort((a, b) => cmp(a.story, b.story)).map((x) => x.id);
  assert.deepEqual([...list].sort((a, b) => compareMixed(a, b, 'desc')).map((x) => x.id), byOld(compareStoriesNewest));
  assert.deepEqual([...list].sort((a, b) => compareMixed(a, b, 'asc')).map((x) => x.id), byOld(compareStoriesOldest));
});

test('旧 /manga/ の URL を、種別=漫画のストーリーまとめの条件に読み替える', () => {
  assert.equal(legacyMangaQuery(''), 'type=manga');
  const p = new URLSearchParams(legacyMangaQuery('?q=カフェ&author=abc&tag=雑誌P&media=モバエム,サイスタ&scene=事務所&character=天道 輝&unit=Beit&series=s1&withLink=1&withAuthor=1&sort=author'));
  assert.equal(p.get('type'), 'manga');
  assert.equal(p.get('q'), 'カフェ');
  assert.equal(p.get('author'), 'abc');
  assert.equal(p.get('mangaTag'), '雑誌P');
  assert.equal(p.get('tag'), null, '漫画のタグはストーリーのタグ (tag) に入れない');
  assert.equal(p.get('media'), 'モバエム');
  assert.equal(p.get('scene'), '事務所');
  assert.equal(p.get('character'), '天道 輝');
  assert.equal(p.get('unit'), 'Beit');
  assert.equal(p.get('series'), 's1');
  assert.equal(p.get('archive'), 'yes');
  assert.equal(p.get('withAuthor'), null);
  assert.equal(p.get('sort'), 'author');
  assert.equal(new URLSearchParams(legacyMangaQuery('?sort=order')).get('sort'), null);
  assert.equal(new URLSearchParams(legacyMangaQuery('?sort=new')).get('sort'), null);
  assert.equal(new URLSearchParams(legacyMangaQuery('?sort=old')).get('sort'), 'old');
});

test('漫画カードのアーカイブリンク: http(s) だけ、アーカイブURL列は常に公式表示で別タブ', () => {
  const html = renderArchiveLink('https://asobistory.asobistore.jp/comic/viewer/x/1/1');
  assert.match(html, /target="_blank"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.match(html, /data-origin="official"/);
  assert.match(html, /アーカイブで読む/);
  const yt = renderArchiveLink('https://www.youtube.com/watch?v=abc');
  assert.match(yt, /data-origin="official"/);
  assert.equal(renderArchiveLink('not a url'), '');
  assert.equal(renderArchiveLink(''), '');
});

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('表示上の作者は「漫画作者」(漫画カード・詳細・一覧の絞り込み)', () => {
  const page = read('src/pages/stories/index.astro');
  assert.match(page, />漫画作者</);
  assert.match(page, /漫画タグ/);
  assert.match(page, /ENTRY_KIND_LABEL\.story\}タグ/);
  assert.match(read('src/scripts/stories.ts'), /漫画作者: /);
  const detail = read('src/pages/manga/[id].astro');
  assert.match(detail, />漫画作者</);
  assert.doesNotMatch(detail, />作者</);
});

test('ナビ: 漫画はトップ・入口カード・ヘッダー／フッターに出さず、/manga/ 系はストーリーをアクティブ表示。旧 /manga/ 一覧は転送ページ', () => {
  const site = read('src/config/site.ts');
  assert.match(site, /MANGA_LIST_HREF = '\/stories\/\?type=manga'/);
  assert.match(site, /\{ main: '\/stories\/' \}, \{ main: '\/series\/' \}/);
  assert.match(site, /href: '\/stories\/',[^}]*matchPrefixes: \['\/manga\/', '\/manga-authors\/'\]/s);
  assert.doesNotMatch(site, /officialTitle: 'SideM 漫画/);
  assert.doesNotMatch(site, /entryCardOnly:\s*true/);
  assert.match(site, /archiveNav\.filter\(\(item\) => !item\.entryCardOnly\)/);
  for (const f of ['src/components/Header.astro', 'src/components/Footer.astro', 'src/pages/index.astro']) {
    const c = read(f);
    assert.doesNotMatch(c, /siteConfig\.archiveNav\b/, f);
    assert.match(c, /siteConfig\.archiveNavLinks/, f);
  }
  assert.doesNotMatch(site, /href: '\/manga\/'/);
  const legacy = read('src/pages/manga/index.astro');
  assert.match(legacy, /legacyMangaQuery/);
  assert.match(legacy, /http-equiv="refresh"/);
});
