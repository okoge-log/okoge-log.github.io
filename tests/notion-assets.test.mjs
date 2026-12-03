import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createLimiter, createNotionApi, retryAfterMs, scrub } from '../scripts/lib/notion-api.mjs';
import { assetsOutDirProblem, convertManifestWebp, detectWebpSupport, runExport } from '../scripts/lib/notion-assets.mjs';
import { canConvert, convertWithCwebp, convertWithSharp, createWebpConverter, pickWebpMethod, readImageSize, webpAdvice } from '../scripts/lib/webp.mjs';
import { parseCliArgs } from '../scripts/download-notion-assets.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(rootDir, 'scripts', 'download-notion-assets.mjs');
const TOKEN = 'ntn_TEST_SECRET_TOKEN_0123456789';

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'notion-assets-test-'));
const json = (body, init = {}) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' }, ...init });
const rich = (text) => [{ plain_text: text }];

/** Notion API と画像ホストをまとめて模した fetch。ネットワークは一切使わない */
function createWorld() {
  const w = {
    pages: new Map(),
    blocks: new Map(),
    children: new Map(),
    databases: new Map(),
    dbRows: new Map(),
    files: new Map(), // `${host}${pathname}` -> Buffer
    expired: new Set(), // 1 回目だけ 403 を返す pathname
    apiCalls: [],
    queryBodies: [],
    apiDelayMs: 0,
    fileCalls: [],
    pageSize: 100,
    sigSeq: 0,
  };
  w.fileUrl = (name, content, host = 'https://prod-files-secure.example.com/ws') => {
    w.files.set(`${host}/${name}`, Buffer.from(content));
    return `${host}/${name}?X-Amz-Signature=sig${++w.sigSeq}&X-Amz-Expires=3600`;
  };
  w.page = (id, title, extra = {}) => {
    w.pages.set(id, { object: 'page', id, archived: false, properties: { Name: { type: 'title', title: rich(title) } }, cover: null, icon: null, ...extra });
    return id;
  };
  w.addBlocks = (parentId, blocks) => {
    for (const b of blocks) w.blocks.set(b.id, b);
    w.children.set(parentId, [...(w.children.get(parentId) || []), ...blocks]);
  };
  w.image = (id, url, { external = false, caption = '' } = {}) => ({
    object: 'block',
    id,
    type: 'image',
    has_children: false,
    image: { type: external ? 'external' : 'file', [external ? 'external' : 'file']: { url }, caption: caption ? rich(caption) : [] },
  });

  w.fetch = async (input, init = {}) => {
    const url = String(input);
    const method = init.method || 'GET';
    if (url.startsWith('https://api.notion.com/v1')) {
      w.apiCalls.push({ method, url, headers: init.headers });
      if (w.apiDelayMs) await new Promise((r) => setTimeout(r, w.apiDelayMs));
      const u = new URL(url);
      const p = u.pathname.replace('/v1', '');
      let m;
      if ((m = p.match(/^\/pages\/(.+)$/))) return w.pages.has(m[1]) ? json(w.pages.get(m[1])) : json({ code: 'object_not_found', message: 'no page' }, { status: 404 });
      if ((m = p.match(/^\/databases\/(.+)\/query$/))) {
        const all = w.dbRows.get(m[1]) || [];
        const body = init.body ? JSON.parse(init.body) : {};
        w.queryBodies.push(body);
        const start = Number(body.start_cursor || 0);
        const next = start + w.pageSize;
        return json({ results: all.slice(start, next), has_more: next < all.length, next_cursor: next < all.length ? String(next) : null });
      }
      if ((m = p.match(/^\/databases\/(.+)$/))) return w.databases.has(m[1]) ? json(w.databases.get(m[1])) : json({ code: 'object_not_found', message: 'no db' }, { status: 404 });
      if ((m = p.match(/^\/blocks\/(.+)\/children$/))) {
        const all = w.children.get(m[1]) || [];
        const start = Number(u.searchParams.get('start_cursor') || 0);
        const slice = all.slice(start, start + w.pageSize);
        const next = start + w.pageSize;
        return json({ results: slice, has_more: next < all.length, next_cursor: next < all.length ? String(next) : null });
      }
      if ((m = p.match(/^\/blocks\/(.+)$/))) {
        const b = w.blocks.get(m[1]);
        if (!b) return json({ code: 'object_not_found', message: 'no block' }, { status: 404 });
        // 取り直した URL は新しい署名になる
        const fresh = structuredClone(b);
        if (fresh.image?.file) fresh.image.file.url = fresh.image.file.url.replace(/sig\d+/, `sigfresh${++w.sigSeq}`);
        return json(fresh);
      }
      return json({ code: 'validation_error', message: 'unknown route' }, { status: 400 });
    }
    // 画像ホスト (Authorization を付けてはいけない)
    const u = new URL(url);
    const key = `${u.origin}${u.pathname}`;
    w.fileCalls.push({ method, url, headers: init.headers, key, signature: u.searchParams.get('X-Amz-Signature') });
    if (w.expired.has(u.pathname) && !u.searchParams.get('X-Amz-Signature')?.startsWith('sigfresh')) return new Response('expired', { status: 403 });
    const body = w.files.get(key);
    if (!body) return new Response('not found', { status: 404 });
    if (init.headers?.Range) return new Response(body.subarray(0, 1), { status: 206, headers: { 'content-range': `bytes 0-0/${body.length}`, 'content-length': '1', 'content-type': 'image/png' } });
    return new Response(body, { status: 200, headers: { 'content-type': u.pathname.endsWith('.webp') ? 'image/webp' : 'image/png' } });
  };
  return w;
}

const noSleep = async () => {};
const fakeApi = (world, opts = {}) => createNotionApi({ token: TOKEN, fetchImpl: world.fetch, sleepImpl: noSleep, ...opts });
const run = (world, outDir, extra = {}) =>
  runExport({ api: fakeApi(world), outDir, fetchImpl: world.fetch, sleepImpl: noSleep, ...extra });
const readManifest = (outDir) => JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));

/* ------------------------------------------------------------------ */

test('API クライアント: 429 の Retry-After を守って再試行し、全リクエストが待つ', async () => {
  let t = 1000;
  const sleeps = [];
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    if (calls <= 2) return new Response('{}', { status: 429, headers: { 'retry-after': '2' } });
    return json({ id: 'x' });
  };
  const logs = [];
  const api = createNotionApi({ token: TOKEN, fetchImpl, now: () => t, log: (m) => logs.push(m), sleepImpl: async (ms) => { sleeps.push(ms); t += ms; } });
  assert.deepEqual(await api.retrievePage('x'), { id: 'x' });
  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [2000, 2000]);
  // 何を待っているか (呼び出し種別・429・待ち秒数・再試行回数) が標準エラー用ログに出る
  assert.equal(logs.length, 2);
  assert.match(logs[0], /GET \/pages\/x.*429.*レート制限.*Retry-After 2 秒.*\(1\/6\)/);
  assert.match(logs[1], /\(2\/6\)/);
  assert.ok(logs.every((l) => !l.includes(TOKEN)));
});

