#!/usr/bin/env node
/**
 * 公開 Notion データベース「語録まとめ」を取得し、静的データとして書き出すスクリプト。
 * トークン不要・公開ページ専用 (notion.site が内部で使う loadCachedPageChunk / queryCollection を利用)。
 *
 * 出力:
 *   src/data/quotes.json             一覧用データ (配列。GAS API のレスポンスと同じ形)
 *   src/data/quotes.meta.json        データベース名・説明・列定義・ビュー設定・取得日時
 *   src/data/quotes-body/<id>.html   各語録ページ本文 (HTML 断片)
 *   public/images/quotes/*.webp      本文画像 (圧縮してリポジトリ内に保存。期限付き署名URLは使わない)
 *   public/images/quotes/characters/ キャラクターアイコン
 *
 * カバー画像フィールド (quotes.json):
 *   cover   … 一覧サムネ・リンクカード (16:9 object-cover)。記事詳細上部には出さない。Notion 列「カバー」、無ければ本文の最初の静止画。
 *   ogImage … SNS 共有専用 (推奨 1200×630)。Notion 列「OGP画像」。未設定時は cover を流用。
 *   パスは /images/quotes/... または絶対 URL。プレビュー: /quotes/cover-preview/
 *
 * 使い方:
 *   node scripts/import-notion-quotes.mjs                     既定のURLから取得
 *   node scripts/import-notion-quotes.mjs <公開URL>           別のDB/ビューを指定
 *   オプション: --no-images (画像を取得しない) / --force-images (保存済み画像も再取得)
 *               --include-drafts (「編集中」にチェックのある行も含める)
 *
 * 画像の圧縮には ffmpeg (libwebp) を使います。無い場合は元形式のまま保存します。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DATA_DIR = path.join(REPO_ROOT, 'src/data');
const BODY_DIR = path.join(DATA_DIR, 'quotes-body');
const IMAGE_DIR = path.join(REPO_ROOT, 'public/images/quotes');
const CHAR_ICON_DIR = path.join(IMAGE_DIR, 'characters');
const IMAGE_WEB_BASE = '/images/quotes';

const DEFAULT_URL =
  'https://okoge-p.notion.site/181b0b837a5b80cf8226d12b8755bec2?v=339b0b837a5b80e09ab3000c03e94f41';

const MAX_IMAGE_DIM = 1280;
const WEBP_QUALITY = 76;
const MAX_VIDEO_DIM = 720;
const ICON_DIM = 128;
const IMAGE_CONCURRENCY = 4;

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const sourceUrl = args.find((a) => a.startsWith('http')) || DEFAULT_URL;
const OPT = {
  images: !flag('--no-images'),
  forceImages: flag('--force-images'),
  includeDrafts: flag('--include-drafts'),
};

/* ------------------------------------------------------------------ */
/* 汎用ヘルパー                                                         */
/* ------------------------------------------------------------------ */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function normUuid(input) {
  const raw = String(input || '').trim();
  const hyphenated = raw.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi);
  if (hyphenated?.length) return hyphenated[hyphenated.length - 1].toLowerCase();
  const clean = raw.split(/[?#]/)[0];
  const m = clean.match(/([0-9a-f]{32})(?:[^0-9a-f]*)$/i);
  if (!m) return null;
  const h = m[1].toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const getVal = (entry) => entry?.value?.value || entry?.value || null;

const plainText = (prop) => (Array.isArray(prop) ? prop.map((seg) => seg?.[0] || '').join('') : '');

const escapeHtml = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const decodeEntities = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

const htmlToText = (html) =>
  decodeEntities(
    html
      .replace(/<(br|\/p|\/li|\/div|\/h[2-6]|\/tr|\/blockquote|\/figcaption|\/summary)\b[^>]*>/gi, ' ')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\s+/g, ' ')
    .trim();

async function post(origin, endpoint, body) {
  let lastErr;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(`${origin}/api/v3/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) return await res.json();
      lastErr = new Error(`${endpoint} failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
      if (res.status < 500 && res.status !== 429) break;
    } catch (e) {
      lastErr = e;
    }
    await sleep(800 * (attempt + 1));
  }
  throw lastErr;
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

/* ------------------------------------------------------------------ */
/* Notion レコード取得                                                   */
/* ------------------------------------------------------------------ */

async function fetchBlockTree(origin, blockId, blocks, extra = {}) {
  let cursor = { stack: [] };
  let chunkNumber = 0;
  const seen = new Set();
  while (chunkNumber < 40) {
    const key = JSON.stringify(cursor);
    if (seen.has(key)) break;
    seen.add(key);
    const chunk = await post(origin, 'loadCachedPageChunk', {
      page: { id: blockId },
      limit: 100,
      cursor,
      chunkNumber,
      verticalColumns: false,
    });
    const rm = chunk.recordMap || {};
    Object.assign(blocks, rm.block || {});
    for (const [k, v] of Object.entries(extra)) Object.assign(v, rm[k] || {});
    if (!chunk.cursor?.stack?.length) break;
    cursor = chunk.cursor;
    chunkNumber++;
  }
}

/** 取得済みツリーで子ブロックが欠けている (トグル内など) 場合に追加取得する */
async function fillMissingChildren(origin, rootId, blocks) {
  const fetched = new Set([rootId]);
  const visited = new Set();
  async function walk(bid) {
    if (visited.has(bid)) return;
    visited.add(bid);
    let b = getVal(blocks[bid]);
    if (!b && !fetched.has(bid)) {
      fetched.add(bid);
      await fetchBlockTree(origin, bid, blocks).catch(() => {});
      b = getVal(blocks[bid]);
    }
    if (!b) return;
    if (b.type === 'page' && bid !== rootId) return;
    if (b.type === 'collection_view_page' || b.type === 'collection_view') return;
    const children = Array.isArray(b.content) ? b.content : [];
    if (children.some((cid) => !getVal(blocks[cid])) && !fetched.has(bid)) {
      fetched.add(bid);
      await fetchBlockTree(origin, bid, blocks).catch(() => {});
      b = getVal(blocks[bid]);
    }
    for (const cid of b?.content || []) await walk(cid);
  }
  await walk(rootId);
}

let SPACE_ID = '';
async function fetchRecords(origin, table, ids) {
  const out = {};
  const list = [...new Set(ids)];
  for (let i = 0; i < list.length; i += 40) {
    const slice = list.slice(i, i + 40);
    const res = await post(origin, 'syncRecordValuesMain', {
      requests: slice.map((id) => ({ pointer: { table, id, spaceId: SPACE_ID }, version: -1 })),
    });
    Object.assign(out, res.recordMap?.[table] || {});
  }
  return out;
}

async function queryAllRows(origin, collectionId, viewId, spaceId) {
  const res = await post(origin, 'queryCollection', {
    source: { type: 'collection', id: collectionId, spaceId },
    collectionView: { id: viewId, spaceId },
    loader: {
      reducers: { results: { type: 'results', limit: 2000 } },
      sort: [],
      searchQuery: '',
      userTimeZone: 'Asia/Tokyo',
      type: 'reducer',
    },
  });
  const group = res.result?.reducerResults?.results;
  if (group?.hasMore) console.warn('警告: 取得件数が上限を超えています (hasMore=true)');
  return { ids: [...new Set(group?.blockIds || [])], recordMap: res.recordMap || {}, sizeHint: res.result?.sizeHint };
}

/* ------------------------------------------------------------------ */
/* プロパティ読み取り                                                    */
/* ------------------------------------------------------------------ */

const propText = (props, key) => plainText(props?.[key]).trim();

function propDate(props, key) {
  const seg = props?.[key];
  if (!Array.isArray(seg)) return null;
  for (const s of seg) {
    for (const d of s?.[1] || []) {
      if (d[0] === 'd' && d[1]?.start_date) {
        return { start: d[1].start_date, end: d[1].end_date || '' };
      }
    }
  }
  return null;
}

function propRelationIds(props, key) {
  const ids = [];
  for (const seg of props?.[key] || []) {
    for (const d of seg?.[1] || []) if (d[0] === 'p' && d[1]) ids.push(d[1]);
  }
  return ids;
}

const propMulti = (props, key) =>
  propText(props, key)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const propChecked = (props, key) => props?.[key]?.[0]?.[0] === 'Yes';

/** ファイル列または URL/テキスト列から画像ソースを取る */
function propImageRaw(props, key) {
  if (!key || !props?.[key]) return null;
  const segs = props[key];
  if (!Array.isArray(segs)) return null;
  for (const s of segs) {
    const text = typeof s?.[0] === 'string' ? s[0].trim() : '';
    if (text && (/^https?:\/\//i.test(text) || text.startsWith('/') || text.startsWith('attachment:'))) {
      return { raw: text, stem: text.replace(/^.*\//, '').replace(/\.[^.]+$/, '') || undefined };
    }
    for (const d of s?.[1] || []) {
      if (d[0] === 'a' && d[1]) {
        const name = typeof s[0] === 'string' ? s[0] : '';
        return {
          raw: d[1],
          stem: (name || '').replace(/\.[^.]+$/, '') || undefined,
        };
      }
    }
  }
  return null;
}

/** 本文 HTML から最初の静止画をカバーに使う (src/lib/quote-cover.ts と同ロジック) */
function extractCoverFromBodyHtml(html) {
  if (!html) return null;
  const re = /<img\b[^>]*\bsrc="([^"]+)"[^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const src = m[1]?.trim();
    if (!src || /\.mp4(\?|$)/i.test(src)) continue;
    return src;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* 画像                                                               */
/* ------------------------------------------------------------------ */

let ffmpegOk = null;
async function hasFfmpeg() {
  if (ffmpegOk !== null) return ffmpegOk;
  try {
    await execFileAsync('ffmpeg', ['-version']);
    ffmpegOk = true;
  } catch {
    ffmpegOk = false;
    console.warn('警告: ffmpeg が見つからないため、画像は圧縮せず元形式で保存します');
  }
  return ffmpegOk;
}

async function frameCount(file) {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-count_frames',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=nb_read_frames',
      '-of',
      'csv=p=0',
      file,
    ]);
    return Number(stdout.trim()) || 1;
  } catch {
    return 1;
  }
}

async function probeSize(file) {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height',
      '-of',
      'csv=p=0',
      file,
    ]);
    const [w, h] = stdout.trim().split(',').map(Number);
    return w && h ? { width: w, height: h } : null;
  } catch {
    return null;
  }
}

