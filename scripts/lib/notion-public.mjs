/**
 * 公開 Notion ページ (notion.site) 取り込みスクリプト用の共通ヘルパー。
 * トークン不要。notion.site が内部で使う /api/v3 (loadCachedPageChunk / queryCollection など) を利用する。
 * `scripts/import-notion-quotes.mjs` (語録) と同じ方式で、キャラクター/ユニットDB取り込みから使う。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function normUuid(input) {
  const raw = String(input || '').trim();
  const hyphenated = raw.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi);
  if (hyphenated?.length) return hyphenated[hyphenated.length - 1].toLowerCase();
  const clean = raw.split(/[?#]/)[0];
  const m = clean.match(/([0-9a-f]{32})(?:[^0-9a-f]*)$/i);
  if (!m) return null;
  const h = m[1].toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const getVal = (entry) => entry?.value?.value || entry?.value || null;

export const plainText = (prop) => (Array.isArray(prop) ? prop.map((seg) => seg?.[0] || '').join('') : '');

export async function mapLimit(items, limit, fn) {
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
/* プロパティ読み取り                                                    */
/* ------------------------------------------------------------------ */

export const propText = (props, key) => (key ? plainText(props?.[key]).trim() : '');

export function propNumber(props, key) {
  const t = propText(props, key);
  if (!t) return null;
  // 単位付き数値 (例: "25.5cm") も数値として読む
  const m = t.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

/**
 * リッチテキストをプレーンな文字列にする。ハイパーリンクは `[表示文字](URL)` (http/https のみ) として残す。
 * サイト側の richText() が安全にリンクへ戻す。リンクを持たない列は通常の文字列と同じ。
 */
export function propRich(props, key) {
  const prop = key ? props?.[key] : null;
  if (!Array.isArray(prop)) return '';
  let out = '';
  for (const seg of prop) {
    const text = seg?.[0] ?? '';
    const decs = seg?.[1] || [];
    const lm = decs.find((d) => d[0] === 'lm');
    const href = lm?.[1]?.href || decs.find((d) => d[0] === 'a')?.[1] || '';
    const label = lm?.[1]?.title || text;
    if (/^https?:\/\//i.test(href) && !/notion\.(so|site)\//i.test(href) && label.trim()) {
      out += `[${label.replace(/[\[\]]/g, '')}](${href.replace(/\)/g, '%29')})`;
    } else {
      out += label;
    }
  }
  return out.trim();
}

/** 日付プロパティ: { start: 'YYYY-MM-DD', end: 'YYYY-MM-DD' | '' } (なければ null) */
export function propDate(props, key) {
  const prop = key ? props?.[key] : null;
  if (!Array.isArray(prop)) return null;
  for (const seg of prop) {
    for (const d of seg?.[1] || []) {
      if (d[0] === 'd' && d[1]?.start_date) return { start: d[1].start_date, end: d[1].end_date || '' };
    }
  }
  // 日付型に変換される前の行は「2014/08/12」のような文字列で入っていることがある
  const m = plainText(prop).trim().match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (m) return { start: `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, end: '' };
  return null;
}

export const propChecked = (props, key) => !!key && props?.[key]?.[0]?.[0] === 'Yes';

export const propMulti = (props, key) =>
  propText(props, key)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function propRelationIds(props, key) {
  const ids = [];
  for (const seg of (key && props?.[key]) || []) {
    for (const d of seg?.[1] || []) if (d[0] === 'p' && d[1]) ids.push(d[1]);
  }
  return ids;
}

/** ファイルプロパティの先頭ファイル: { name, url } (url は署名付き。保存・公開には使わない) */
export function propFile(props, key) {
  const seg = key ? props?.[key]?.[0] : null;
  if (!seg) return null;
  const url = seg[1]?.find((d) => d[0] === 'a')?.[1];
  return url ? { name: seg[0] || '', url } : null;
}

/** 空の値かどうか (空率の集計用) */
export function isEmptyProp(prop) {
  if (!Array.isArray(prop) || prop.length === 0) return true;
  return plainText(prop).trim() === '' && !prop.some((s) => s?.[1]?.some((d) => d[0] === 'p' || d[0] === 'a'));
}

/* ------------------------------------------------------------------ */
/* Notion 公開 API クライアント                                           */
/* ------------------------------------------------------------------ */

export function createNotionClient(origin) {
  let spaceId = '';

  async function post(endpoint, body) {
    let lastErr;
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        const res = await fetch(`${origin}/api/v3/${endpoint}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (res.ok) return await res.json();
        lastErr = new Error(`${endpoint} failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
        if (res.status !== 429 && res.status < 500) break;
        await sleep(Math.min(20000, 1500 * 2 ** attempt));
        continue;
      } catch (e) {
        lastErr = e;
      }
      await sleep(800 * (attempt + 1));
    }
    throw lastErr;
  }

  async function fetchRecords(table, ids) {
    const out = {};
    const list = [...new Set(ids)];
    for (let i = 0; i < list.length; i += 40) {
      const slice = list.slice(i, i + 40);
      const res = await post('syncRecordValuesMain', {
        requests: slice.map((id) => ({ pointer: { table, id, spaceId }, version: -1 })),
      });
      Object.assign(out, res.recordMap?.[table] || {});
    }
    return out;
  }

  async function queryAllRows(collectionId, viewId) {
    const res = await post('queryCollection', {
      source: { type: 'collection', id: collectionId, spaceId },
      collectionView: { id: viewId, spaceId },
      loader: {
        reducers: { results: { type: 'results', limit: 20000 } },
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

  /**
   * 公開データベースページ (ビュー付きURL) を開き、スキーマと全行を取得する。
   * 戻り値: { origin, pageId, viewId, collectionId, collection, schema, views, activeView, rows: [レコード], recordMap }
   */
  async function openDatabase(sourceUrl) {
    const url = new URL(sourceUrl);
    const pageId = normUuid(url.pathname);
    const viewParam = url.searchParams.get('v') ? normUuid(url.searchParams.get('v')) : null;
    if (!pageId) throw new Error(`Notion の URL からページ ID を取得できません: ${sourceUrl}`);

    const pub = await post('getPublicPageData', { type: 'block-space', name: 'page', blockId: pageId });
    if (pub.requireLogin || pub.publicAccessRole === 'none') {
      throw new Error(`ページが公開されていません (role=${pub.publicAccessRole}): ${sourceUrl}`);
    }
    spaceId = pub.spaceId || spaceId;

    const chunk = await post('loadCachedPageChunk', {
      page: { id: pageId },
      limit: 100,
      cursor: { stack: [] },
      chunkNumber: 0,
      verticalColumns: false,
    });
    const rm = chunk.recordMap || {};
    const rootBlock = getVal(rm.block?.[pageId]);
    if (rootBlock?.type !== 'collection_view_page' && rootBlock?.type !== 'collection_view') {
      throw new Error(`指定ページはデータベースではありません (type=${rootBlock?.type}): ${sourceUrl}`);
    }
    spaceId = rootBlock.space_id || spaceId;
    const collectionId = rootBlock.collection_id || rootBlock.format?.collection_pointer?.id;
    const collection = getVal(rm.collection?.[collectionId]);
    const views = (rootBlock.view_ids || []).map((id) => getVal(rm.collection_view?.[id])).filter(Boolean);
    const activeView = views.find((v) => v.id === viewParam) || views[0];

    const res = await queryAllRows(collectionId, activeView.id);
    // 件数が多いと queryCollection の recordMap には一部の行しか含まれないため、不足分は個別に取得する
    const have = res.recordMap.block || {};
    const missing = res.ids.filter((id) => !getVal(have[id]));
    if (missing.length > 0) Object.assign(have, await fetchRecords('block', missing));
    const rows = res.ids.map((id) => getVal(have[id])).filter((b) => b && b.alive !== false);
    return {
      origin: url.origin,
      sourceUrl,
      pageId,
      viewId: activeView.id,
      collectionId,
      collection,
      schema: collection.schema,
      views,
      activeView,
      rows,
      sizeHint: res.sizeHint,
    };
  }

  return { post, fetchRecords, queryAllRows, openDatabase, getSpaceId: () => spaceId };
}

/* ------------------------------------------------------------------ */
/* 画像 (圧縮してリポジトリ内に保存。署名付きURLは保存しない)                      */
/* ------------------------------------------------------------------ */

let ffmpegOk = null;
export async function hasFfmpeg() {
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

export async function probeSize(file) {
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

/** Notion の添付ファイル URL から安定した識別子 (UUID) を取り出す。差し替え検知に使う */
export function attachmentKey(url) {
  const m = String(url).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return m ? m[0].toLowerCase() : crypto.createHash('sha1').update(String(url)).digest('hex').slice(0, 20);
}

/**
 * 画像を notion.site の /image プロキシ経由で取得し、variants ごとに webp へ圧縮して保存する。
 * variants: [{ dir, webDir, stem, maxDim }]。戻り値: variants と同じ並びの { src, width, height } (取得失敗は null)
 */
export function createImageSaver({ origin, enabled = true, force = false, quality = 76 }) {
  const stats = { fetched: 0, reused: 0, origBytes: 0, savedBytes: 0, failed: [] };

  async function save(rawSrc, blockId, variants, { table = 'block', force: forceOne = false } = {}) {
    if (!enabled || !rawSrc) return variants.map(() => null);

    if (!force && !forceOne) {
      const existing = [];
      for (const v of variants) {
        const webp = path.join(v.dir, `${v.stem}.webp`);
        const png = path.join(v.dir, `${v.stem}.png`);
        try {
          await fs.access(webp);
          existing.push({ src: `${v.webDir}/${v.stem}.webp`, ...((await probeSize(webp)) || {}) });
        } catch {
          try {
            await fs.access(png);
            existing.push({ src: `${v.webDir}/${v.stem}.png`, ...((await probeSize(png)) || {}) });
          } catch {
            break;
          }
        }
      }
      if (existing.length === variants.length) {
        stats.reused++;
        return existing;
      }
    }

    const url = `${origin}/image/${encodeURIComponent(rawSrc)}?table=${table}&id=${blockId}&cache=v2`;
    let buf;
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(url).catch(() => null);
      if (res?.ok) {
        buf = Buffer.from(await res.arrayBuffer());
        break;
      }
      await sleep(700 * (attempt + 1));
    }
    if (!buf) {
      stats.failed.push(rawSrc);
      return variants.map(() => null);
    }
    stats.fetched++;
    stats.origBytes += buf.byteLength;

    const tmpIn = path.join('/tmp', `notion-img-${crypto.randomBytes(6).toString('hex')}`);
    await fs.writeFile(tmpIn, buf);
    const out = [];
    try {
      for (const v of variants) {
        await fs.mkdir(v.dir, { recursive: true });
        if (await hasFfmpeg()) {
          const scale = `scale='min(${v.maxDim},iw)':'min(${v.maxDim},ih)':force_original_aspect_ratio=decrease:flags=lanczos`;
          const webp = path.join(v.dir, `${v.stem}.webp`);
          try {
            await execFileAsync('ffmpeg', ['-y', '-i', tmpIn, '-vf', scale, '-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '6', webp]);
            stats.savedBytes += (await fs.stat(webp)).size;
            out.push({ src: `${v.webDir}/${v.stem}.webp`, ...((await probeSize(webp)) || {}) });
          } catch (error) {
            const png = path.join(v.dir, `${v.stem}.png`);
            await execFileAsync('ffmpeg', ['-y', '-i', tmpIn, '-vf', scale, '-frames:v', '1', png]);
            stats.savedBytes += (await fs.stat(png)).size;
            out.push({ src: `${v.webDir}/${v.stem}.png`, ...((await probeSize(png)) || {}) });
          }
        } else {
          const file = path.join(v.dir, `${v.stem}.png`);
          await fs.writeFile(file, buf);
          stats.savedBytes += buf.byteLength;
          out.push({ src: `${v.webDir}/${v.stem}.png` });
        }
      }
    } finally {
      await fs.unlink(tmpIn).catch(() => {});
    }
    return out;
  }

  return { save, stats };
}
