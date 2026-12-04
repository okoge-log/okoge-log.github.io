import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  episodeNumbers,
  hasExistingXLink,
  hasMarker,
  jstDate,
  linkMangaToPosts,
  mangaTitle,
  mangaXLinkView,
  MANGA_X_RULES,
  mergeMangaXLinks,
  normalizeForMatch,
  pendingRanges,
} from '../src/lib/manga-x-links.ts';
import { renderMangaXLink } from '../src/lib/story-view-link.ts';
import { createFixtureSource, createXApiSource } from '../scripts/lib/x-posts-source.mjs';
import { run } from '../scripts/sync-manga-x-links.mjs';

const POP = 'imas_poplinks';
const SIDEM = 'SideM_GS';
const post = (id, username, createdAt, text) => ({ id: String(id), username, createdAt, text });
const pm = (id, name, date, extra = {}) => ({ id, name, media: ['ポプマス'], date, ...extra });
const sm = (id, name, date, extra = {}) => ({ id, name, media: ['サイスタ'], date, archiveUrl: 'https://idolmaster-official.jp/sidem/comic', ...extra });
const urlOf = (username, id) => `https://x.com/${username}/status/${id}`;

test('公式アカウントと目印は依頼どおり', () => {
  assert.deepEqual(
    MANGA_X_RULES.map((r) => [r.media, r.username, r.marker]),
    [
      ['ポプマス', 'imas_poplinks', 'ポプマスまんが更新'],
      ['サイスタ', 'SideM_GS', 'よんこまさいどえむ'],
    ],
  );
});

test('jstDate: UTC の夜は JST では翌日になる', () => {
  assert.equal(jstDate('2021-01-18T15:30:00.000Z'), '2021-01-19');
  assert.equal(jstDate('2021-01-18T14:59:59.000Z'), '2021-01-18');
  assert.equal(jstDate('2021-12-31T15:00:00Z'), '2022-01-01');
  assert.equal(jstDate('不正'), '');
});

test('正規化・話数・タイトルの取り出し', () => {
  assert.equal(normalizeForMatch(' よんこまＳｉｄｅＭ　「守りたい・もの」 '), 'よんこまsidem守りたいもの');
  assert.deepEqual(episodeNumbers('第１０話と第 11 話'), [10, 11]);
  assert.equal(mangaTitle('よんこまさいどえむ　第1話「守りたいもの」'), '守りたいもの');
  assert.equal(mangaTitle("ポプマスまんが 第0話『ポプマスって？』"), 'ポプマスって？');
  assert.equal(mangaTitle('タイトルなし'), '');
  assert.ok(hasMarker('【ポプマスまんが 更新】です', MANGA_X_RULES[0]));
  assert.ok(!hasMarker('ポプマスの更新', MANGA_X_RULES[0]));
});

test('目印・日付(JST換算)・話数が合うポストに紐づける', () => {
  const manga = [pm('a', "ポプマスまんが 第10話『海の恵み』", '2021-01-19')];
  const posts = [
    post(1, POP, '2021-01-18T15:30:00Z', '【ポプマスまんが更新】第10話「海の恵み」'),
    post(2, POP, '2021-01-19T03:00:00Z', '関係のないお知らせ'),
  ];
  const r = linkMangaToPosts(manga, posts);
  assert.equal(r.links.a.url, urlOf(POP, 1));
  assert.equal(r.links.a.method, 'episode+title');
  assert.equal(r.links.a.postedAt, '2021-01-18T15:30:00Z');
  assert.equal(r.review.length, 0);
});

test('目印の無いポスト・別アカウントのポストは候補にしない', () => {
  const manga = [pm('a', "ポプマスまんが 第10話『海の恵み』", '2021-01-19')];
  const posts = [post(1, POP, '2021-01-19T03:00:00Z', '第10話「海の恵み」'), post(2, SIDEM, '2021-01-19T03:00:00Z', 'ポプマスまんが更新 第10話「海の恵み」')];
  const r = linkMangaToPosts(manga, posts);
  assert.deepEqual(r.links, {});
  assert.equal(r.notFound[0].reason, 'no-post');
});