const imageStats = { count: 0, reused: 0, origBytes: 0, savedBytes: 0, failed: [] };
const imageCache = new Map();

function imageKey(rawSrc) {
  const m = String(rawSrc).match(/^attachment:([0-9a-f-]{36})/i);
  if (m) return m[1].replace(/-/g, '').slice(0, 20);
  return crypto.createHash('sha1').update(String(rawSrc)).digest('hex').slice(0, 20);
}

async function existingFile(dir, stem) {
  for (const ext of ['webp', 'mp4', 'gif', 'png', 'jpg']) {
    const file = path.join(dir, `${stem}.${ext}`);
    try {
      await fs.access(file);
      return { file, ext };
    } catch {
      // next
    }
  }
  return null;
}

/**
 * Notion の画像 (attachment: / 署名付きURL) を、notion.site の /image プロキシ経由で取得し、
 * 圧縮して保存する。戻り値は { src, width, height } (src は base なしのサイト内パス)。
 */
async function saveImage(origin, rawSrc, blockId, { dir = IMAGE_DIR, webDir = IMAGE_WEB_BASE, stem, maxDim = MAX_IMAGE_DIM, table = 'block' } = {}) {
  if (!OPT.images || !rawSrc) return null;
  const name = stem || imageKey(rawSrc);
  const cacheKey = `${webDir}/${name}`;
  if (imageCache.has(cacheKey)) return imageCache.get(cacheKey);

  const task = (async () => {
    await fs.mkdir(dir, { recursive: true });
    if (!OPT.forceImages) {
      const hit = await existingFile(dir, name);
      if (hit) {
        imageStats.reused++;
        const size = await probeSize(hit.file);
        return { src: `${webDir}/${name}.${hit.ext}`, video: hit.ext === 'mp4', ...(size || {}) };
      }
    }

    const url = rawSrc.startsWith('https://images.unsplash.com/')
      ? rawSrc
      : `${origin}/image/${encodeURIComponent(rawSrc)}?table=${table}&id=${blockId}&cache=v2`;
    let buf;
    let contentType = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(url).catch(() => null);
      if (res?.ok) {
        buf = Buffer.from(await res.arrayBuffer());
        contentType = res.headers.get('content-type') || '';
        break;
      }
      await sleep(700 * (attempt + 1));
    }
    if (!buf) {
      imageStats.failed.push(rawSrc);
      return null;
    }
    const origBytes = buf.byteLength;
    imageStats.count++;
    imageStats.origBytes += origBytes;

    const finish = async (file, ext) => {
      const stat = await fs.stat(file);
      imageStats.savedBytes += stat.size;
      const size = await probeSize(file);
      return { src: `${webDir}/${name}.${ext}`, video: ext === 'mp4', ...(size || {}) };
    };

    if (await hasFfmpeg()) {
      const tmpIn = path.join('/tmp', `quotes-img-${name}`);
      const outFile = path.join(dir, `${name}.webp`);
      await fs.writeFile(tmpIn, buf);
      try {
        const isGif = contentType.includes('gif') || buf.subarray(0, 3).toString('latin1') === 'GIF';
        if (isGif && (await frameCount(tmpIn)) > 1) {
          // アニメーション GIF は巨大になりがちなので、ループ再生する無音 MP4 に変換する
          const mp4 = path.join(dir, `${name}.mp4`);
          await execFileAsync('ffmpeg', [
            '-y',
            '-i',
            tmpIn,
            '-vf',
            `scale='min(${MAX_VIDEO_DIM},iw)':-2:flags=lanczos,format=yuv420p`,
            '-c:v',
            'libx264',
            '-crf',
            '27',
            '-preset',
            'slow',
            '-movflags',
            '+faststart',
            '-an',
            mp4,
          ]);
          await fs.unlink(tmpIn).catch(() => {});
          return await finish(mp4, 'mp4');
        }
        await execFileAsync('ffmpeg', [
          '-y',
          '-i',
          tmpIn,
          '-vf',
          `scale='min(${maxDim},iw)':'min(${maxDim},ih)':force_original_aspect_ratio=decrease`,
          '-c:v',
          'libwebp',
          '-quality',
          String(WEBP_QUALITY),
          '-compression_level',
          '6',
          outFile,
        ]);
        await fs.unlink(tmpIn).catch(() => {});
        return await finish(outFile, 'webp');
      } catch {
        await fs.unlink(tmpIn).catch(() => {});
      }
    }

    let ext = 'png';
    if (/jpe?g/.test(contentType)) ext = 'jpg';
    else if (contentType.includes('webp')) ext = 'webp';
    else if (contentType.includes('gif')) ext = 'gif';
    const outFile = path.join(dir, `${name}.${ext}`);
    await fs.writeFile(outFile, buf);
    return await finish(outFile, ext);
  })();

  imageCache.set(cacheKey, task);
  return task;
}