test('API クライアント: Retry-After が無ければ指数バックオフ、5xx も再試行、上限で失敗してもトークンは出ない', async () => {
  let t = 0;
  const sleeps = [];
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return new Response(JSON.stringify({ code: 'internal', message: `boom ${TOKEN}` }), { status: 503 });
  };
  const api = createNotionApi({ token: TOKEN, fetchImpl, maxRetries: 3, now: () => t, sleepImpl: async (ms) => { sleeps.push(ms); t += ms; } });
  await assert.rejects(api.retrievePage('x'), (err) => {
    assert.match(err.message, /503/);
    assert.ok(!err.message.includes(TOKEN));
    return true;
  });
  assert.equal(calls, 4);
  assert.deepEqual(sleeps, [1000, 2000, 4000]);
});

test('API クライアント: 認証ヘッダと Notion-Version、ページネーション、404 のヒント', async () => {
  const world = createWorld();
  world.pageSize = 2;
  world.addBlocks('p', [1, 2, 3, 4, 5].map((n) => world.image(`b${n}`, world.fileUrl(`${n}.png`, `x${n}`))));
  const api = fakeApi(world);
  assert.equal((await api.listChildren('p')).length, 5);
  assert.equal(world.apiCalls.length, 3);
  assert.equal(world.apiCalls[0].headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(world.apiCalls[0].headers['Notion-Version'], '2022-06-28');
  await assert.rejects(api.retrievePage('nope'), (err) => {
    assert.equal(err.status, 404);
    assert.match(err.message, /接続/);
    assert.ok(!err.message.includes(TOKEN));
    return true;
  });
  assert.throws(() => createNotionApi({ token: '' }), /NOTION_TOKEN/);
});

test('scrub / retryAfterMs / createLimiter', async () => {
  assert.equal(scrub(`x ${TOKEN} https://a.example/f.png?X-Amz-Signature=abc`, [TOKEN]), 'x [token] https://a.example/f.png?…');
  assert.equal(retryAfterMs(new Response(null, { headers: { 'retry-after': '3' } })), 3000);
  assert.equal(retryAfterMs(new Response(null, { headers: { 'retry-after': new Date(10_000).toUTCString() } }), 4000), 6000);
  assert.equal(retryAfterMs(new Response(null)), null);

  const limiter = createLimiter(2);
  let active = 0;
  let peak = 0;
  for (let i = 0; i < 8; i++) {
    await limiter.submit(async () => {
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
    });
  }
  await limiter.drain();
  assert.equal(peak, 2);
  assert.equal(active, 0);
});

/* ------------------------------------------------------------------ */

function sampleWorld() {
  const world = createWorld();
  const root = world.page(uuid(1), 'ルートページ', {
    cover: { type: 'file', file: { url: world.fileUrl('cover.png', 'COVER') } },
    icon: { type: 'emoji', emoji: '🙂' },
  });
  const child = uuid(2);
  const db = uuid(3);
  const row = world.page(uuid(4), 'DB の行', { icon: { type: 'external', external: { url: 'https://img.example.com/icon.png?token=secret' } } });
  world.files.set('https://img.example.com/icon.png', Buffer.from('ICON'));
  world.page(child, '子ページ');
  world.databases.set(db, { object: 'database', id: db, title: rich('資料DB'), cover: null, icon: null });
  world.dbRows.set(db, [world.pages.get(row)]);
  world.addBlocks(root, [
    world.image('img1', world.fileUrl('a.png', 'AAAA')),
    { object: 'block', id: 'toggle1', type: 'toggle', has_children: true },
    { object: 'block', id: child, type: 'child_page', has_children: true, child_page: { title: '子ページ' } },
    { object: 'block', id: db, type: 'child_database', has_children: false, child_database: { title: '資料DB' } },
    world.image('img-ext', 'https://img.example.com/ext.jpg?sig=zzz', { external: true, caption: '外部画像' }),
  ]);
  world.files.set('https://img.example.com/ext.jpg', Buffer.from('EXT'));
  world.addBlocks('toggle1', [world.image('img-in-toggle', world.fileUrl('nested.png', 'NESTED'))]);
  world.addBlocks(child, [world.image('img-child', world.fileUrl('b.png', 'AAAA'))]); // a.png と同じ内容
  world.addBlocks(row, [world.image('img-row', world.fileUrl('row.png', 'ROW'))]);
  return { world, root, child, db, row };
}

test('再帰収集: image(file/external)・cover・icon・toggle・子ページ・子DB を集め、manifest に必要項目を残す', async () => {
  const { world, root, child, row } = sampleWorld();
  const out = tmpDir();
  const r = await run(world, out, { pages: [root] });
  assert.equal(r.stats.failed, 0, JSON.stringify(r.failures));
  assert.equal(r.found, 7); // cover, a, nested, ext, b, icon(row), row (絵文字 icon は対象外)
  const m = readManifest(out);
  const byKey = Object.fromEntries(m.items.map((i) => [i.key, i]));
  assert.deepEqual(Object.keys(byKey).sort(), ['block:img-child', 'block:img-ext', 'block:img-in-toggle', 'block:img-row', 'block:img1', `cover:${root}`, `icon:${row}`].sort());

  const a = byKey['block:img1'];
  assert.equal(a.pageId, root);
  assert.equal(a.pageTitle, 'ルートページ');
  assert.equal(a.blockId, 'img1');
  assert.equal(a.originalFilename, 'a.png');
  assert.equal(a.bytes, 4);
  assert.match(a.path, /^files\/[0-9a-f]{2}\/[0-9a-f]{64}\.png$/);
  assert.ok(fs.existsSync(path.join(out, a.path)));
  assert.equal(byKey['block:img-child'].pageId, child);
  assert.equal(byKey['block:img-child'].pageTitle, '子ページ');
  assert.equal(byKey['block:img-row'].pageTitle, 'DB の行');
  assert.equal(byKey['block:img-ext'].sourceType, 'external');
  assert.equal(byKey['block:img-ext'].caption, '外部画像');
  assert.equal(byKey['block:img-ext'].sourceUrl, 'https://img.example.com/ext.jpg');
  assert.equal(byKey[`cover:${root}`].role, 'cover');
  assert.equal(byKey[`icon:${row}`].sourceUrl, 'https://img.example.com/icon.png');

  // 署名付き URL・トークンは manifest に残らない
  const raw = fs.readFileSync(path.join(out, 'manifest.json'), 'utf8');
  assert.ok(!raw.includes('X-Amz'));
  assert.ok(!raw.includes('secret'));
  assert.ok(!raw.includes(TOKEN));
});

test('重複排除: 同じ内容は 1 ファイル、画像ホストへ Authorization を送らない', async () => {
  const { world, root } = sampleWorld();
  const out = tmpDir();
  const r = await run(world, out, { pages: [root] });
  assert.equal(r.stats.duplicates, 1);
  const files = fs.readdirSync(path.join(out, 'files'), { recursive: true }).filter((f) => /\.\w+$/.test(f));
  assert.equal(files.length, 6);
  const m = readManifest(out);
  assert.equal(m.items.find((i) => i.key === 'block:img1').path, m.items.find((i) => i.key === 'block:img-child').path);
  for (const call of world.fileCalls) assert.equal(call.headers?.Authorization, undefined);
});

test('冪等・再開: 再実行では画像を再ダウンロードしない (署名が変わっても)。欠けたファイルだけ取り直す', async () => {
  const { world, root } = sampleWorld();
  const out = tmpDir();
  await run(world, out, { pages: [root] });
  const first = world.fileCalls.length;
  assert.equal(first, 7);

  // Notion は毎回新しい署名の URL を返す
  for (const blocks of world.children.values()) for (const b of blocks) if (b.image?.file) b.image.file.url = b.image.file.url.replace(/sig\d+/, 'sigNEW');
  const r2 = await run(world, out, { pages: [root] });
  assert.equal(world.fileCalls.length, first);
  assert.equal(r2.stats.skipped, 7);
  assert.equal(r2.stats.downloaded, 0);

  // 途中で消えた / 欠けた分だけ再開
  const m = readManifest(out);
  const victim = m.items.find((i) => i.key === 'block:img-row');
  fs.rmSync(path.join(out, victim.path));
  const r3 = await run(world, out, { pages: [root] });
  assert.equal(world.fileCalls.length, first + 1);
  assert.equal(r3.stats.downloaded, 1);
  assert.equal(r3.stats.skipped, 6);
  assert.ok(fs.existsSync(path.join(out, victim.path)));
});

test('失効した URL (403) は API から取り直して 1 回だけ再試行する', async () => {
  const world = createWorld();
  const root = world.page(uuid(1), 'P');
  world.addBlocks(root, [world.image('imgX', world.fileUrl('exp.png', 'EXPIRED'))]);
  world.expired.add('/ws/exp.png');
  const out = tmpDir();
  const r = await run(world, out, { pages: [root] });
  assert.equal(r.stats.failed, 0, JSON.stringify(r.failures));
  assert.equal(r.stats.downloaded, 1);
  assert.equal(world.fileCalls.length, 2);
  assert.match(world.fileCalls[1].signature, /^sigfresh/);
  assert.ok(world.apiCalls.some((c) => c.url.endsWith('/blocks/imgX')));
});

test('ダウンロードの失敗は記録して続行し、他の画像は保存する (署名はエラー文に出ない)', async () => {
  const world = createWorld();
  const root = world.page(uuid(1), 'P');
  world.addBlocks(root, [world.image('good', world.fileUrl('good.png', 'GOOD')), world.image('bad', world.fileUrl('bad.png', 'BAD'))]);
  world.files.delete('https://prod-files-secure.example.com/ws/bad.png');
  const out = tmpDir();
  const r = await run(world, out, { pages: [root] });
  assert.equal(r.stats.downloaded, 1);
  assert.equal(r.stats.failed, 1);
  assert.equal(r.failures[0].blockId, 'bad');
  assert.ok(!JSON.stringify(r.failures).includes('X-Amz'));
  assert.equal(readManifest(out).items.length, 1);
});

test('接続できない子ページは errors に記録して他を続行する', async () => {
  const world = createWorld();
  const root = world.page(uuid(1), 'P');
  world.addBlocks(root, [
    { object: 'block', id: uuid(9), type: 'child_page', has_children: true, child_page: { title: '未共有' } },
    world.image('ok', world.fileUrl('ok.png', 'OK')),
  ]);
  const r = await run(world, tmpDir(), { pages: [root] });
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0].message, /404/);
  assert.equal(r.stats.downloaded, 1);
});