test('同じ日に複数の漫画・ポストがあるときは話数・タイトルで絞る', () => {
  const manga = [
    sm('s1', 'よんこまさいどえむ　第1話「守りたいもの」', '2021-06-15'),
    sm('s2', 'よんこまさいどえむ　第2話「３人の共通点？」', '2021-06-15'),
    sm('s3', 'よんこまさいどえむ　第3話「有意義な時間」', '2021-06-15'),
  ];
  const posts = [
    post(1, SIDEM, '2021-06-15T03:00:00Z', '#よんこまさいどえむ 第1話「守りたいもの」'),
    post(2, SIDEM, '2021-06-15T03:10:00Z', '#よんこまさいどえむ 第2話 更新'),
    post(3, SIDEM, '2021-06-15T03:20:00Z', '#よんこまさいどえむ 更新しました'),
  ];
  const r = linkMangaToPosts(manga, posts);
  assert.equal(r.links.s1.url, urlOf(SIDEM, 1));
  assert.equal(r.links.s2.url, urlOf(SIDEM, 2));
  assert.equal(r.links.s2.method, 'episode');
  assert.equal(r.links.s3, undefined);
  assert.equal(r.review.find((x) => x.id === 's3').reason, 'ambiguous');
});

test('話数が食い違うポストは外す (確信が持てなければ設定しない)', () => {
  const manga = [sm('s5', 'よんこまさいどえむ　第5話 「コンビネーション！」', '2021-06-18')];
  const posts = [post(1, SIDEM, '2021-06-18T03:00:00Z', '#よんこまさいどえむ 第6話「がんばる」')];
  const r = linkMangaToPosts(manga, posts);
  assert.deepEqual(r.links, {});
  assert.equal(r.notFound[0].reason, 'no-post');
});

test('同点の候補が複数あれば要確認 (候補の URL を残す)', () => {
  const manga = [sm('s1', 'よんこまさいどえむ　第1話「守りたいもの」', '2021-06-15')];
  const posts = [
    post(1, SIDEM, '2021-06-15T01:00:00Z', '#よんこまさいどえむ 第1話「守りたいもの」'),
    post(2, SIDEM, '2021-06-15T09:00:00Z', '#よんこまさいどえむ 第1話「守りたいもの」 (再掲)'),
  ];
  const r = linkMangaToPosts(manga, posts);
  assert.deepEqual(r.links, {});
  assert.deepEqual(r.review[0].candidates, [urlOf(SIDEM, 1), urlOf(SIDEM, 2)]);
});

test('決め手が無くても、同じ日・同じ媒体の漫画もポストも 1 件だけなら紐づける (date-unique)', () => {
  const r = linkMangaToPosts([pm('a', 'ポプマスまんが 第31話『憧れのお店』', '2021-05-07')], [post(1, POP, '2021-05-07T03:00:00Z', 'ポプマスまんが更新です')]);
  assert.equal(r.links.a.method, 'date-unique');
  const two = linkMangaToPosts(
    [pm('a', 'ポプマスまんが 第31話『憧れのお店』', '2021-05-07'), pm('b', 'ポプマスまんが 第32話『別の話』', '2021-05-07')],
    [post(1, POP, '2021-05-07T03:00:00Z', 'ポプマスまんが更新です')],
  );
  assert.deepEqual(two.links, {});
  assert.equal(two.review.length, 2);
});

test('前後 1 日のポストは話数かタイトルが合うときだけ。同日の一致があればそちらを優先', () => {
  const manga = [pm('a', "ポプマスまんが 第10話『海の恵み』", '2021-01-19')];
  const near = linkMangaToPosts(manga, [post(1, POP, '2021-01-20T03:00:00Z', 'ポプマスまんが更新 第10話')]);
  assert.equal(near.links.a.url, urlOf(POP, 1));
  const weak = linkMangaToPosts(manga, [post(1, POP, '2021-01-20T03:00:00Z', 'ポプマスまんが更新')]);
  assert.deepEqual(weak.links, {});
  const far = linkMangaToPosts(manga, [post(1, POP, '2021-01-22T03:00:00Z', 'ポプマスまんが更新 第10話')]);
  assert.deepEqual(far.links, {});
  const both = linkMangaToPosts(manga, [post(1, POP, '2021-01-20T03:00:00Z', 'ポプマスまんが更新 第10話'), post(2, POP, '2021-01-19T03:00:00Z', 'ポプマスまんが更新 第10話')]);
  assert.equal(both.links.a.url, urlOf(POP, 2));
});

