import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createLimiter, createNotionApi, retryAfterMs, scrub } from '../scripts/lib/notion-api.mjs';
import { assetsOutDirProblem, detectWebpSupport, runExport } from '../scripts/lib/notion-assets.mjs';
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
      const u = new URL(url);
      const p = u.pathname.replace('/v1', '');
      let m;
      if ((m = p.match(/^\/pages\/(.+)$/))) return w.pages.has(m[1]) ? json(w.pages.get(m[1])) : json({ code: 'object_not_found', message: 'no page' }, { status: 404 });
      if ((m = p.match(/^\/databases\/(.+)\/query$/))) return json({ results: w.dbRows.get(m[1]) || [], has_more: false });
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
    if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-length': String(body.length), 'content-type': 'image/png' } });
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
  const api = createNotionApi({ token: TOKEN, fetchImpl, now: () => t, sleepImpl: async (ms) => { sleeps.push(ms); t += ms; } });
  assert.deepEqual(await api.retrievePage('x'), { id: 'x' });
  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [2000, 2000]);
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
  assert.equal(r.stats.estimatedBytes, 4 + 6 + 3 + 4 + 5 + 3 + 4); // COVER AAAA NESTED EXT AAAA ICON ROW... を HEAD の長さで合計
  assert.equal(r.stats.downloaded, 0);
  assert.ok(!fs.existsSync(out));
  assert.ok(world.fileCalls.every((c) => c.method === 'HEAD'));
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
  assert.match(png.webpNote, /変換に失敗: ffmpeg exploded$/);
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

test('detectWebpSupport: ffmpeg 無し / libwebp 無し / 有り', async () => {
  assert.deepEqual(await detectWebpSupport(async () => { throw new Error('ENOENT'); }), { ffmpeg: false, libwebp: false });
  assert.deepEqual(await detectWebpSupport(async (_c, args) => ({ stdout: args[0] === '-version' ? 'ffmpeg' : ' V..... libx264' })), { ffmpeg: true, libwebp: false });
  assert.deepEqual(await detectWebpSupport(async (_c, args) => ({ stdout: args[0] === '-version' ? 'ffmpeg' : ' V..... libwebp  WebP' })), { ffmpeg: true, libwebp: true });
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