test('--database: 行ページを辿り、同じページへの循環参照でも止まる', async () => {
  const world = createWorld();
  const db = uuid(3);
  const row = world.page(uuid(4), '行');
  world.databases.set(db, { object: 'database', id: db, title: rich('DB'), cover: { type: 'external', external: { url: 'https://img.example.com/dbcover.png' } }, icon: null });
  world.files.set('https://img.example.com/dbcover.png', Buffer.from('DBCOVER'));
  world.dbRows.set(db, [world.pages.get(row)]);
  world.addBlocks(row, [
    world.image('r1', world.fileUrl('r1.png', 'R1')),
    { object: 'block', id: db, type: 'child_database', has_children: false, child_database: { title: 'DB' } },
    { object: 'block', id: row, type: 'child_page', has_children: true, child_page: { title: '行' } },
  ]);
  const out = tmpDir();
  const r = await run(world, out, { databases: [db] });
  assert.equal(r.stats.failed, 0);
  assert.equal(r.found, 2);
  assert.equal(r.databases, 1);
  assert.deepEqual(readManifest(out).items.map((i) => i.pageTitle).sort(), ['DB', '行']);
});

test('--dry-run: 件数と合計サイズ見込みだけで、何も書き込まない', async () => {
  const { world, root } = sampleWorld();
  const out = path.join(tmpDir(), 'not-created');
  const r = await run(world, out, { pages: [root], dryRun: true });
  assert.equal(r.found, 7);
  assert.equal(r.stats.toDownload, 7);
  assert.equal(r.stats.estimatedBytes, 4 + 6 + 3 + 4 + 5 + 3 + 4); // COVER AAAA NESTED EXT AAAA ICON ROW... を Content-Range の長さで合計
  assert.equal(r.stats.downloaded, 0);
  assert.ok(!fs.existsSync(out));
  // 署名付き URL は HEAD だと 403 になるため、Range GET (先頭 1 バイト) で大きさだけ確認する
  assert.ok(world.fileCalls.every((c) => c.method === 'GET' && c.headers.Range === 'bytes=0-0'));
});

test('--dry-run: 保存済みはスキップ扱い、--limit は件数を絞る', async () => {
  const { world, root } = sampleWorld();
  const out = tmpDir();
  await run(world, out, { pages: [root], limit: 3 });
  assert.equal(readManifest(out).items.length, 3);
  const dry = await run(world, out, { pages: [root], dryRun: true });
  assert.equal(dry.stats.skipped, 3);
  assert.equal(dry.stats.toDownload, 4);
});