test('既に X のリンクがある漫画・対応表に登録済みの漫画は上書きしない', () => {
  const posts = [post(1, POP, '2021-01-19T03:00:00Z', 'ポプマスまんが更新 第10話「海の恵み」')];
  const name = "ポプマスまんが 第10話『海の恵み』";
  assert.equal(linkMangaToPosts([pm('a', name, '2021-01-19', { archiveUrl: 'https://x.com/imas_poplinks/status/1351454354985930754' })], posts).skipped[0].reason, 'existing-x');
  assert.equal(linkMangaToPosts([pm('a', name, '2021-01-19', { xPostUrl: 'https://twitter.com/foo/status/1?s=20' })], posts).skipped[0].reason, 'existing-x');
  assert.equal(linkMangaToPosts([pm('a', name, '2021-01-19')], posts, { existingLinkIds: new Set(['a']) }).skipped[0].reason, 'existing-link');
  assert.ok(hasExistingXLink({ archiveUrl: 'https://x.com/a/status/1' }));
  assert.ok(!hasExistingXLink({ archiveUrl: 'https://idolmaster-official.jp/sidem/comic' }));
});

test('メディアが対象外の漫画は扱わない / 日付が無い・月までのものは対象外として記録', () => {
  const posts = [post(1, POP, '2021-01-19T03:00:00Z', 'ポプマスまんが更新')];
  const r = linkMangaToPosts(
    [
      { id: 'm', name: 'モバエムの漫画', media: ['モバエム'], date: '2021-01-19' },
      pm('nodate', '第1話『アイデア』', undefined),
      pm('month', 'ポプマスまんが 第1話『x』', '2021-01'),
    ],
    posts,
  );
  assert.deepEqual(r.links, {});
  assert.deepEqual(r.skipped.map((s) => [s.id, s.reason]), [['nodate', 'no-date'], ['month', 'month-only']]);
});

test('取得範囲より前の漫画は「範囲外」(該当なしと区別)', () => {
  const r = linkMangaToPosts([pm('a', 'ポプマスまんが 第1話『x』', '2020-12-20')], [], { coverageFrom: { [POP]: '2021-03-01' } });
  assert.equal(r.notFound[0].reason, 'out-of-coverage');
});

test('pendingRanges: 紐づけ待ちの漫画の期間をアカウントごとに求める', () => {
  const r = pendingRanges([
    pm('a', 'x', '2021-01-19'),
    pm('b', 'x', '2021-03-01'),
    pm('c', 'x', '2021-02-01', { archiveUrl: 'https://x.com/a/status/1' }),
    sm('d', 'y', '2021-06-15'),
    pm('e', 'x', undefined),
  ]);
  assert.deepEqual(r, { [POP]: { from: '2021-01-19', to: '2021-03-01', count: 2 }, [SIDEM]: { from: '2021-06-15', to: '2021-06-15', count: 1 } });
});

test('mergeMangaXLinks: 元データの xPostUrl (手動入力) を優先し、元データは書き換えない', () => {
  const raw = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B', xPostUrl: 'https://x.com/manual/status/9' }, { id: 'c', name: 'C' }];
  const file = { links: { a: { url: 'https://x.com/imas_poplinks/status/1' }, b: { url: 'https://x.com/imas_poplinks/status/2' }, z: { url: 'https://x.com/a/status/3' } } };
  const merged = mergeMangaXLinks(raw, file);
  assert.equal(merged[0].xPostUrl, 'https://x.com/imas_poplinks/status/1');
  assert.equal(merged[1].xPostUrl, 'https://x.com/manual/status/9');
  assert.equal(merged[2].xPostUrl, undefined);
  assert.equal(raw[0].xPostUrl, undefined);
  assert.deepEqual(mergeMangaXLinks(raw, null), raw);
});