/* ------------------------------------------------------------------ */
/* リッチテキスト / ブロック → HTML                                       */
/* ------------------------------------------------------------------ */

function safeHref(href) {
  const h = String(href || '').trim();
  if (/^(https?:\/\/|mailto:|\/|#)/i.test(h)) return h;
  return '';
}

function youtubeEmbed(rawUrl) {
  try {
    const u = new URL(rawUrl);
    let vid = '';
    if (u.hostname.includes('youtu.be')) vid = u.pathname.replace(/^\//, '').split('/')[0];
    else if (u.hostname.includes('youtube.com')) {
      vid = u.pathname.startsWith('/embed/') ? u.pathname.split('/')[2] : u.searchParams.get('v') || '';
    }
    if (!vid) return null;
    const t = u.searchParams.get('t') || u.searchParams.get('start') || '';
    const sec = t ? parseInt(t, 10) : 0;
    return `https://www.youtube-nocookie.com/embed/${vid}?rel=0${sec > 0 ? `&start=${sec}` : ''}`;
  } catch {
    return null;
  }
}

function stripTex(tex) {
  return String(tex || '')
    .replace(/\\color\{[^}]*\}/g, '')
    .replace(/\\(Large|large|small|normalsize|huge|Huge)\b/g, '')
    .replace(/\\(textsf|textbf|textit|textrm|texttt|text)\{([^{}]*)\}/g, '$2')
    .replace(/^\s*\{([\s\S]*)\}\s*$/, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function colorClass(value) {
  if (!value || value === 'default') return '';
  return value.endsWith('_background') ? `nb-bg-${value.replace('_background', '')}` : `nb-${value}`;
}

class Converter {
  constructor({ origin, blocks, rowRoutes, titleOf, pageId, pageSlug, collections }) {
    this.origin = origin;
    this.blocks = blocks;
    this.rowRoutes = rowRoutes; // notion page id -> /quotes/<id>/
    this.titleOf = titleOf;
    this.pageId = pageId;
    this.pageSlug = pageSlug;
    this.collections = collections;
    this.imageJobs = [];
    this.notes = [];
    this.types = {};
  }

  resolveHref(raw, imagePath = null) {
    const url = String(raw || '').trim();
    if (!url) return '';
    if (url.startsWith('attachment:') || url.includes('file.notion.so/') || url.includes('prod-files-secure.s3.')) {
      return imagePath || '';
    }
    const isInternal = url.startsWith('/') && !url.startsWith('//');
    const isNotion = /^https?:\/\/([^/]+\.)?notion\.(so|site)\//i.test(url);
    if (isInternal || isNotion) {
      const id = normUuid(url.split('#')[0]);
      if (id && this.rowRoutes.has(id)) return this.rowRoutes.get(id);
      if (isInternal) return `${this.origin}${url}`;
    }
    return safeHref(url);
  }

  /**
   * サイト内の語録 / ストーリー / シリーズへのリンクを統一カードにする。
   * 外部 URL や解釈できないパスなら null。
   */
  archiveCard(href, title, meta = '') {
    const path = String(href || '')
      .replace(/^[a-z]+:\/\/[^/]+/i, '')
      .split(/[?#]/)[0];
    const m = path.match(/(?:^|\/)(quotes|stories|series)\/([^/]+)\/?$/);
    if (!m) return null;
    const kind = m[1] === 'quotes' ? 'quote' : m[1] === 'stories' ? 'story' : 'series';
    const label = kind === 'quote' ? 'パッション語録' : kind === 'story' ? 'ストーリー' : 'シリーズ';
    const local = `/${m[1]}/${m[2]}/`;
    const metaHtml = meta
      ? `<span class="nb-archive-card-meta">${escapeHtml(String(meta).trim())}</span>`
      : '';
    return `<a class="nb-archive-card" href="${escapeHtml(local)}" data-kind="${kind}"><span class="nb-archive-card-kind">${label}</span><span class="nb-archive-card-title">${escapeHtml(title || m[2])}</span>${metaHtml}</a>`;
  }

  rich(prop, { imagePath = null } = {}) {
    if (!Array.isArray(prop)) return '';
    let out = '';
    for (const seg of prop) {
      const text = seg?.[0] ?? '';
      const decs = seg?.[1] || [];
      const dec = (k) => decs.find((d) => d[0] === k);

      const eq = dec('e');
      if (eq) {
        const t = stripTex(eq[1]);
        if (t) out += `<span class="nb-eq">${escapeHtml(t)}</span>`;
        continue;
      }
      const lm = dec('lm');
      if (lm?.[1]?.href) {
        const href = this.resolveHref(lm[1].href, imagePath);
        const label = escapeHtml(lm[1].title || lm[1].href);
        out += href ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${label}</a>` : label;
        continue;
      }
      const pm = dec('p');
      if (pm?.[1]) {
        const id = normUuid(pm[1]);
        const label = escapeHtml(this.titleOf(id) || '関連ページ');
        const href = this.rowRoutes.get(id) || `${this.origin}/${id.replace(/-/g, '')}`;
        out += `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${label}</a>`;
        continue;
      }
      const dm = dec('d');
      if (dm?.[1]?.start_date) {
        out += escapeHtml(dm[1].start_date + (dm[1].end_date ? ` 〜 ${dm[1].end_date}` : ''));
        continue;
      }
      if (dec('u') || dec('eoi')) {
        continue;
      }
      if (!text) continue;

      let html = escapeHtml(text).replace(/\n/g, '<br />');
      if (dec('c')) html = `<code>${html}</code>`;
      if (dec('b')) html = `<strong>${html}</strong>`;
      if (dec('i')) html = `<em>${html}</em>`;
      if (dec('s')) html = `<s>${html}</s>`;
      if (dec('_')) html = `<u>${html}</u>`;
      const h = dec('h')?.[1];
      const cls = colorClass(h);
      if (cls) html = `<span class="${cls}">${html}</span>`;
      const a = dec('a');
      if (a?.[1]) {
        const href = this.resolveHref(a[1], imagePath);
        if (href) {
          const external = /^https?:/i.test(href);
          html = `<a href="${escapeHtml(href)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${html}</a>`;
        }
      }
      out += html;
    }
    return out;
  }

  async children(ids) {
    return this.render(Array.isArray(ids) ? ids : []);
  }

  async render(blockIds) {
    const parts = [];
    let i = 0;
    while (i < blockIds.length) {
      const bid = blockIds[i];
      const b = getVal(this.blocks[bid]);
      if (!b) {
        i++;
        continue;
      }
      this.types[b.type] = (this.types[b.type] || 0) + 1;

      if (b.type === 'bulleted_list' || b.type === 'numbered_list' || b.type === 'to_do') {
        const tag = b.type === 'numbered_list' ? 'ol' : 'ul';
        const items = [];
        while (i < blockIds.length) {
          const lb = getVal(this.blocks[blockIds[i]]);
          if (!lb || lb.type !== b.type) break;
          const check =
            lb.type === 'to_do' ? `${lb.properties?.checked?.[0]?.[0] === 'Yes' ? '☑' : '☐'} ` : '';
          const sub = Array.isArray(lb.content) && lb.content.length ? await this.children(lb.content) : '';
          items.push(`<li>${check}${this.rich(lb.properties?.title)}${sub}</li>`);
          i++;
        }
        parts.push(`<${tag}>${items.join('')}</${tag}>`);
        continue;
      }

      parts.push(await this.block(b, bid));
      i++;
    }
    return parts.join('\n');
  }

  async block(b, bid) {
    const sub = async () => (Array.isArray(b.content) && b.content.length ? this.children(b.content) : '');
    switch (b.type) {
      case 'header':
      case 'sub_header':
      case 'sub_sub_header':
      case 'header_4': {
        const tag = { header: 'h2', sub_header: 'h3', sub_sub_header: 'h4', header_4: 'h5' }[b.type];
        const title = this.rich(b.properties?.title);
        if (b.format?.toggleable) {
          return `<details class="nb-toggle"><summary><${tag}>${title}</${tag}></summary>${await sub()}</details>`;
        }
        return `<${tag}>${title}</${tag}>`;
      }
      case 'text': {
        const t = this.rich(b.properties?.title);
        const inner = await sub();
        return `${t.trim() ? `<p>${t}</p>` : ''}${inner ? `<div class="nb-indent">${inner}</div>` : ''}`;
      }
      case 'divider':
        return '<hr />';
      case 'quote':
        return `<blockquote><p>${this.rich(b.properties?.title)}</p>${await sub()}</blockquote>`;
      case 'toggle':
        return `<details class="nb-toggle"><summary>${this.rich(b.properties?.title)}</summary>${await sub()}</details>`;
      case 'callout': {
        const icon = b.format?.page_icon && !b.format.page_icon.startsWith('/') && !/^https?:|^attachment:/.test(b.format.page_icon) ? b.format.page_icon : '';
        const color = colorClass(b.format?.block_color);
        const title = this.rich(b.properties?.title);
        const inner = await sub();
        if (!title.trim() && !inner.trim()) return '';
        return `<div class="nb-callout ${color}">${icon ? `<span class="nb-callout-icon" aria-hidden="true">${escapeHtml(icon)}</span>` : ''}<div class="nb-callout-body">${title.trim() ? `<p>${title}</p>` : ''}${inner}</div></div>`;
      }
      case 'code': {
        const lang = plainText(b.properties?.language).toLowerCase();
        return `<pre class="nb-code"${lang ? ` data-lang="${escapeHtml(lang)}"` : ''}><code>${escapeHtml(plainText(b.properties?.title))}</code></pre>`;
      }
      case 'image': {
        const raw = b.properties?.source?.[0]?.[0] || b.format?.display_source;
        if (!raw) return '';
        const info = await saveImage(this.origin, raw, bid);
        const capProp = b.properties?.caption;
        if (!info) {
          this.notes.push(`画像を取得できませんでした: ${this.pageSlug} / ${bid}`);
          return capProp ? `<p class="nb-caption">${this.rich(capProp)}</p>` : '';
        }
        const capText = plainText(capProp).replace(/\s+/g, ' ').trim();
        const alt = capText.slice(0, 100);
        const style = b.format?.block_width ? ` style="max-width:min(100%,${Math.round(b.format.block_width)}px)"` : '';
        const dims = info.width && info.height ? ` width="${info.width}" height="${info.height}"` : '';
        const img = info.video
          ? `<video src="${info.src}"${dims}${style} autoplay loop muted playsinline preload="metadata" aria-label="${escapeHtml(alt || 'アニメーション画像')}"></video>`
          : `<img src="${info.src}" alt="${escapeHtml(alt)}"${dims}${style} loading="lazy" decoding="async" />`;
        const cap = capProp ? `<figcaption>${this.rich(capProp, { imagePath: info.src })}</figcaption>` : '';
        return `<figure class="nb-figure">${img}${cap}</figure>`;
      }
      case 'video': {
        const raw = b.properties?.source?.[0]?.[0] || b.format?.display_source || '';
        const cap = b.properties?.caption ? `<figcaption>${this.rich(b.properties.caption)}</figcaption>` : '';
        const embed = youtubeEmbed(raw);
        const title = b.format?.link_title ? escapeHtml(b.format.link_title) : 'YouTube 動画';
        if (embed) {
          return `<figure class="nb-video"><div class="nb-video-frame"><iframe src="${escapeHtml(embed)}" title="${title}" loading="lazy" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>${cap}<p class="nb-video-link"><a href="${escapeHtml(raw)}" target="_blank" rel="noopener noreferrer">YouTube で見る: ${title}</a></p></figure>`;
        }
        return raw
          ? `<p><a href="${escapeHtml(raw)}" target="_blank" rel="noopener noreferrer">動画を見る</a></p>${cap}`
          : '';
      }
      case 'tweet': {
        const url = plainText(b.properties?.source).trim();
        if (!url) return '';
        const m = url.match(/(?:x|twitter)\.com\/([^/]+)\/status\/(\d+)/i);
        const label = m ? `X(旧Twitter)の投稿 @${escapeHtml(m[1])}` : 'X(旧Twitter)の投稿';
        // ビルド時 enhanceQuoteBody が .nb-ext-card に変換。再取り込み後も同等の nb-card-x を出力可。
        return `<a class="nb-card nb-card-x" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"><span class="nb-card-title">${label}</span><span class="nb-card-url">${escapeHtml(url)}</span></a>`;
      }
      case 'bookmark': {
        const url = plainText(b.properties?.link).trim();
        if (!url) return '';
        const title = plainText(b.properties?.title).trim() || url;
        const caption = plainText(b.properties?.caption).trim();
        const desc = plainText(b.properties?.description).trim();
        const href = this.resolveHref(url);
        if (!href) return '';
        const archive = this.archiveCard(href, title, desc || caption);
        if (archive) return archive;
        // 外部: プレビュー画像があればサムネ用に保存。enhance で .nb-ext-card 化。
        const coverRaw = b.format?.bookmark_cover || b.format?.bookmark_cover_url || '';
        let coverHtml = '';
        if (coverRaw) {
          const info = await saveImage(this.origin, coverRaw, `${bid}-bookmark`);
          if (info?.src && !info.video) {
            coverHtml = `<span class="nb-card-media"><img src="${escapeHtml(info.src)}" alt="" width="1200" height="800" loading="lazy" decoding="async" /></span>`;
          }
        }
        const host = (() => {
          try {
            return new URL(href).hostname.replace(/^www\./i, '');
          } catch {
            return '';
          }
        })();
        // キャプションは URL 行に混ぜず分離。enhanceQuoteBody が data-caption / .nb-card-caption を .nb-ext-card 下へ出す。
        const urlLine = host || url;
        const dataCap = caption ? ` data-caption="${escapeHtml(caption)}"` : '';
        const capHtml = caption ? `<span class="nb-card-caption">${escapeHtml(caption)}</span>` : '';
        return `<a class="nb-card" href="${escapeHtml(href)}"${dataCap} target="_blank" rel="noopener noreferrer">${coverHtml}<span class="nb-card-title">${escapeHtml(title)}</span>${desc ? `<span class="nb-card-desc">${escapeHtml(desc)}</span>` : ''}<span class="nb-card-url">${escapeHtml(urlLine)}</span>${capHtml}</a>`;
      }
      case 'embed': {
        const url = plainText(b.properties?.source) || b.format?.display_source || '';
        return url
          ? `<p><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">外部コンテンツを開く</a></p>`
          : '';
      }
      case 'column_list': {
        const cols = [];
        for (const cid of b.content || []) {
          const col = getVal(this.blocks[cid]);
          if (!col) continue;
          const inner = await this.children(col.content);
          if (inner.trim()) cols.push(`<div class="nb-col">${inner}</div>`);
        }
        return cols.length ? `<div class="nb-cols nb-cols-${Math.min(cols.length, 4)}">${cols.join('')}</div>` : '';
      }
      case 'column':
        return this.children(b.content);
      case 'table': {
        const order = b.format?.table_block_column_order || [];
        const headerRow = b.format?.table_block_row_header;
        const headerCol = b.format?.table_block_column_header;
        const rows = [];
        let first = true;
        for (const rid of b.content || []) {
          const row = getVal(this.blocks[rid]);
          if (!row) continue;
          const cells = order.map((col, ci) => {
            const th = (first && headerRow) || (ci === 0 && headerCol);
            const tag = th ? 'th' : 'td';
            return `<${tag}>${this.rich(row.properties?.[col])}</${tag}>`;
          });
          rows.push(`<tr>${cells.join('')}</tr>`);
          first = false;
        }
        return `<div class="nb-table-wrap"><table>${rows.join('')}</table></div>`;
      }
      case 'collection_view': {
        return this.inlineCollection(b);
      }
      case 'collection_view_page':
      case 'page': {
        const id = normUuid(bid);
        const title = plainText(b.properties?.title) || '関連ページ';
        const href = this.rowRoutes.get(id) || `${this.origin}/${id.replace(/-/g, '')}`;
        const archive = this.archiveCard(href, title);
        if (archive) return archive;
        return `<p><a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(title)}</a></p>`;
      }
      case 'table_of_contents':
        return '';
      default: {
        this.notes.push(`未対応ブロック ${b.type} (${this.pageSlug} / ${bid})`);
        const t = this.rich(b.properties?.title);
        return t.trim() ? `<p>${t}</p>` : '';
      }
    }
  }

  async inlineCollection(b) {
    const colId = b.format?.collection_pointer?.id || b.format?.collection_pointers?.[0]?.id;
    const viewId = b.view_ids?.[0];
    if (!colId || !viewId) return '';
    try {
      const spaceId = b.space_id;
      const r = await queryAllRows(this.origin, colId, viewId, spaceId);
      const col = getVal(r.recordMap.collection?.[colId]);
      const urlKey = Object.entries(col?.schema || {}).find(([, s]) => s.type === 'url')?.[0];
      const items = r.ids
        .map((id) => getVal(r.recordMap.block?.[id]))
        .filter(Boolean)
        .map((row) => {
          const title = plainText(row.properties?.title).trim();
          const url = urlKey ? plainText(row.properties?.[urlKey]).trim() : '';
          const href = safeHref(url);
          if (!title && !href) return '';
          const label = escapeHtml(title || url);
          return `<li>${href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a>` : label}</li>`;
        })
        .filter(Boolean);
      if (!items.length) return '';
      const name = plainText(col?.name).trim();
      return `<div class="nb-linklist">${name ? `<p class="nb-linklist-title">${escapeHtml(name)}</p>` : ''}<ul>${items.join('')}</ul></div>`;
    } catch (e) {
      this.notes.push(`埋め込みデータベースを取得できませんでした (${this.pageSlug}): ${e.message}`);
      return '';
    }
  }
}

/* ------------------------------------------------------------------ */
/* ビュー設定の要約                                                      */
/* ------------------------------------------------------------------ */

function describeView(view, schema) {
  const nameOf = (key) => (key === 'title' ? schema.title?.name || '名前' : schema[key]?.name || key);
  const q = view.query2 || {};
  const filters = [];
  for (const f of q.filter?.filters || []) {
    const inner = f.filter || {};
    filters.push({
      property: nameOf(f.property),
      operator: inner.operator,
      value: inner.value?.value ?? null,
    });
  }
  const g = view.format?.collection_group_by;
  return {
    id: view.id,
    name: (view.name || '').trim(),
    type: view.type,
    sort: (q.sort || []).map((s) => ({ property: nameOf(s.property), direction: s.direction })),
    filter: { operator: q.filter?.operator || null, conditions: filters },
    groupBy: g ? { property: nameOf(g.property), sort: g.sort?.type || null, hideEmptyGroups: !!g.hideEmptyGroups } : null,
    visibleProperties: (view.format?.gallery_properties || view.format?.table_properties || [])
      .filter((p) => p.visible)
      .map((p) => nameOf(p.property)),
  };
}

/** ビューの filter (checkbox_is / is_not_empty のみ対応) を行へ適用する */
function rowPassesView(row, view, warn) {
  const filters = view?.query2?.filter?.filters || [];
  const op = view?.query2?.filter?.operator || 'and';
  const results = filters.map((f) => {
    const inner = f.filter || {};
    const val = row.properties?.[f.property];
    if (inner.operator === 'checkbox_is') {
      const checked = val?.[0]?.[0] === 'Yes';
      return checked === !!inner.value?.value;
    }
    if (inner.operator === 'is_not_empty') return !!val && plainText(val).length + JSON.stringify(val).length > 0 && JSON.stringify(val) !== '[]';
    warn(`未対応のフィルタ演算子: ${inner.operator}`);
    return true;
  });
  if (!results.length) return true;
  return op === 'or' ? results.some(Boolean) : results.every(Boolean);
}

/* ------------------------------------------------------------------ */
/* メイン                                                              */
/* ------------------------------------------------------------------ */

async function main() {
  const url = new URL(sourceUrl);
  const origin = url.origin;
  const pageId = normUuid(url.pathname);
  const viewParam = url.searchParams.get('v') ? normUuid(url.searchParams.get('v')) : null;
  if (!pageId) throw new Error(`Notion の URL からページ ID を取得できません: ${sourceUrl}`);

  console.log(`取得元: ${sourceUrl}`);
  const pub = await post(origin, 'getPublicPageData', { type: 'block-space', name: 'page', blockId: pageId });
  if (pub.requireLogin || pub.publicAccessRole === 'none') {
    throw new Error(`ページが公開されていません (role=${pub.publicAccessRole})`);
  }

  const rootBlocks = {};
  const collections = {};
  const collectionViews = {};
  await fetchBlockTree(origin, pageId, rootBlocks, { collection: collections, collection_view: collectionViews });
  const rootBlock = getVal(rootBlocks[pageId]);
  if (rootBlock?.type !== 'collection_view_page' && rootBlock?.type !== 'collection_view') {
    throw new Error(`指定ページはデータベースではありません (type=${rootBlock?.type})`);
  }
  const collectionId = rootBlock.collection_id || rootBlock.format?.collection_pointer?.id;
  const spaceId = rootBlock.space_id;
  SPACE_ID = spaceId;
  const collection = getVal(collections[collectionId]);
  const schema = collection.schema;
  const views = (rootBlock.view_ids || []).map((id) => getVal(collectionViews[id])).filter(Boolean);
  const activeView = views.find((v) => v.id === viewParam) || views[0];
  const nameOf = (name) => Object.entries(schema).find(([, s]) => s.name === name)?.[0];

  const K = {
    title: 'title',
    reading: nameOf('読み'),
    index: nameOf('Index'),
    category: nameOf('カテゴリ'),
    summary: nameOf('概要'),
    aliases: nameOf('別称、略称等'),
    source: nameOf('ソース概要'),
    first: nameOf('初出（手入力）'),
    added: nameOf('追加日'),
    updated: nameOf('最終更新日'),
    draft: nameOf('編集中'),
    place: nameOf('場所'),
    chars: nameOf('関連キャラクター詳細'),
    links: nameOf('関連リンク'),
    words: nameOf('関連ワード'),
    cover: nameOf('カバー') || nameOf('カバーURL') || nameOf('見出し画像'),
    ogImage: nameOf('OGP画像') || nameOf('OGP画像URL') || nameOf('共有画像'),
  };
  for (const [k, v] of Object.entries(K)) {
    if (!v && !['cover', 'ogImage', 'place'].includes(k)) console.warn(`警告: 列 ${k} がスキーマに見つかりません`);
  }
  if (K.cover) console.log(`カバー列: ${schema[K.cover]?.name}`);
  if (K.ogImage) console.log(`OGP画像列: ${schema[K.ogImage]?.name}`);

  console.log(`データベース: ${plainText(collection.name)} / ビュー ${views.length} 件 / 対象ビュー: ${activeView?.name?.trim()}`);

  const rows = await queryAllRows(origin, collectionId, activeView.id, spaceId);
  console.log(`クエリ結果: ${rows.ids.length} 行 (sizeHint=${rows.sizeHint})`);

  const warnings = [];
  const warn = (m) => {
    if (!warnings.includes(m)) warnings.push(m);
  };

  const rowBlocks = rows.ids.map((id) => getVal(rows.recordMap.block[id])).filter((b) => b && b.alive !== false);
  const kept = rowBlocks.filter((r) => {
    if (OPT.includeDrafts) return true;
    return rowPassesView(r, activeView, warn);
  });
  const excluded = rowBlocks.filter((r) => !kept.includes(r)).map((r) => plainText(r.properties?.title));
  console.log(`ビューのフィルタ適用後: ${kept.length} 行 (除外: ${excluded.length} 件 ${excluded.join(' / ')})`);

  // 行 ID (URL 用): UUID 末尾 12 桁 (先頭側は Notion の同時作成分で共通のため)
  const shortId = new Map();
  const used = new Set();
  for (const r of kept) {
    const compact = r.id.replace(/-/g, '');
    let len = 12;
    let sid = compact.slice(-len);
    while (used.has(sid) && len < 32) sid = compact.slice(-++len);
    used.add(sid);
    shortId.set(r.id, sid);
  }
  const rowRoutes = new Map([...shortId].map(([id, sid]) => [id, `/quotes/${sid}/`]));

  // リレーション先 (キャラクター / 関連リンク) のレコード
  const charIds = new Set();
  const linkIds = new Set();
  for (const r of kept) {
    propRelationIds(r.properties, K.chars).forEach((i) => charIds.add(i));
    propRelationIds(r.properties, K.links).forEach((i) => linkIds.add(i));
  }
  const charRecs = await fetchRecords(origin, 'block', [...charIds]);
  const linkRecs = await fetchRecords(origin, 'block', [...linkIds]);

  const charSchemaCol = getVal(
    (await fetchRecords(origin, 'collection', [schema[K.chars]?.collection_id].filter(Boolean)))[schema[K.chars]?.collection_id],
  );
  const linkSchemaCol = getVal(
    (await fetchRecords(origin, 'collection', [schema[K.links]?.collection_id].filter(Boolean)))[schema[K.links]?.collection_id],
  );
  const lschema = linkSchemaCol?.schema || {};
  const lKey = (n) => Object.entries(lschema).find(([, s]) => s.name === n)?.[0];
  const linkKeys = { url: lKey('公式ページURL'), date: lKey('初出') };

  const cschema = charSchemaCol?.schema || {};
  const cKey = (n) => Object.entries(cschema).find(([, s]) => s.name === n)?.[0];
  const charKeys = { thumb: cKey('サムネイル'), reading: cKey('よみがな') };

  // 本文ページ取得
  console.log('本文ページを取得中…');
  const bodyBlocks = {};
  await mapLimit(kept, 4, async (r) => {
    await fetchBlockTree(origin, r.id, bodyBlocks);
    await fillMissingChildren(origin, r.id, bodyBlocks);
  });

  const titleCache = new Map();
  const titleOf = (id) => {
    if (titleCache.has(id)) return titleCache.get(id);
    const b = getVal(bodyBlocks[id]) || getVal(charRecs[id]) || getVal(linkRecs[id]) || getVal(rows.recordMap.block[id]);
    const t = plainText(b?.properties?.title).trim();
    titleCache.set(id, t);
    return t;
  };

  // キャラクターアイコン
  const characters = new Map();
  for (const id of charIds) {
    const rec = getVal(charRecs[id]);
    if (!rec) continue;
    const name = plainText(rec.properties?.title).trim();
    const thumbRaw = charKeys.thumb ? rec.properties?.[charKeys.thumb]?.[0]?.[1]?.find((d) => d[0] === 'a')?.[1] : null;
    let icon = '';
    if (thumbRaw) {
      const stem = (rec.properties[charKeys.thumb][0][0] || '').replace(/\.[^.]+$/, '') || imageKey(thumbRaw);
      const info = await saveImage(origin, thumbRaw, id, {
        dir: CHAR_ICON_DIR,
        webDir: `${IMAGE_WEB_BASE}/characters`,
        stem: `c-${stem}`,
        maxDim: ICON_DIM,
      });
      icon = info?.src || '';
    }
    characters.set(id, { name, icon, reading: charKeys.reading ? propText(rec.properties, charKeys.reading) : '' });
  }

  await fs.rm(BODY_DIR, { recursive: true, force: true });
  await fs.mkdir(BODY_DIR, { recursive: true });

  const items = [];
  const allNotes = [];
  const typeTotals = {};
  let n = 0;
  for (const r of kept) {
    n++;
    const sid = shortId.get(r.id);
    const p = r.properties || {};
    const title = propText(p, 'title');
    process.stdout.write(`[${n}/${kept.length}] ${title.slice(0, 40)}\n`);

    const conv = new Converter({
      origin,
      blocks: bodyBlocks,
      rowRoutes,
      titleOf,
      pageId: r.id,
      pageSlug: sid,
      collections,
    });
    const bodyHtml = (await conv.children(r.content || [])).trim();
    for (const [t, c] of Object.entries(conv.types)) typeTotals[t] = (typeTotals[t] || 0) + c;
    allNotes.push(...conv.notes);
    if (bodyHtml) await fs.writeFile(path.join(BODY_DIR, `${sid}.html`), `${bodyHtml}\n`, 'utf8');

    const first = propDate(p, K.first);
    const added = propDate(p, K.added);
    const updated = propDate(p, K.updated);
    const chars = propRelationIds(p, K.chars)
      .map((id) => characters.get(id)?.name)
      .filter(Boolean);
    const links = propRelationIds(p, K.links)
      .map((id) => {
        const rec = getVal(linkRecs[id]);
        if (!rec) return null;
        const rp = rec.properties || {};
        const label = propText(rp, 'title');
        const href = safeHref(propText(rp, linkKeys.url));
        const date = propDate(rp, linkKeys.date);
        return label || href ? { title: label, url: href, ...(date ? { date: date.start } : {}) } : null;
      })
      .filter(Boolean);
    const related = propRelationIds(p, K.words)
      .map((id) => (shortId.has(id) ? { id: shortId.get(id), title: titleOf(id) } : null))
      .filter(Boolean);

    const summary = propText(p, K.summary);
    const bodyText = htmlToText(bodyHtml);

    const resolveFieldImage = async (key, stemPrefix) => {
      const hit = propImageRaw(p, key);
      if (!hit) return '';
      if (hit.raw.startsWith('/') && !hit.raw.startsWith('//')) return hit.raw;
      if (/^https?:\/\//i.test(hit.raw) && !hit.raw.includes('notion') && !hit.raw.includes('amazonaws.com')) {
        return hit.raw;
      }
      const info = await saveImage(origin, hit.raw, r.id, {
        stem: `${stemPrefix}-${hit.stem || sid}`,
      });
      return info?.src || '';
    };
    let cover = K.cover ? await resolveFieldImage(K.cover, 'cover') : '';
    const ogImage = K.ogImage ? await resolveFieldImage(K.ogImage, 'og') : '';
    if (!cover) cover = extractCoverFromBodyHtml(bodyHtml) || '';

    items.push({
      id: sid,
      title,
      reading: propText(p, K.reading),
      index: propText(p, K.index),
      categories: propMulti(p, K.category),
      characters: chars,
      summary,
      aliases: propText(p, K.aliases),
      source: propText(p, K.source),
      firstAppearance: first?.start || '',
      ...(first?.end ? { firstAppearanceEnd: first.end } : {}),
      addedAt: added?.start || '',
      updatedAt: updated?.start || added?.start || '',
      related,
      links,
      hasBody: !!bodyHtml,
      searchText: bodyText.slice(0, 1500),
      ...(cover ? { cover } : {}),
      ...(ogImage ? { ogImage } : {}),
      notionUrl: `${origin}/${r.id.replace(/-/g, '')}`,
    });
  }

  // 一覧の既定順: Notion「新着順」ビューに合わせる (追加日 降順 → Index 昇順 → 初出 昇順)
  const defaultSort = (activeView.query2?.sort || []).map((s) => `${s.property}:${s.direction}`);
  items.sort(
    (a, b) =>
      b.addedAt.localeCompare(a.addedAt) ||
      a.index.localeCompare(b.index, 'ja') ||
      a.firstAppearance.localeCompare(b.firstAppearance),
  );

  const categoryOptions = (schema[K.category]?.options || []).map((o) => ({ name: o.value, color: o.color || 'default' }));
  const usedChars = [...characters.values()].filter((c) => items.some((i) => i.characters.includes(c.name)));
  usedChars.sort((a, b) => (a.reading || a.name).localeCompare(b.reading || b.name, 'ja'));

  const properties = Object.entries(schema).map(([key, s]) => ({
    name: s.name,
    type: s.type,
    ...(s.options ? { options: s.options.map((o) => o.value) } : {}),
    usedAs:
      {
        title: 'title',
        [K.reading]: 'reading',
        [K.index]: 'index',
        [K.category]: 'categories',
        [K.summary]: 'summary',
        [K.aliases]: 'aliases',
        [K.source]: 'source',
        [K.first]: 'firstAppearance',
        [K.added]: 'addedAt',
        [K.updated]: 'updatedAt',
        [K.draft]: '(フィルタ用・出力なし)',
        [K.chars]: 'characters',
        [K.links]: 'links',
        [K.words]: 'related',
        ...(K.cover ? { [K.cover]: 'cover' } : {}),
        ...(K.ogImage ? { [K.ogImage]: 'ogImage' } : {}),
      }[key] || null,
  }));

  const meta = {
    source: { url: sourceUrl, origin, pageId, viewId: activeView.id, collectionId },
    title: plainText(collection.name).trim(),
    description: plainText(collection.description).trim(),
    fetchedAt: new Date().toISOString(),
    counts: { queried: rows.ids.length, published: items.length, withBody: items.filter((i) => i.hasBody).length },
    categories: categoryOptions,
    characters: usedChars.map((c) => ({ name: c.name, icon: c.icon })),
    defaultSort,
    properties,
    views: views.map((v) => describeView(v, schema)),
    excludedByViewFilter: excluded,
  };

  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(path.join(DATA_DIR, 'quotes.json'), `${JSON.stringify(items, null, 2)}\n`, 'utf8');
  await fs.writeFile(path.join(DATA_DIR, 'quotes.meta.json'), `${JSON.stringify(meta, null, 2)}\n`, 'utf8');

  const mb = (x) => (x / 1024 / 1024).toFixed(2);
  console.log('\n--- 完了 ---');
  console.log(`語録: ${items.length} 件 (本文あり ${meta.counts.withBody} 件)`);
  console.log('ブロック種別:', typeTotals);
  console.log(
    `画像: 新規取得 ${imageStats.count} 枚 (${mb(imageStats.origBytes)} MB -> ${mb(imageStats.savedBytes)} MB) / 保存済みを再利用 ${imageStats.reused} 枚 / 失敗 ${imageStats.failed.length} 枚`,
  );
  if (imageStats.failed.length) console.log('取得失敗の画像:', imageStats.failed);
  if (warnings.length) console.log('警告:', warnings);
  if (allNotes.length) console.log(`注意 (${allNotes.length}):`, allNotes.slice(0, 20));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