test('同時ダウンロード数を制限する', async () => {
  const world = createWorld();
  const root = world.page(uuid(1), 'P');
  world.addBlocks(root, Array.from({ length: 10 }, (_, i) => world.image(`i${i}`, world.fileUrl(`f${i}.png`, `c${i}`))));
  let active = 0;
  let peak = 0;
  const slowFetch = async (url, init) => {
    if (String(url).startsWith('https://api.notion.com')) return world.fetch(url, init);
    peak = Math.max(peak, ++active);
    await new Promise((r) => setTimeout(r, 10));
    const res = await world.fetch(url, init);
    active--;
    return res;
  };
  const r = await runExport({ api: fakeApi(world), outDir: tmpDir(), pages: [root], fetchImpl: slowFetch, sleepImpl: noSleep, concurrency: 2 });
  assert.equal(r.stats.downloaded, 10);
  assert.ok(peak <= 2, `peak=${peak}`);
});

test('ダウンロード側の 429 (Retry-After) も待って再試行する', async () => {
  const world = createWorld();
  const root = world.page(uuid(1), 'P');
  world.addBlocks(root, [world.image('i', world.fileUrl('f.png', 'C'))]);
  let first = true;
  const sleeps = [];
  const fetchImpl = async (url, init) => {
    if (!String(url).startsWith('https://api.notion.com') && first) {
      first = false;
      return new Response('slow down', { status: 429, headers: { 'retry-after': '7' } });
    }
    return world.fetch(url, init);
  };
  const r = await runExport({ api: fakeApi(world), outDir: tmpDir(), pages: [root], fetchImpl, sleepImpl: async (ms) => { sleeps.push(ms); } });
  assert.equal(r.stats.downloaded, 1);
  assert.deepEqual(sleeps, [7000]);
});

/* ------------------------------------------------------------------ */

function webpWorld() {
  const world = createWorld();
  const root = world.page(uuid(1), 'P');
  world.addBlocks(root, [
    world.image('png', world.fileUrl('a.png', 'PNGDATA')),
    world.image('webp', world.fileUrl('b.webp', 'WEBPDATA')),
    world.image('gif', world.fileUrl('c.gif', 'GIFDATA')),
  ]);
  return { world, root };
}

test('WebP: libwebp が無い環境では壊れず、webp はコピー・それ以外は原本のみ + 理由を記録', async () => {
  const { world, root } = webpWorld();
  const out = tmpDir();
  let converted = 0;
  const r = await run(world, out, {
    pages: [root],
    webp: { copyWebp: false, maxDim: 1600, quality: 82, support: { ffmpeg: false, libwebp: false } },
    convert: async () => { converted++; },
  });
  assert.equal(converted, 0);
  assert.equal(r.stats.failed, 0);
  const byKey = Object.fromEntries(readManifest(out).items.map((i) => [i.key, i]));
  assert.match(byKey['block:webp'].webpPath, /^webp\/[0-9a-f]{64}\.webp$/);
  assert.equal(fs.readFileSync(path.join(out, byKey['block:webp'].webpPath), 'utf8'), 'WEBPDATA');
  assert.equal(byKey['block:png'].webpPath, undefined);
  assert.match(byKey['block:png'].webpNote, /libwebp/);
  assert.match(byKey['block:gif'].webpNote, /変換対象外/);
  assert.ok(fs.existsSync(path.join(out, byKey['block:png'].path)));
});

test('WebP: libwebp があれば変換 (png のみ)。--copy-webp では webp を再エンコードしない。変換失敗でも止まらない', async () => {
  const { world, root } = webpWorld();
  const out = tmpDir();
  const calls = [];
  const support = { ffmpeg: true, libwebp: true };
  const convert = async (src, dest, opts) => {
    calls.push({ src: path.extname(src), opts });
    fs.writeFileSync(dest, 'CONVERTED');
  };
  await run(world, out, { pages: [root], webp: { copyWebp: true, maxDim: 800, quality: 70, support }, convert });
  assert.deepEqual(calls, [{ src: '.png', opts: { maxDim: 800, quality: 70 } }]);
  const items = readManifest(out).items;
  assert.equal(fs.readFileSync(path.join(out, items.find((i) => i.key === 'block:png').webpPath), 'utf8'), 'CONVERTED');
  assert.equal(items.find((i) => i.key === 'block:webp').webpBytes, 8);

  const out2 = tmpDir();
  const r2 = await run(world, out2, {
    pages: [root],
    webp: { copyWebp: false, maxDim: 800, quality: 70, support },
    convert: async () => { throw new Error('ffmpeg exploded\nsecond line'); },
  });
  assert.equal(r2.stats.failed, 0);
  const png = readManifest(out2).items.find((i) => i.key === 'block:png');
  assert.match(png.webpNote, /変換に失敗 \(ffmpeg\): ffmpeg exploded$/);
  assert.ok(fs.existsSync(path.join(out2, png.path)));
});

test('WebP: 原本保存済みで webp だけ未作成なら、再実行で webp だけ追加する', async () => {
  const { world, root } = webpWorld();
  const out = tmpDir();
  await run(world, out, { pages: [root] });
  const calls = world.fileCalls.length;
  const support = { ffmpeg: true, libwebp: true };
  await run(world, out, { pages: [root], webp: { copyWebp: false, maxDim: 1600, quality: 82, support }, convert: async (_s, d) => fs.writeFileSync(d, 'W') });
  assert.equal(world.fileCalls.length, calls);
  assert.ok(readManifest(out).items.find((i) => i.key === 'block:png').webpPath);
});

/* ------------------------------------------------------------------ */

test('出力先の検査: リポジトリ外・.gitignore 済みの .notion-assets は可、公開物・未 ignore の場所は不可', () => {
  assert.equal(assetsOutDirProblem(path.join(os.tmpdir(), 'x')), '');
  assert.equal(assetsOutDirProblem(path.join(rootDir, '.notion-assets')), '');
  assert.match(assetsOutDirProblem(path.join(rootDir, 'public', 'x')), /public/);
  assert.match(assetsOutDirProblem(path.join(rootDir, 'my-assets')), /gitignore/);
  assert.match(assetsOutDirProblem(rootDir), /ルート/);
});