test('mangaXLinkView / renderMangaXLink: 「Xの投稿へ」', () => {
  assert.deepEqual(mangaXLinkView({ xPostUrl: 'https://x.com/a/status/1', archiveUrl: 'https://asobistory.asobistore.jp/x' }), { xUrl: 'https://x.com/a/status/1', showArchive: true });
  assert.deepEqual(mangaXLinkView({ archiveUrl: 'https://twitter.com/a/status/2?s=20' }), { xUrl: 'https://x.com/a/status/2', showArchive: false });
  assert.deepEqual(mangaXLinkView({ archiveUrl: 'https://idolmaster-official.jp/sidem/comic' }), { xUrl: '', showArchive: true });
  const html = renderMangaXLink('https://x.com/a/status/1');
  assert.match(html, /Xの投稿へ/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.match(html, /target="_blank"/);
  assert.equal(renderMangaXLink(''), '');
  assert.equal(renderMangaXLink('javascript:alert(1)'), '');
});

const jsonRes = (body, init = {}) => ({ ok: (init.status ?? 200) < 400, status: init.status ?? 200, headers: { get: (k) => init.headers?.[k.toLowerCase()] ?? null }, json: async () => body });

test('X API 取得元: ユーザー解決・ページ送り・認証ヘッダ・期間指定', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url: new URL(url), auth: opts.headers.Authorization });
    const u = new URL(url);
    if (u.pathname === '/2/users/by/username/imas_poplinks') return jsonRes({ data: { id: '77' } });
    if (!u.searchParams.get('pagination_token')) return jsonRes({ data: [{ id: '1', text: 'a', created_at: '2021-01-19T00:00:00.000Z' }], meta: { next_token: 'T2', result_count: 1 } });
    return jsonRes({ data: [{ id: '2', text: 'b', created_at: '2021-01-18T00:00:00.000Z' }], meta: { result_count: 1 } });
  };
  const source = createXApiSource({ bearerToken: 'TEST_TOKEN', fetchImpl });
  const got = await source.fetchPosts({ username: 'imas_poplinks', startTime: '2021-01-17T00:00:00Z', endTime: '2021-01-21T00:00:00Z' });
  assert.deepEqual(got.posts.map((p) => [p.id, p.username]), [['1', 'imas_poplinks'], ['2', 'imas_poplinks']]);
  assert.equal(got.coverageFrom, null);
  assert.equal(calls.length, 3);
  assert.ok(calls.every((c) => c.auth === 'Bearer TEST_TOKEN'));
  assert.equal(calls[1].url.pathname, '/2/users/77/tweets');
  assert.equal(calls[1].url.searchParams.get('start_time'), '2021-01-17T00:00:00Z');
  assert.equal(calls[1].url.searchParams.get('tweet.fields'), 'created_at');
  assert.equal(calls[2].url.searchParams.get('pagination_token'), 'T2');
});

test('X API 取得元: 全期間検索は目印で絞り込む / 取得できた最古が開始より大きく新しいと範囲外扱い', async () => {
  let query = '';
  const search = createXApiSource({
    bearerToken: 't',
    endpoint: 'search',
    fetchImpl: async (url) => {
      query = new URL(url).searchParams.get('query');
      return jsonRes({ data: [{ id: '1', text: 'a', created_at: '2021-01-19T00:00:00.000Z' }], meta: {} });
    },
  });
  await search.fetchPosts({ username: 'SideM_GS', marker: 'よんこまさいどえむ', startTime: '2021-01-01T00:00:00Z' });
  assert.equal(query, 'from:SideM_GS -is:retweet "よんこまさいどえむ"');

  const timeline = createXApiSource({
    bearerToken: 't',
    fetchImpl: async (url) =>
      new URL(url).pathname.startsWith('/2/users/by')
        ? jsonRes({ data: { id: '1' } })
        : jsonRes({ data: [{ id: '1', text: 'a', created_at: '2023-01-19T00:00:00.000Z' }], meta: {} }),
  });
  const got = await timeline.fetchPosts({ username: 'x', startTime: '2021-06-01T00:00:00Z' });
  assert.equal(got.coverageFrom, '2023-01-19T00:00:00.000Z');
});