test('CLI 引数: ID / URL の解釈・複数指定・不正値', () => {
  const id = '0123456789abcdef0123456789abcdef';
  const dashed = '01234567-89ab-cdef-0123-456789abcdef';
  const o = parseCliArgs(['--page', `https://www.notion.so/ws/Title-${id}?pvs=4`, '--page', `${dashed},${id}`, '--database', id, '--dry-run', '--copy-webp', '--concurrency', '2', '--limit', '5']);
  assert.deepEqual(o.pages, [dashed]);
  assert.deepEqual(o.databases, [dashed]);
  assert.equal(o.dryRun, true);
  assert.equal(o.copyWebp, true);
  assert.equal(o.concurrency, 2);
  assert.equal(o.limit, 5);
  assert.match(o.out, /\.notion-assets$/);
  assert.throws(() => parseCliArgs(['--page', 'not-an-id']), /解釈できません/);
  assert.throws(() => parseCliArgs(['--concurrency', '0']), /整数/);
  assert.throws(() => parseCliArgs(['--page']), /値を指定/);
  assert.throws(() => parseCliArgs(['--token', 'x']), /NOTION_TOKEN/);
  assert.throws(() => parseCliArgs(['--unknown']), /不明/);
});

test('CLI: NOTION_TOKEN が無い / 対象が無い場合は 1 で終了し、トークンは引数で受け付けない', () => {
  const env = { ...process.env };
  delete env.NOTION_TOKEN;
  const id = '0123456789abcdef0123456789abcdef';
  let r = spawnSync('node', [script, '--page', id, '--dry-run'], { encoding: 'utf8', env });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /NOTION_TOKEN/);
  r = spawnSync('node', [script], { encoding: 'utf8', env: { ...env, NOTION_TOKEN: TOKEN } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--page/);
  assert.ok(!r.stderr.includes(TOKEN) && !r.stdout.includes(TOKEN));
  r = spawnSync('node', [script, '--page', id, '--token', TOKEN], { encoding: 'utf8', env });
  assert.equal(r.status, 1);
  assert.ok(!r.stderr.includes(TOKEN));
  r = spawnSync('node', [script, '--page', id, '--out', path.join(rootDir, 'src', 'x')], { encoding: 'utf8', env: { ...env, NOTION_TOKEN: TOKEN } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /出力先/);
  r = spawnSync('node', [script, '--help'], { encoding: 'utf8', env });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /--dry-run/);
});

/* ------------------------------------------------------------------ */
/* 進捗表示・タイムアウト・並列走査                                         */
/* ------------------------------------------------------------------ */

/** signal の abort で拒否される「応答が来ない」fetch */
const hangingFetch = (_url, init) =>
  new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));

test('タイムアウト: API が応答しなければ種別・再試行回数をログに出して再試行し、最後は失敗する', async () => {
  const logs = [];
  const api = createNotionApi({ token: TOKEN, fetchImpl: hangingFetch, sleepImpl: noSleep, timeoutMs: 20, maxRetries: 2, log: (m) => logs.push(m) });
  const started = Date.now();
  await assert.rejects(api.queryDatabase('db1'), (err) => {
    assert.match(err.message, /POST \/databases\/db1\/query.*タイムアウト.*3 回/);
    assert.ok(!err.message.includes(TOKEN));
    return true;
  });
  assert.ok(Date.now() - started < 2000);
  assert.equal(logs.length, 2);
  assert.match(logs[0], /\[Notion API\] POST \/databases\/db1\/query: .*秒応答がなく.*タイムアウト.*\(1\/2\)/);
  assert.equal(api.status().retries, 2);
  assert.equal(api.status().inflight.length, 0);
});

test('タイムアウト: 画像ホストが応答しない / 途中で止まった場合も再試行して失敗として記録し、ハングしない', async () => {
  const world = createWorld();
  const root = world.page(uuid(1), 'P');
  world.addBlocks(root, [world.image('slow', world.fileUrl('slow.png', 'S')), world.image('stall', world.fileUrl('stall.png', 'ST')), world.image('ok', world.fileUrl('ok.png', 'OK'))]);
  const logs = [];
  const fetchImpl = (url, init) => {
    const u = String(url);
    if (u.startsWith('https://api.notion.com')) return world.fetch(u, init);
    if (u.includes('/slow.png')) return hangingFetch(u, init);
    if (u.includes('/stall.png')) {
      // 先頭だけ届いて、その後は何も来ない
      const body = new ReadableStream({
        start(c) {
          c.enqueue(new Uint8Array([1, 2, 3]));
          init.signal.addEventListener('abort', () => c.error(init.signal.reason));
        },
      });
      return Promise.resolve(new Response(body, { status: 200, headers: { 'content-type': 'image/png' } }));
    }
    return world.fetch(u, init);
  };
  const r = await runExport({ api: fakeApi(world), outDir: tmpDir(), pages: [root], fetchImpl, sleepImpl: noSleep, timeoutMs: 30, maxRetries: 1, log: (m) => logs.push(m), progressIntervalMs: 1000 });
  assert.equal(r.stats.downloaded, 1);
  assert.equal(r.stats.failed, 2);
  const byBlock = Object.fromEntries(r.failures.map((f) => [f.blockId, f.message]));
  assert.match(byBlock.slow, /タイムアウト/);
  assert.match(byBlock.stall, /タイムアウト/);
  assert.ok(logs.some((l) => /\[ダウンロード\] slow\.png \(block:slow\): .*タイムアウト.*\(1\/1\)/.test(l)));
  assert.ok(logs.some((l) => /\[ダウンロード\] stall\.png .*データが届かずタイムアウト.*\(1\/2\)/.test(l)));
  assert.ok(logs.every((l) => !l.includes('X-Amz')));
});

test('進捗表示: 走査中に 1 行ずつ (ページ・ブロック・画像・API 待ち・経過時間) を出し、走査完了の要約も出す', async () => {
  const world = createWorld();
  world.apiDelayMs = 15;
  const db = uuid(3);
  world.databases.set(db, { object: 'database', id: db, title: rich('DB'), cover: null, icon: null });
  const rows = Array.from({ length: 12 }, (_, i) => world.page(uuid(100 + i), `行${i}`));
  world.dbRows.set(db, rows.map((id) => world.pages.get(id)));
  rows.forEach((id, i) => world.addBlocks(id, [world.image(`img${i}`, world.fileUrl(`r${i}.png`, `c${i}`))]));
  const logs = [];
  const r = await run(world, tmpDir(), { databases: [db], dryRun: true, log: (m) => logs.push(m), progressIntervalMs: 20, scanConcurrency: 2 });
  assert.equal(r.found, 12);
  const progress = logs.filter((l) => l.startsWith('[進捗'));
  assert.ok(progress.length >= 2, `progress lines: ${progress.length}`);
  for (const l of progress) assert.match(l, /^\[進捗 \d+:\d{2}\] ・ 走査: ページ \d+ \/ ブロック \d+(?: \/ DB行 \d+)? \/ 画像 \d+ ・ サイズ確認 \d+\/\d+ ・ API 実行中 \d+ 件/);
  assert.ok(progress.some((l) => /API 実行中 [12] 件 \(最長 (GET|POST) \//.test(l)));
  assert.match(logs[0], /走査を開始/);
  assert.ok(logs.some((l) => /^走査完了 \(\d+:\d{2}\): ページ 12 \/ データベース 1 \/ ブロック 12 \/ 画像 12 件/.test(l)));
  assert.equal(r.rows, 12);
  assert.equal(r.blocks, 12);
  assert.ok(logs.every((l) => !l.includes(TOKEN)));
  // 本取得でも同じ形式 (保存 / スキップ / 失敗)
  const logs2 = [];
  await run(world, tmpDir(), { databases: [db], log: (m) => logs2.push(m), progressIntervalMs: 20 });
  assert.ok(logs2.some((l) => /^\[進捗 .*保存 \d+ \/ スキップ \d+ \/ 失敗 \d+/.test(l)));
});

test('DB クエリは start_cursor で最後まで辿り、行の走査は 1 ページ取れ次第始まる', async () => {
  const world = createWorld();
  world.pageSize = 100;
  const db = uuid(3);
  world.databases.set(db, { object: 'database', id: db, title: rich('DB'), cover: null, icon: null });
  const rows = Array.from({ length: 250 }, (_, i) => world.page(uuid(1000 + i), `行${i}`));
  world.dbRows.set(db, rows.map((id) => world.pages.get(id)));
  rows.forEach((id, i) => world.addBlocks(id, i % 50 === 0 ? [world.image(`img${i}`, world.fileUrl(`r${i}.png`, `c${i}`))] : []));
  const r = await run(world, tmpDir(), { databases: [db], dryRun: true });
  assert.equal(r.rows, 250);
  assert.equal(r.pages, 250);
  assert.equal(r.found, 5);
  assert.deepEqual(world.queryBodies.map((b) => b.start_cursor), [undefined, '100', '200']);
});

test('走査は API の同時実行数まで並列になり、深い入れ子でもデッドロックしない', async () => {
  const world = createWorld();
  world.apiDelayMs = 10;
  const db = uuid(3);
  world.databases.set(db, { object: 'database', id: db, title: rich('DB'), cover: null, icon: null });
  const rows = Array.from({ length: 30 }, (_, i) => world.page(uuid(2000 + i), `行${i}`));
  world.dbRows.set(db, rows.map((id) => world.pages.get(id)));
  rows.forEach((id, i) => world.addBlocks(id, [world.image(`img${i}`, world.fileUrl(`r${i}.png`, `c${i}`))]));
  let active = 0;
  let peak = 0;
  const countingFetch = async (url, init) => {
    if (!String(url).startsWith('https://api.notion.com')) return world.fetch(url, init);
    peak = Math.max(peak, ++active);
    try {
      return await world.fetch(url, init);
    } finally {
      active--;
    }
  };
  const mk = (n) => createNotionApi({ token: TOKEN, fetchImpl: countingFetch, sleepImpl: noSleep, concurrency: n });
  const t0 = Date.now();
  const serial = await runExport({ api: mk(1), outDir: tmpDir(), databases: [db], dryRun: true, scanConcurrency: 1, fetchImpl: world.fetch, sleepImpl: noSleep });
  const serialMs = Date.now() - t0;
  assert.equal(serial.found, 30);
  assert.equal(peak, 1);
  peak = 0;
  const t1 = Date.now();
  const parallel = await runExport({ api: mk(4), outDir: tmpDir(), databases: [db], dryRun: true, scanConcurrency: 4, fetchImpl: world.fetch, sleepImpl: noSleep });
  const parallelMs = Date.now() - t1;
  assert.equal(parallel.found, 30);
  assert.ok(peak > 1 && peak <= 4, `peak=${peak}`);
  assert.ok(parallelMs < serialMs, `parallel ${parallelMs}ms should be faster than serial ${serialMs}ms`);

  // 入れ子 12 段の toggle を ワーカー 1 本で
  const deep = createWorld();
  const root = deep.page(uuid(1), 'P');
  let parent = root;
  for (let i = 0; i < 12; i++) {
    deep.addBlocks(parent, [{ object: 'block', id: `t${i}`, type: 'toggle', has_children: true }]);
    parent = `t${i}`;
  }
  deep.addBlocks(parent, [deep.image('bottom', deep.fileUrl('deep.png', 'D'))]);
  const r = await runExport({ api: fakeApi(deep), outDir: tmpDir(), pages: [root], dryRun: true, scanConcurrency: 1, fetchImpl: deep.fetch, sleepImpl: noSleep });
  assert.equal(r.found, 1);
  assert.equal(r.blocks, 13);
});

test('CLI 引数: --timeout は 5〜600 秒', () => {
  assert.equal(parseCliArgs([]).timeout, 30);
  assert.equal(parseCliArgs(['--timeout', '45']).timeout, 45);
  assert.throws(() => parseCliArgs(['--timeout', '1']), /整数/);
});

/* ------------------------------------------------------------------ */
/* WebP 変換の手段 (ffmpeg → cwebp → sharp) とフォールバック                  */
/* ------------------------------------------------------------------ */

const noSharp = () => Promise.reject(new Error('Cannot find package sharp'));
/** 指定したコマンドだけ「ある」ことにする execFile の差し替え */
const fakeExec = (available, { encoders = ' V..... libx264' } = {}) =>
  async (cmd, args) => {
    if (!available.includes(cmd)) throw Object.assign(new Error(`spawn ${cmd} ENOENT`), { code: 'ENOENT' });
    return { stdout: cmd === 'ffmpeg' && args.includes('-encoders') ? encoders : `${cmd} version` };
  };

test('detectWebpSupport: ffmpeg(libwebp) / cwebp / sharp を検出し、優先順 ffmpeg → cwebp → sharp で method を決める', async () => {
  const libwebp = ' V..... libwebp  WebP';
  assert.deepEqual(await detectWebpSupport(fakeExec([]), { importSharp: noSharp }), { ffmpeg: false, libwebp: false, cwebp: false, sharp: false, method: null });
  assert.equal((await detectWebpSupport(fakeExec(['ffmpeg']), { importSharp: noSharp })).method, null);
  const brew = await detectWebpSupport(fakeExec(['ffmpeg', 'cwebp']), { importSharp: noSharp });
  assert.deepEqual([brew.ffmpeg, brew.libwebp, brew.cwebp, brew.method], [true, false, true, 'cwebp']);
  assert.equal((await detectWebpSupport(fakeExec(['ffmpeg'], { encoders: libwebp }), { importSharp: noSharp })).method, 'ffmpeg');
  assert.equal((await detectWebpSupport(fakeExec(['ffmpeg', 'cwebp'], { encoders: libwebp }), { importSharp: async () => ({}) })).method, 'ffmpeg');
  assert.equal((await detectWebpSupport(fakeExec([]), { importSharp: async () => ({ default: () => {} }) })).method, 'sharp');
  assert.equal((await detectWebpSupport(fakeExec(['cwebp']), { importSharp: async () => ({}) })).method, 'cwebp');
  assert.equal(pickWebpMethod({ libwebp: false, cwebp: false, sharp: true }), 'sharp');
  assert.equal(pickWebpMethod({ ffmpeg: true }), null);
});

test('警告: 手段が無ければ導入手順 (brew install webp / sharp) を出し、cwebp 利用時は理由を案内する', () => {
  const none = webpAdvice({ ffmpeg: true, libwebp: false, cwebp: false, sharp: false });
  assert.equal(none.level, 'warn');
  assert.match(none.message, /libwebp エンコーダが無く/);
  assert.match(none.message, /brew install webp/);
  assert.match(none.message, /npm install --no-save sharp/);
  assert.match(none.message, /--webp-only/);
  assert.match(webpAdvice({ ffmpeg: false }).message, /いずれも見つかりません/);
  const mac = webpAdvice({ ffmpeg: true, libwebp: false, cwebp: true });
  assert.equal(mac.level, 'info');
  assert.match(mac.message, /cwebp コマンド.*libwebp が無いため/);
  assert.equal(webpAdvice({ libwebp: true }).level, 'info');
});

test('canConvert: 手段ごとの対応形式 (.webp の再エンコードは ffmpeg / sharp のみ)', () => {
  assert.ok(canConvert('ffmpeg', '.bmp') && !canConvert('cwebp', '.bmp') && !canConvert('sharp', '.bmp'));
  assert.ok(canConvert('cwebp', '.png') && canConvert('cwebp', '.jpeg') && !canConvert('cwebp', '.webp'));
  assert.ok(canConvert('sharp', '.webp') && canConvert('sharp', '.avif'));
  assert.ok(!canConvert(null, '.png') && !canConvert('ffmpeg', '.gif'));
});

function pngHeader(width, height) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12);
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

function jpegWith(width, height) {
  // SOI + APP0 (長さ 16) + SOF0
  const app0 = Buffer.concat([Buffer.from([0xff, 0xe0, 0x00, 0x10]), Buffer.alloc(14)]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.alloc(20)]);
}

test('cwebp: 長辺が maxDim を超えるときだけ -resize を計算して渡す (PNG / JPEG の寸法を読む)', async () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'big.png'), pngHeader(2000, 1000));
  fs.writeFileSync(path.join(dir, 'small.png'), pngHeader(300, 200));
  fs.writeFileSync(path.join(dir, 'tall.jpg'), jpegWith(900, 1800));
  fs.writeFileSync(path.join(dir, 'odd.tif'), Buffer.from('II*\0'));
  assert.deepEqual(await readImageSize(path.join(dir, 'big.png')), { width: 2000, height: 1000 });
  assert.deepEqual(await readImageSize(path.join(dir, 'tall.jpg')), { width: 900, height: 1800 });
  assert.equal(await readImageSize(path.join(dir, 'odd.tif')), null);
  assert.equal(await readImageSize(path.join(dir, 'missing.png')), null);

  const calls = [];
  const exec = async (cmd, args) => { calls.push([cmd, args]); };
  await convertWithCwebp(path.join(dir, 'big.png'), '/o/a.webp', { maxDim: 800, quality: 70 }, exec);
  await convertWithCwebp(path.join(dir, 'small.png'), '/o/b.webp', { maxDim: 800, quality: 70 }, exec);
  await convertWithCwebp(path.join(dir, 'tall.jpg'), '/o/c.webp', { maxDim: 600, quality: 70 }, exec);
  await convertWithCwebp(path.join(dir, 'odd.tif'), '/o/d.webp', { maxDim: 600, quality: 70 }, exec);
  assert.deepEqual(calls[0], ['cwebp', ['-quiet', '-mt', '-q', '70', '-resize', '800', '400', path.join(dir, 'big.png'), '-o', '/o/a.webp']]);
  assert.ok(!calls[1][1].includes('-resize'));
  assert.deepEqual(calls[2][1].slice(4, 7), ['-resize', '300', '600']);
  assert.ok(!calls[3][1].includes('-resize'));
});