test('X API 取得元: 429 は待って再試行 / 401 はトークンを含まない分かりやすいエラー', async () => {
  let n = 0;
  const waits = [];
  const source = createXApiSource({
    bearerToken: 'SECRET_VALUE',
    sleep: async (ms) => waits.push(ms),
    fetchImpl: async (url) => {
      if (new URL(url).pathname.startsWith('/2/users/by')) {
        n++;
        return n === 1 ? jsonRes({}, { status: 429, headers: { 'x-rate-limit-reset': String(Math.floor(Date.now() / 1000) + 5) } }) : jsonRes({ data: { id: '1' } });
      }
      return jsonRes({ data: [], meta: {} });
    },
  });
  await source.fetchPosts({ username: 'x' });
  assert.equal(waits.length, 1);
  assert.ok(waits[0] >= 1000 && waits[0] < 10_000);

  const denied = createXApiSource({ bearerToken: 'SECRET_VALUE', fetchImpl: async () => jsonRes({ title: 'Unauthorized' }, { status: 401 }) });
  await assert.rejects(denied.fetchPosts({ username: 'x' }), (e) => /401/.test(e.message) && !e.message.includes('SECRET_VALUE'));
  assert.throws(() => createXApiSource({ bearerToken: '' }));
});

test('フィクスチャ取得元: アカウントと期間で絞り込む', async () => {
  const source = createFixtureSource(new URL('./fixtures/manga-x-posts.json', import.meta.url).pathname);
  const pop = await source.fetchPosts({ username: POP, startTime: '2021-01-17T00:00:00Z', endTime: '2021-01-21T00:00:00Z' });
  assert.equal(pop.posts.length, 2);
  const none = await source.fetchPosts({ username: POP, startTime: '2022-01-01T00:00:00Z' });
  assert.equal(none.posts.length, 0);
});

test('スクリプト: フィクスチャで実行 → 対応表と要確認ファイルを書く。既存リンクは上書きせず、トークンが無ければスキップ', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'manga-x-'));
  const files = { manga: path.join(dir, 'manga.json'), links: path.join(dir, 'links.json'), review: path.join(dir, 'review.json') };
  await writeFile(
    files.manga,
    JSON.stringify([
      pm('p10', "ポプマスまんが 第10話『海の恵み』", '2021-01-19'),
      pm('p11', "ポプマスまんが 第11話『キラキラ』", '2021-01-22', { archiveUrl: 'https://x.com/imas_poplinks/status/1352541515730489346' }),
      sm('s1', 'よんこまさいどえむ　第1話「守りたいもの」', '2021-06-15'),
      sm('s2', 'よんこまさいどえむ　第2話「３人の共通点？」', '2021-06-15'),
      sm('s9', 'よんこまさいどえむ　第9話「ひみつ」', '2021-06-15'),
      sm('s5', 'よんこまさいどえむ　第5話「あとで」', '2021-06-18'),
    ]),
  );
  const logs = [];
  const base = ['--manga', files.manga, '--links', files.links, '--review', files.review];
  const fixture = new URL('./fixtures/manga-x-posts.json', import.meta.url).pathname;

  const skipped = await run(base, {}, (l) => logs.push(l));
  assert.equal(skipped.skipped, true);
  await assert.rejects(readFile(files.links, 'utf8'));

  const dry = await run([...base, '--fixture', fixture, '--dry-run'], {}, (l) => logs.push(l));
  assert.equal(dry.added, 3);
  await assert.rejects(readFile(files.links, 'utf8'));

  const res = await run([...base, '--fixture', fixture], {}, (l) => logs.push(l));
  assert.equal(res.added, 3);
  const links = JSON.parse(await readFile(files.links, 'utf8'));
  assert.deepEqual(Object.keys(links.links), ['p10', 's1', 's2']);
  assert.equal(links.links.p10.url, 'https://x.com/imas_poplinks/status/9000000000000000001');
  assert.equal(links.links.s1.url, 'https://x.com/SideM_GS/status/9000000000000000003');
  const review = JSON.parse(await readFile(files.review, 'utf8'));
  assert.ok(review.items.some((i) => i.id === 's9' && i.reason === 'ambiguous'));
  assert.ok(!review.items.some((i) => i.id === 'p11'));

  await writeFile(files.links, JSON.stringify({ updatedAt: 'x', links: { ...links.links, p10: { url: 'https://x.com/manual/status/1' } } }));
  const again = await run([...base, '--fixture', fixture], {}, (l) => logs.push(l));
  assert.equal(again.added, 0);
  assert.equal(JSON.parse(await readFile(files.links, 'utf8')).links.p10.url, 'https://x.com/manual/status/1');
});