test('sharp: 向き補正・長辺 maxDim に収めて webp 出力 (モジュールは差し替え)', async () => {
  const calls = [];
  const chain = { rotate: () => (calls.push('rotate'), chain), resize: (o) => (calls.push(['resize', o]), chain), webp: (o) => (calls.push(['webp', o]), chain), toFile: async (d) => calls.push(['toFile', d]) };
  const sharp = (src, opts) => (calls.push(['open', src, opts]), chain);
  await convertWithSharp('/s.png', '/d.webp', { maxDim: 900, quality: 60 }, async () => ({ default: sharp }));
  assert.deepEqual(calls, [['open', '/s.png', { failOn: 'none' }], 'rotate', ['resize', { width: 900, height: 900, fit: 'inside', withoutEnlargement: true }], ['webp', { quality: 60 }], ['toFile', '/d.webp']]);
  await assert.rejects(createWebpConverter(null)('/a', '/b', {}), /変換手段がありません/);
});

function exportWorld() {
  const world = createWorld();
  const root = world.page(uuid(1), 'P');
  world.addBlocks(root, [
    world.image('png', world.fileUrl('a.png', 'PNGDATA')),
    world.image('jpg', world.fileUrl('b.jpg', 'JPGDATA')),
    world.image('webp', world.fileUrl('c.webp', 'WEBPDATA')),
    world.image('gif', world.fileUrl('d.gif', 'GIFDATA')),
    world.image('bmp', world.fileUrl('e.bmp', 'BMPDATA')),
  ]);
  return { world, root };
}

/** cwebp コマンドの代わり: -o の出力先へファイルを書く */
const fakeCwebp = (calls) => async (cmd, args) => {
  calls.push([cmd, args]);
  fs.writeFileSync(args[args.indexOf('-o') + 1], `CWEBP:${path.basename(args[args.length - 3])}`);
};

test('ffmpeg に libwebp が無くても cwebp があれば変換する (対応外の形式は理由つきで原本のみ)', async () => {
  const { world, root } = exportWorld();
  const out = tmpDir();
  const calls = [];
  const support = { ffmpeg: true, libwebp: false, cwebp: true, sharp: false };
  const r = await run(world, out, { pages: [root], webp: { copyWebp: false, maxDim: 1600, quality: 82, support, execFileImpl: fakeCwebp(calls) } });
  assert.equal(r.stats.failed, 0);
  assert.deepEqual(calls.map((c) => c[0]), ['cwebp', 'cwebp']);
  const by = Object.fromEntries(readManifest(out).items.map((i) => [i.key, i]));
  assert.ok(fs.readFileSync(path.join(out, by['block:png'].webpPath), 'utf8').startsWith('CWEBP:'));
  assert.ok(by['block:jpg'].webpPath);
  assert.equal(fs.readFileSync(path.join(out, by['block:webp'].webpPath), 'utf8'), 'WEBPDATA'); // webp は cwebp では再エンコードしない
  assert.match(by['block:bmp'].webpNote, /cwebp コマンド では変換できない形式 \(\.bmp\)/);
  assert.match(by['block:gif'].webpNote, /変換対象外/);
});

test('sharp だけある場合は sharp で変換 (webp も再エンコード可)', async () => {
  const { world, root } = exportWorld();
  const out = tmpDir();
  const opened = [];
  const sharp = (src) => {
    opened.push(path.extname(src));
    const chain = { rotate: () => chain, resize: () => chain, webp: () => chain, toFile: async (d) => fs.writeFileSync(d, 'SHARP') };
    return chain;
  };
  const support = { ffmpeg: false, libwebp: false, cwebp: false, sharp: true };
  await run(world, out, { pages: [root], webp: { copyWebp: false, maxDim: 1600, quality: 82, support, importSharp: async () => ({ default: sharp }) } });
  assert.deepEqual(opened.sort(), ['.jpg', '.png', '.webp']);
  const by = Object.fromEntries(readManifest(out).items.map((i) => [i.key, i]));
  assert.equal(fs.readFileSync(path.join(out, by['block:png'].webpPath), 'utf8'), 'SHARP');
  assert.match(by['block:bmp'].webpNote, /sharp では変換できない/);
});

test('どの手段も無ければ、これまでどおり原本のみ保存 (webp はコピー) して理由を残す', async () => {
  const { world, root } = exportWorld();
  const out = tmpDir();
  const r = await run(world, out, { pages: [root], webp: { copyWebp: false, maxDim: 1600, quality: 82, support: { ffmpeg: false, libwebp: false, cwebp: false, sharp: false } } });
  assert.equal(r.stats.failed, 0);
  const by = Object.fromEntries(readManifest(out).items.map((i) => [i.key, i]));
  assert.equal(by['block:png'].webpPath, undefined);
  assert.match(by['block:png'].webpNote, /変換手段が無い/);
  assert.ok(fs.existsSync(path.join(out, by['block:png'].path)));
  assert.ok(by['block:webp'].webpPath);
});

test('--webp の再実行: 保存済みで未変換のエントリだけ、再ダウンロードせずに変換する', async () => {
  const { world, root } = exportWorld();
  const out = tmpDir();
  const none = { ffmpeg: false, libwebp: false, cwebp: false, sharp: false };
  await run(world, out, { pages: [root], webp: { copyWebp: false, maxDim: 1600, quality: 82, support: none } });
  const downloads = world.fileCalls.length;
  assert.equal(downloads, 5);

  const calls = [];
  const support = { ffmpeg: true, libwebp: false, cwebp: true, sharp: false };
  const r = await run(world, out, { pages: [root], webp: { copyWebp: false, maxDim: 1600, quality: 82, support, execFileImpl: fakeCwebp(calls) } });
  assert.equal(world.fileCalls.length, downloads);
  assert.equal(r.stats.downloaded, 0);
  assert.deepEqual(calls.map((c) => path.basename(c[1][c[1].length - 3])).length, 2);
  const by = Object.fromEntries(readManifest(out).items.map((i) => [i.key, i]));
  assert.ok(by['block:png'].webpPath && by['block:jpg'].webpPath);
  assert.equal(by['block:png'].webpNote, undefined);

  // 3 回目: 変換済みは触らない
  const calls3 = [];
  await run(world, out, { pages: [root], webp: { copyWebp: false, maxDim: 1600, quality: 82, support, execFileImpl: fakeCwebp(calls3) } });
  assert.equal(calls3.length, 0);
});

test('--webp-only: manifest だけで未変換分を変換する (API・ダウンロード不要)。dry-run は数えるだけ', async () => {
  const { world, root } = exportWorld();
  const out = tmpDir();
  const none = { ffmpeg: false, libwebp: false, cwebp: false, sharp: false };
  await run(world, out, { pages: [root], webp: { copyWebp: false, maxDim: 1600, quality: 82, support: none } });
  const before = fs.readFileSync(path.join(out, 'manifest.json'), 'utf8');
  const sources = JSON.parse(before).sources;

  const calls = [];
  const support = { ffmpeg: true, libwebp: false, cwebp: true, sharp: false };
  const webp = { copyWebp: false, maxDim: 1600, quality: 82, support, execFileImpl: fakeCwebp(calls) };
  const dry = await convertManifestWebp({ outDir: out, webp, dryRun: true });
  assert.equal(dry.targets, 3); // png, jpg, bmp (gif は永続的に対象外)
  assert.equal(calls.length, 0);
  assert.equal(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'), before);

  const apiBefore = world.apiCalls.length;
  const r = await convertManifestWebp({ outDir: out, webp });
  assert.equal(world.apiCalls.length, apiBefore);
  assert.equal(world.fileCalls.length, 5);
  assert.equal(r.converted, 2);
  assert.equal(r.skipped, 1);
  assert.match(r.notes[0], /cwebp コマンド では変換できない/);
  const after = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
  assert.deepEqual(after.sources, sources);
  assert.equal(after.items.filter((i) => i.webpPath).length, 3); // png, jpg, webp(コピー済み)
  await assert.rejects(convertManifestWebp({ outDir: tmpDir(), webp }), /manifest\.json が見つかりません/);
});

test('CLI: --webp-only はトークンも --page も不要で、手段が無ければ導入手順を警告して終了コード 0', () => {
  const out = tmpDir();
  fs.mkdirSync(path.join(out, 'files'), { recursive: true });
  fs.writeFileSync(path.join(out, 'files', 'x.gif'), 'GIF');
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ version: 1, items: [{ key: 'block:g', status: 'ok', sha256: 'a'.repeat(64), path: 'files/x.gif', bytes: 3 }] }));
  const env = { ...process.env, PATH: '/nonexistent' };
  delete env.NOTION_TOKEN;
  const r = spawnSync(process.execPath, [script, '--webp-only', '--out', out], { encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /WebP 未作成の画像: 1 件 \(manifest 全体 1 件\)/);
  assert.match(r.stdout, /変換できず未作成 1 件/);
  // sharp は Astro 経由で入っている環境もあるため、無い環境では警告、ある環境では sharp が選ばれる
  assert.match(r.stderr, /WARN: WebP 変換に使える手段がありません[\s\S]*brew install webp|WebP 変換: sharp を使います/);
  const r2 = spawnSync(process.execPath, [script, '--webp-only', '--out', path.join(out, 'nope')], { encoding: 'utf8', env });
  assert.equal(r2.status, 1);
  assert.match(r2.stderr, /manifest\.json が見つかりません/);
});
