#!/usr/bin/env node
/**
 * 公開 Notion ページを Astro ブログ記事 (src/content/blog/*.md) とローカル画像 (public/images/blog/<slug>/)
 * に変換して取り込むスクリプト。トークン不要・公開ページ専用。
 *
 * 使い方:
 *   node scripts/import-notion.mjs --preset
 *   node scripts/import-notion.mjs <Notion公開URLまたはページID> --slug <slug> [--date YYYY-MM-DD] [--tags tag1,tag2]
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const BLOG_DIR = path.join(REPO_ROOT, 'src/content/blog');
const IMAGE_BASE_DIR = path.join(REPO_ROOT, 'public/images/blog');
const DEFAULT_ORIGIN = 'https://okoge-p.notion.site';
const MAX_IMAGE_DIM = 2000;
const WEBP_QUALITY = 82;

const PRESET_PAGES = [
  {
    id: '51961263-b0c9-413a-af62-753f79829c3b',
    slug: 'c-first-episodes',
    description:
      'アイドルマスター SideM のユニット「C.FIRST（クラスファースト）」のプロフィール、サイスタ・リアルイベント・アイマスポータルの主要エピソードを紹介する個人まとめです。',
  },
  {
    id: '262b0b83-7a5b-8086-acc1-da41830fc580',
    slug: 'c-first-songs',
    description:
      '2025年8月までに発表された C.FIRST（クラスファースト）のユニット曲・ソロ曲・全体曲・カバー楽曲などを試聴動画や関連エピソードとあわせて紹介する個人まとめです。',
  },
  {
    id: '19db0b83-7a5b-8060-9e49-f0f2037afe77',
    slug: 'sidem-portal-guide',
    description:
      'アイマスポータル内の SideM 関連コンテンツ（3Dライブ、エムマスアーカイブ、サイスタアーカイブ、315 PASSION CONTENTS など）の探し方・歩き方をまとめた初心者向けガイドです。',
  },
  {
    id: '27fb0b83-7a5b-806d-b2f6-c8d51ed69bd6',
    slug: 'sidem-licenses',
    description:
      'アイドルマスター SideM のアイドル・事務員・候補生たちが持つ運転免許や専門資格について、公式描写と有志からの提供情報をもとに検証・整理した個人まとめ記事です。',
  },
];

// 既知の内部リンク先 (Notion ページID -> ブログ内パス)
const KNOWN_INTERNAL_ROUTES = new Map([
  ['51961263-b0c9-413a-af62-753f79829c3b', '/blog/c-first-episodes/'],
  ['262b0b83-7a5b-8086-acc1-da41830fc580', '/blog/c-first-songs/'],
  ['19db0b83-7a5b-8060-9e49-f0f2037afe77', '/blog/sidem-portal-guide/'],
  ['27fb0b83-7a5b-806d-b2f6-c8d51ed69bd6', '/blog/sidem-licenses/'],
]);

function normUuid(input) {
  const raw = String(input || '').trim();
  const hyphenated = raw.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi);
  if (hyphenated?.length) {
    return hyphenated[hyphenated.length - 1].toLowerCase();
  }
  const clean = raw.split(/[?#]/)[0];
  const m = clean.match(/([0-9a-f]{32})(?:[^0-9a-f]*)$/i);
  if (!m) return null;
  const h = m[1].toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function compactUuid(uuid) {
  return uuid.replace(/-/g, '');
}

function getVal(entry) {
  if (!entry) return null;
  return entry.value?.value || entry.value || null;
}

function plainText(prop) {
  if (!Array.isArray(prop)) return '';
  return prop.map((seg) => seg?.[0] || '').join('');
}

async function postNotion(origin, endpoint, body) {
  const res = await fetch(`${origin}/api/v3/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`${endpoint} failed (${res.status}): ${await res.text()}`);
  }
  return res.json();
}

async function fetchBlockTree(origin, blockId, blocks, collections, collectionViews) {
  let cursor = { stack: [] };
  let chunkNumber = 0;
  const seenCursors = new Set();

  while (chunkNumber < 30) {
    const key = JSON.stringify(cursor);
    if (seenCursors.has(key)) break;
    seenCursors.add(key);

    const chunk = await postNotion(origin, 'loadCachedPageChunk', {
      page: { id: blockId },
      limit: 100,
      cursor,
      chunkNumber,
      verticalColumns: false,
    });
    const rm = chunk.recordMap || {};
    Object.assign(blocks, rm.block || {});
    Object.assign(collections, rm.collection || {});
    Object.assign(collectionViews, rm.collection_view || {});

    if (!chunk.cursor?.stack?.length) break;
    cursor = chunk.cursor;
    chunkNumber++;
  }
}

async function fetchMissingToggleChildren(origin, rootId, blocks, collections, collectionViews) {
  const fetched = new Set([rootId]);
  const visited = new Set();

  async function walk(bid) {
    if (visited.has(bid)) return;
    visited.add(bid);
    let b = getVal(blocks[bid]);
    if (!b && !fetched.has(bid)) {
      fetched.add(bid);
      await fetchBlockTree(origin, bid, blocks, collections, collectionViews).catch(() => {});
      b = getVal(blocks[bid]);
    }
    if (!b) return;
    if (b.type === 'page' && bid !== rootId) return;
    if (b.type === 'collection_view_page') return;

    const children = Array.isArray(b.content) ? b.content : [];
    const hasMissing = children.some((cid) => !getVal(blocks[cid]));
    if (hasMissing && !fetched.has(bid)) {
      fetched.add(bid);
      await fetchBlockTree(origin, bid, blocks, collections, collectionViews).catch(() => {});
      b = getVal(blocks[bid]);
    }
    for (const cid of b?.content || []) {
      await walk(cid);
    }
  }

  await walk(rootId);
}

async function fetchPageData(origin, pageId) {
  const pubData = await postNotion(origin, 'getPublicPageData', {
    type: 'block-space',
    name: 'page',
    blockId: pageId,
  });
  if (pubData.requireLogin || pubData.publicAccessRole === 'none') {
    throw new Error(`Page ${pageId} is not publicly accessible (role=${pubData.publicAccessRole})`);
  }

  const blocks = {};
  const collections = {};
  const collectionViews = {};
  await fetchBlockTree(origin, pageId, blocks, collections, collectionViews);
  await fetchMissingToggleChildren(origin, pageId, blocks, collections, collectionViews);

  return { pubData, blocks, collections, collectionViews };
}

async function resolveTagNames(origin, tagIds, localBlocks) {
  const tagMap = new Map();
  for (const tid of tagIds) {
    const title = await resolvePageTitle(origin, tid, localBlocks);
    if (title && title !== 'リンクページ') {
      tagMap.set(tid, title);
    }
  }
  return tagMap;
}

async function resolvePageTitle(origin, pageId, localBlocks) {
  const local = getVal(localBlocks[pageId]);
  if (local?.properties?.title) return plainText(local.properties.title);
  try {
    const res = await postNotion(origin, 'loadCachedPageChunk', {
      page: { id: pageId },
      limit: 5,
      cursor: { stack: [] },
      chunkNumber: 0,
      verticalColumns: false,
    });
    const b = getVal(res.recordMap?.block?.[pageId]);
    if (b?.properties?.title) return plainText(b.properties.title);
  } catch {
    // ignore
  }
  return 'リンクページ';
}

function stripTexDecorations(tex) {
  let s = String(tex || '').trim();
  const isRed = /\\color\{red\}/.test(s);
  const isBold = /\\textbf\{/.test(s);
  const isLarge = /\\(Large|large)\b/.test(s);
  // Remove TeX commands while keeping inner brace contents
  s = s.replace(/\\color\{[^}]*\}/g, '');
  s = s.replace(/\\(Large|large|small|normalsize|huge|Huge)\b/g, '');
  for (let i = 0; i < 6; i++) {
    s = s.replace(/\\(textsf|textbf|textit|textrm|texttt|text)\{([^{}]*)\}/g, '$2');
  }
  s = s.replace(/^\s*\{([\s\S]*)\}\s*$/, '$1').trim();
  s = s.replace(/\s+/g, ' ');
  return { text: s, isRed, isBold, isLarge };
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function slugifyHeading(text) {
  // github-slugger (Astro 標準見出しID生成) 互換: 半角スペースのみ '-' に変換し全角スペース等は除去
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number} _-]/gu, '')
    .replace(/ /g, '-');
}

function buildHeadingIndex(blocks, rootId) {
  const index = new Map();
  const usedSlugs = new Map();
  const seen = new Set([rootId]);
  function walk(bid) {
    if (seen.has(bid)) return;
    seen.add(bid);
    const b = getVal(blocks[bid]);
    if (!b) return;
    if (['header', 'sub_header', 'sub_sub_header'].includes(b.type) && !b.format?.toggleable) {
      const title = plainText(b.properties?.title).trim();
      if (title) {
        const base = slugifyHeading(title);
        const count = usedSlugs.get(base) || 0;
        usedSlugs.set(base, count + 1);
        const slug = count === 0 ? base : `${base}-${count}`;
        index.set(bid, { title, slug, type: b.type });
        index.set(compactUuid(bid), { title, slug, type: b.type });
      }
    }
    if (b.type !== 'page' && b.type !== 'collection_view_page' && Array.isArray(b.content)) {
      for (const cid of b.content) walk(cid);
    }
  }
  const root = getVal(blocks[rootId]);
  for (const cid of root?.content || []) walk(cid);
  return index;
}

function collectSamePageBlockAnchors(blocks, currentPageId, headingIndex) {
  const anchors = new Set();
  const scanStr = (s) => {
    if (!s || typeof s !== 'string') return;
    const hashIdx = s.indexOf('#');
    if (hashIdx < 0) return;
    const pagePart = s.slice(0, hashIdx);
    const hashPart = s.slice(hashIdx + 1);
    const tid = normUuid(pagePart);
    const aid = normUuid(hashPart);
    if (tid === currentPageId && aid && !headingIndex.has(aid) && getVal(blocks[aid])) {
      anchors.add(aid);
    }
  };
  for (const ent of Object.values(blocks)) {
    const b = getVal(ent);
    if (!b?.properties) continue;
    for (const val of Object.values(b.properties)) {
      if (!Array.isArray(val)) continue;
      for (const seg of val) {
        for (const d of seg?.[1] || []) {
          if (d[0] === 'a' && d[1]) scanStr(d[1]);
          if (d[0] === 'lm' && d[1]?.href) scanStr(d[1].href);
        }
      }
    }
  }
  return anchors;
}

function resolveHref(rawHref, origin, currentPageId, headingIndex, currentImageWebPath = null, referencedAnchors = null) {
  if (!rawHref) return '';
  let url = String(rawHref).trim();

  // Notion 添付ファイルへのリンク (例: 「↗画像を別ページで開く」) はローカル保存画像へ差し替え
  if (
    currentImageWebPath &&
    (url.includes('file.notion.so/') || url.includes('prod-files-secure.s3.') || url.startsWith('attachment:'))
  ) {
    return currentImageWebPath;
  }

  // Notion 内部パスや notion.site リンクの解決 (file.notion.so 等のファイルURLは除外)
  const isInternalPath = url.startsWith('/') && !url.startsWith('//');
  const isSameSite =
    url.includes('okoge-p.notion.site/') || url.includes('www.notion.so/') || url.includes('://notion.so/');
  if (isInternalPath || isSameSite) {
    const hashIdx = url.indexOf('#');
    const hashPart = hashIdx >= 0 ? url.slice(hashIdx + 1) : '';
    const pagePart = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
    const targetId = normUuid(pagePart);
    const anchorId = normUuid(hashPart);

    if (targetId && KNOWN_INTERNAL_ROUTES.has(targetId)) {
      const route = KNOWN_INTERNAL_ROUTES.get(targetId);
      if (targetId === currentPageId && anchorId && headingIndex.has(anchorId)) {
        return `#${headingIndex.get(anchorId).slug}`;
      }
      if (targetId === currentPageId && anchorId && referencedAnchors?.has(anchorId)) {
        return `#n-${compactUuid(anchorId)}`;
      }
      if (targetId === currentPageId && !anchorId) {
        return '#top';
      }
      return route;
    }
    if (targetId) {
      return `${origin}/${compactUuid(targetId)}`;
    }
    if (isInternalPath) {
      return `${origin}${url}`;
    }
  }
  return url;
}

async function formatRichText(prop, ctx, { asHtml = false, currentImageWebPath = null } = {}) {
  if (!Array.isArray(prop)) return '';
  let out = '';

  for (const seg of prop) {
    const rawText = seg?.[0] || '';
    const decs = seg?.[1] || [];

    // 特殊なメンション・装飾セグメント
    const eqDec = decs.find((d) => d[0] === 'e');
    if (eqDec) {
      const { text, isRed, isBold, isLarge } = stripTexDecorations(eqDec[1]);
      if (!text) continue;
      let rendered = escapeHtml(text);
      if (isRed) {
        rendered = `<span class="notion-color-red font-bold">${rendered}</span>`;
      } else if (isBold || isLarge) {
        rendered = `<strong>${rendered}</strong>`;
      }
      if (decs.some((d) => d[0] === 'h' && d[1] !== 'default')) {
        const hVal = decs.find((d) => d[0] === 'h')?.[1];
        if (hVal?.endsWith('_background')) {
          rendered = `<mark>${rendered}</mark>`;
        } else {
          rendered = `<span class="notion-color-${hVal}">${rendered}</span>`;
        }
      }
      out += rendered;
      continue;
    }

    const lmDec = decs.find((d) => d[0] === 'lm');
    if (lmDec && lmDec[1]?.href) {
      const title = lmDec[1].title || lmDec[1].href;
      const href = resolveHref(
        lmDec[1].href,
        ctx.origin,
        ctx.pageId,
        ctx.headingIndex,
        currentImageWebPath,
        ctx.referencedAnchors
      );
      out += asHtml ? `<a href="${escapeHtml(href)}">${escapeHtml(title)}</a>` : `[${title}](${href})`;
      continue;
    }

    const pDec = decs.find((d) => d[0] === 'p');
    if (pDec && pDec[1]) {
      const targetId = normUuid(pDec[1]);
      const title = await resolvePageTitle(ctx.origin, targetId, ctx.blocks);
      const href = KNOWN_INTERNAL_ROUTES.has(targetId)
        ? KNOWN_INTERNAL_ROUTES.get(targetId)
        : `${ctx.origin}/${compactUuid(targetId)}`;
      out += asHtml ? `<a href="${escapeHtml(href)}">${escapeHtml(title)}</a>` : `[${title}](${href})`;
      continue;
    }

    const dDec = decs.find((d) => d[0] === 'd');
    if (dDec && dDec[1]?.start_date) {
      out += dDec[1].start_date;
      continue;
    }

    let text = rawText;
    if (!text) continue;

    // リンク先取得
    const aDec = decs.find((d) => d[0] === 'a');
    const href = aDec
      ? resolveHref(aDec[1], ctx.origin, ctx.pageId, ctx.headingIndex, currentImageWebPath, ctx.referencedAnchors)
      : null;

    const isBold = decs.some((d) => d[0] === 'b');
    const isItalic = decs.some((d) => d[0] === 'i');
    const isStrike = decs.some((d) => d[0] === 's');
    const isUnderline = decs.some((d) => d[0] === '_');
    const isCode = decs.some((d) => d[0] === 'c');
    const hDec = decs.find((d) => d[0] === 'h');
    const hVal = hDec?.[1] && hDec[1] !== 'default' ? hDec[1] : null;

    if (asHtml || isBold || isItalic || isStrike || isUnderline || hVal) {
      // 前後の空白を外側に逃がす (Markdown の ** text ** 崩れ防止)
      const lead = text.match(/^\s*/)[0];
      const trail = text.match(/\s*$/)[0];
      let core = text.slice(lead.length, text.length - trail.length);
      if (!core) {
        out += text;
        continue;
      }
      if (
        asHtml ||
        isUnderline ||
        hVal ||
        (isBold && (/^[^\p{L}\p{N}]|[^\p{L}\p{N}]$/u.test(core) || /[「」『』（）()【】]/.test(core)))
      ) {
        core = escapeHtml(core);
        if (isCode) core = `<code>${core}</code>`;
        if (isBold) core = `<strong>${core}</strong>`;
        if (isItalic) core = `<em>${core}</em>`;
        if (isStrike) core = `<del>${core}</del>`;
        if (isUnderline) core = `<u>${core}</u>`;
        if (hVal) {
          if (hVal.endsWith('_background')) core = `<mark>${core}</mark>`;
          else core = `<span class="notion-color-${hVal}">${core}</span>`;
        }
        if (href) core = `<a href="${escapeHtml(href)}">${core}</a>`;
        out += `${lead}${core}${trail}`;
      } else {
        if (isCode) core = `\`${core}\``;
        if (isBold) core = `**${core}**`;
        if (isItalic) core = `*${core}*`;
        if (isStrike) core = `~~${core}~~`;
        if (href) core = `[${core}](${href})`;
        out += `${lead}${core}${trail}`;
      }
    } else if (isCode) {
      out += `\`${text}\``;
    } else if (href) {
      out += `[${text}](${href})`;
    } else {
      out += text;
    }
  }

  return out;
}

function buildNotionImageUrl(origin, rawUrl, blockId) {
  if (!rawUrl) return null;
  if (rawUrl.startsWith('https://images.unsplash.com/')) return rawUrl;
  return `${origin}/image/${encodeURIComponent(rawUrl)}?table=block&id=${blockId}&cache=v2`;
}

let ffmpegAvailable = null;
async function hasFfmpeg() {
  if (ffmpegAvailable !== null) return ffmpegAvailable;
  try {
    await execFileAsync('ffmpeg', ['-version']);
    ffmpegAvailable = true;
  } catch {
    ffmpegAvailable = false;
  }
  return ffmpegAvailable;
}

async function downloadAndOptimizeImage(origin, rawUrl, blockId, outDir, fileStem) {
  const url = buildNotionImageUrl(origin, rawUrl, blockId);
  if (!url) return null;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to download image ${url}: ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const contentType = res.headers.get('content-type') || '';
  const origBytes = buf.byteLength;

  await fs.mkdir(outDir, { recursive: true });

  // GIF (アニメーション等の可能性) はそのまま保存
  if (contentType.includes('gif')) {
    const outPath = path.join(outDir, `${fileStem}.gif`);
    await fs.writeFile(outPath, buf);
    return { filename: `${fileStem}.gif`, origBytes, savedBytes: origBytes };
  }

  const useFfmpeg = await hasFfmpeg();
  if (useFfmpeg) {
    const tmpIn = path.join('/tmp', `notion-img-${blockId}`);
    const outPath = path.join(outDir, `${fileStem}.webp`);
    await fs.writeFile(tmpIn, buf);
    try {
      await execFileAsync('ffmpeg', [
        '-y',
        '-i',
        tmpIn,
        '-vf',
        `scale='min(${MAX_IMAGE_DIM},iw)':'min(${MAX_IMAGE_DIM},ih)':force_original_aspect_ratio=decrease`,
        '-c:v',
        'libwebp',
        '-quality',
        String(WEBP_QUALITY),
        '-compression_level',
        '6',
        outPath,
      ]);
      const stat = await fs.stat(outPath);
      await fs.unlink(tmpIn).catch(() => {});
      return { filename: `${fileStem}.webp`, origBytes, savedBytes: stat.size };
    } catch {
      await fs.unlink(tmpIn).catch(() => {});
    }
  }

  // フォールバック: 元形式で保存
  let ext = 'png';
  if (contentType.includes('jpeg') || contentType.includes('jpg')) ext = 'jpg';
  else if (contentType.includes('webp')) ext = 'webp';
  const outPath = path.join(outDir, `${fileStem}.${ext}`);
  await fs.writeFile(outPath, buf);
  return { filename: `${fileStem}.${ext}`, origBytes, savedBytes: origBytes };
}

function extractYoutubeEmbedUrl(rawUrl) {
  if (!rawUrl) return null;
  try {
    const u = new URL(rawUrl);
    let vid = '';
    if (u.hostname.includes('youtu.be')) {
      vid = u.pathname.replace(/^\//, '').split('/')[0];
    } else if (u.hostname.includes('youtube.com')) {
      if (u.pathname.startsWith('/embed/')) {
        vid = u.pathname.split('/')[2];
      } else {
        vid = u.searchParams.get('v') || '';
      }
    }
    if (!vid) return null;
    const t = u.searchParams.get('t') || u.searchParams.get('start') || '';
    const sec = t ? parseInt(t, 10) : 0;
    return `https://www.youtube-nocookie.com/embed/${vid}?rel=0${sec > 0 ? `&start=${sec}` : ''}`;
  } catch {
    return null;
  }
}

async function renderBlocks(blockIds, ctx, indent = '') {
  const lines = [];
  let i = 0;
  while (i < blockIds.length) {
    const bid = blockIds[i];
    const b = getVal(ctx.blocks[bid]);
    if (!b) {
      i++;
      continue;
    }
    ctx.blockTypeCounts[b.type] = (ctx.blockTypeCounts[b.type] || 0) + 1;
    if (ctx.referencedAnchors?.has(bid) && b.type !== 'bulleted_list' && b.type !== 'numbered_list' && b.type !== 'to_do') {
      lines.push(`<span id="n-${compactUuid(bid)}"></span>`);
    }

    // 連続する箇条書き・番号リストのまとまりを処理
    if (b.type === 'bulleted_list' || b.type === 'numbered_list' || b.type === 'to_do') {
      while (i < blockIds.length) {
        const lb = getVal(ctx.blocks[blockIds[i]]);
        if (!lb || lb.type !== b.type) break;
        const text = (await formatRichText(lb.properties?.title, ctx)).replace(/\n/g, '  \n' + indent + '  ');
        let prefix = '- ';
        if (lb.type === 'numbered_list') prefix = '1. ';
        if (lb.type === 'to_do') {
          const checked = lb.properties?.checked?.[0]?.[0] === 'Yes';
          prefix = checked ? '- [x] ' : '- [ ] ';
        }
        lines.push(`${indent}${prefix}${text}`);
        if (Array.isArray(lb.content) && lb.content.length) {
          const sub = await renderBlocks(lb.content, ctx, indent + '  ');
          if (sub.trim()) lines.push(sub.trimEnd());
        }
        i++;
      }
      lines.push('');
      continue;
    }

    // トグル見出し (format.toggleable === true)
    if (['header', 'sub_header', 'sub_sub_header'].includes(b.type) && b.format?.toggleable) {
      const title = await formatRichText(b.properties?.title, ctx, { asHtml: true });
      const inner = Array.isArray(b.content) && b.content.length ? await renderBlocks(b.content, ctx) : '';
      lines.push(`<details>\n<summary>${title}</summary>\n\n${inner.trim()}\n\n</details>\n`);
      i++;
      continue;
    }

    switch (b.type) {
      case 'header':
      case 'sub_header':
      case 'sub_sub_header': {
        const level = b.type === 'header' ? '##' : b.type === 'sub_header' ? '###' : '####';
        const text = (await formatRichText(b.properties?.title, ctx)).replace(/\n/g, ' ');
        lines.push(`${level} ${text}\n`);
        break;
      }

      case 'text': {
        const text = await formatRichText(b.properties?.title, ctx);
        if (text.trim()) {
          // 段落内の改行は Markdown の改行 (<br> / 2スペース) として維持
          lines.push(`${text.replace(/\n/g, '  \n')}\n`);
        }
        if (Array.isArray(b.content) && b.content.length) {
          const sub = await renderBlocks(b.content, ctx, indent);
          if (sub.trim()) lines.push(sub);
        }
        break;
      }

      case 'divider': {
        lines.push('---\n');
        break;
      }

      case 'quote': {
        const mainText = await formatRichText(b.properties?.title, ctx);
        const qLines = [];
        if (mainText.trim()) {
          for (const l of mainText.split('\n')) {
            qLines.push(`> ${l}`);
          }
        }
        if (Array.isArray(b.content) && b.content.length) {
          const sub = await renderBlocks(b.content, ctx);
          for (const l of sub.trim().split('\n')) {
            qLines.push(l ? `> ${l}` : '>');
          }
        }
        lines.push(qLines.join('\n') + '\n');
        break;
      }

      case 'toggle': {
        const title = await formatRichText(b.properties?.title, ctx, { asHtml: true });
        const inner = Array.isArray(b.content) && b.content.length ? await renderBlocks(b.content, ctx) : '';
        lines.push(`<details>\n<summary>${title}</summary>\n\n${inner.trim()}\n\n</details>\n`);
        break;
      }

      case 'callout': {
        const children = Array.isArray(b.content) ? b.content : [];
        // table_of_contents のみを含む枠は目次として処理
        if (children.length === 1 && getVal(ctx.blocks[children[0]])?.type === 'table_of_contents') {
          const toc = await renderBlocks(children, ctx);
          lines.push(toc);
          break;
        }
        const icon = b.format?.page_icon && !b.format.page_icon.startsWith('/') ? `${b.format.page_icon} ` : '';
        const titleText = await formatRichText(b.properties?.title, ctx);
        const bodyParts = [];
        if (titleText.trim()) bodyParts.push(`${icon}${titleText.replace(/\n/g, '  \n')}`);
        if (children.length) {
          const sub = await renderBlocks(children, ctx);
          if (sub.trim()) {
            const trimmed = sub.trim();
            bodyParts.push(icon && !titleText.trim() ? `${icon}${trimmed}` : trimmed);
          }
        }
        if (bodyParts.length) {
          lines.push(`<div class="author-note">\n\n${bodyParts.join('\n\n')}\n\n</div>\n`);
        }
        break;
      }

      case 'table_of_contents': {
        const items = [];
        for (const [hid, hinfo] of ctx.headingIndex.entries()) {
          if (!hid.includes('-')) continue;
          if (hinfo.type === 'header' || hinfo.type === 'sub_header') {
            const pad = hinfo.type === 'sub_header' ? '  ' : '';
            items.push(`${pad}- [${hinfo.title}](#${hinfo.slug})`);
          }
        }
        if (items.length) {
          lines.push(`<details open>\n<summary>目次</summary>\n\n${items.join('\n')}\n\n</details>\n`);
        }
        break;
      }

      case 'image': {
        const rawSrc = b.properties?.source?.[0]?.[0] || b.format?.display_source;
        if (!rawSrc) break;
        ctx.imageIndex++;
        const stem = `img-${String(ctx.imageIndex).padStart(3, '0')}`;
        const imgDir = path.join(IMAGE_BASE_DIR, ctx.slug);
        const info = await downloadAndOptimizeImage(ctx.origin, rawSrc, bid, imgDir, stem);
        if (info) {
          ctx.stats.imageCount++;
          ctx.stats.origBytes += info.origBytes;
          ctx.stats.savedBytes += info.savedBytes;
          const webPath = `/images/blog/${ctx.slug}/${info.filename}`;
          const capRaw = b.properties?.caption;
          const capPlain = plainText(capRaw).trim();
          const capHtml = capRaw
            ? (await formatRichText(capRaw, ctx, { asHtml: true, currentImageWebPath: webPath })).replace(
                /\n/g,
                '<br />'
              )
            : '';
          const alt = capPlain.replace(/\s+/g, ' ').slice(0, 80) || `${ctx.title} の画像 ${ctx.imageIndex}`;

          if (capHtml) {
            // 改行やリンクを含むキャプションでも崩れない figure 記法
            lines.push(
              `<figure>\n  <img src="${webPath}" alt="${escapeHtml(alt)}" loading="lazy" />\n  <figcaption>${capHtml}</figcaption>\n</figure>\n`
            );
          } else {
            lines.push(`![${alt.replace(/[\[\]]/g, '')}](${webPath})\n`);
          }
        }
        break;
      }

      case 'video': {
        const rawUrl = b.properties?.source?.[0]?.[0] || b.format?.display_source || '';
        const ytEmbed = extractYoutubeEmbedUrl(rawUrl);
        if (ytEmbed) {
          lines.push(
            `<div class="video-embed"><iframe src="${escapeHtml(ytEmbed)}" title="YouTube 動画" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>\n`
          );
          lines.push(`[YouTube で動画を見る](${rawUrl})\n`);
        } else if (rawUrl) {
          lines.push(`[動画を見る](${rawUrl})\n`);
        }
        break;
      }

      case 'embed': {
        const embedUrl = b.format?.display_source || plainText(b.properties?.source);
        const origUrl = plainText(b.properties?.source) || embedUrl;
        if (embedUrl.includes('open.spotify.com/embed/')) {
          lines.push(
            `<iframe src="${escapeHtml(embedUrl)}" title="Spotify" class="w-full rounded-xl my-3" height="152" loading="lazy" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"></iframe>\n`
          );
        } else if (embedUrl.includes('embed.music.apple.com/')) {
          lines.push(
            `<iframe src="${escapeHtml(embedUrl)}" title="Apple Music" class="w-full rounded-xl my-3" height="175" loading="lazy" allow="autoplay *; encrypted-media *; fullscreen *; clipboard-write"></iframe>\n`
          );
        } else if (origUrl) {
          lines.push(`[外部埋め込みを開く](${origUrl})\n`);
        }
        break;
      }

      case 'tweet': {
        const url = plainText(b.properties?.source).trim();
        if (url) {
          ctx.unconvertedNotes.push(`tweet (${url}) → X埋め込みJSを廃しリンクカード化`);
          lines.push(
            `<div class="bookmark-card">\n  <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">X（旧Twitter）の投稿を見る</a>\n  <span class="bookmark-url">${escapeHtml(url)}</span>\n</div>\n`
          );
        }
        break;
      }

      case 'bookmark': {
        const url = plainText(b.properties?.link).trim();
        const title = plainText(b.properties?.title).trim() || url;
        const desc = plainText(b.properties?.description).trim();
        if (url) {
          const resolved = resolveHref(url, ctx.origin, ctx.pageId, ctx.headingIndex);
          lines.push(
            `<div class="bookmark-card">\n  <a href="${escapeHtml(resolved)}" target="_blank" rel="noopener noreferrer">${escapeHtml(title)}</a>${desc ? `\n  <span class="bookmark-desc">${escapeHtml(desc)}</span>` : ''}\n</div>\n`
          );
        }
        break;
      }

      case 'column_list': {
        const cols = Array.isArray(b.content) ? b.content : [];
        const colClass = cols.length >= 3 ? 'notion-columns notion-columns-3' : 'notion-columns';
        const colOutputs = [];
        for (const colId of cols) {
          const colBlock = getVal(ctx.blocks[colId]);
          if (!colBlock || !Array.isArray(colBlock.content)) continue;
          const inner = await renderBlocks(colBlock.content, ctx);
          if (inner.trim()) {
            colOutputs.push(`<div class="notion-col">\n\n${inner.trim()}\n\n</div>`);
          }
        }
        if (colOutputs.length) {
          lines.push(`<div class="${colClass}">\n\n${colOutputs.join('\n\n')}\n\n</div>\n`);
        }
        break;
      }

      case 'collection_view':
      case 'collection_view_page': {
        ctx.unconvertedNotes.push(`${b.type} (${bid}) → 記事一覧リンクに置換`);
        lines.push(
          `<div class="author-note">\n\n関連記事は [ブログ記事一覧](/blog/) からご覧いただけます。\n\n</div>\n`
        );
        break;
      }

      case 'code': {
        const codeText = plainText(b.properties?.title);
        const lang = plainText(b.properties?.language).toLowerCase() || '';
        lines.push(`\`\`\`${lang}\n${codeText}\n\`\`\`\n`);
        break;
      }

      case 'page': {
        const pid = normUuid(bid);
        const ptitle = plainText(b.properties?.title) || '関連ページ';
        const href = KNOWN_INTERNAL_ROUTES.has(pid)
          ? KNOWN_INTERNAL_ROUTES.get(pid)
          : `${ctx.origin}/${compactUuid(pid)}`;
        lines.push(`- [${ptitle}](${href})\n`);
        break;
      }

      default: {
        ctx.unconvertedNotes.push(`未対応ブロック ${b.type} (${bid})`);
        const fallback = await formatRichText(b.properties?.title, ctx);
        if (fallback.trim()) lines.push(`${fallback}\n`);
        break;
      }
    }
    i++;
  }
  return lines.join('\n');
}

function yamlEscape(val) {
  const s = String(val ?? '');
  if (/[:#\[\]{}&*!|>'"%@`\n]/.test(s) || s.trim() !== s) {
    return JSON.stringify(s);
  }
  return s;
}

async function importOnePage(opt) {
  const origin = opt.origin || DEFAULT_ORIGIN;
  const pageId = normUuid(opt.id);
  if (!pageId) throw new Error(`Invalid Notion page id/url: ${opt.id}`);

  const { pubData, blocks, collections } = await fetchPageData(origin, pageId);
  const root = getVal(blocks[pageId]);
  if (!root) throw new Error(`Root block missing for ${pageId}`);

  const title = opt.title || plainText(root.properties?.title) || '無題';
  const slug = opt.slug || compactUuid(pageId).slice(0, 12);

  // Notion データベースプロパティから日付・タグ抽出
  const schema = pubData.collectionSchema || {};
  let pubDate = opt.date || null;
  let updatedDate = null;
  let tags = opt.tags ? [...opt.tags] : [];

  for (const [propKey, def] of Object.entries(schema)) {
    const val = root.properties?.[propKey];
    if (!val) continue;
    if (def.name === '投稿日' && !pubDate) {
      pubDate = val?.[0]?.[1]?.[0]?.[1]?.start_date || null;
    }
    if (def.name === '最終更新日') {
      updatedDate = val?.[0]?.[1]?.[0]?.[1]?.start_date || null;
    }
    if (def.name === 'タグ' && tags.length === 0) {
      const tagIds = [];
      for (const seg of val) {
        for (const d of seg?.[1] || []) {
          if (d[0] === 'p' && d[1]) {
            tagIds.push(d[1]);
          }
        }
      }
      const tagMap = await resolveTagNames(origin, tagIds, blocks);
      for (const tid of tagIds) {
        tags.push(tagMap.get(tid) || tid);
      }
    }
  }
  if (!pubDate) {
    pubDate = new Date().toISOString().slice(0, 10);
  }

  // カバー画像の取得
  let thumbnailPath = null;
  const stats = { imageCount: 0, origBytes: 0, savedBytes: 0 };
  const rawCover = root.format?.page_cover;
  if (rawCover) {
    const imgDir = path.join(IMAGE_BASE_DIR, slug);
    const info = await downloadAndOptimizeImage(origin, rawCover, pageId, imgDir, 'cover');
    if (info) {
      thumbnailPath = `/images/blog/${slug}/${info.filename}`;
      stats.imageCount++;
      stats.origBytes += info.origBytes;
      stats.savedBytes += info.savedBytes;
    }
  }

  const headingIndex = buildHeadingIndex(blocks, pageId);
  const referencedAnchors = collectSamePageBlockAnchors(blocks, pageId, headingIndex);
  const ctx = {
    origin,
    pageId,
    slug,
    title,
    blocks,
    collections,
    headingIndex,
    referencedAnchors,
    imageIndex: 0,
    stats,
    blockTypeCounts: {},
    unconvertedNotes: [],
  };

  let bodyMd = await renderBlocks(root.content || [], ctx);

  // 更新日が公開日と異なる場合は記事先頭に注記を追加
  if (updatedDate && updatedDate !== pubDate) {
    bodyMd = `<div class="author-note">\n\nNotion公開版の最終更新日: ${updatedDate}（本記事は公開アーカイブからの移植版です）\n\n</div>\n\n${bodyMd}`;
  }

  const description =
    opt.description ||
    bodyMd
      .replace(/<[^>]+>/g, ' ')
      .replace(/[#>*`\[\]\(\)]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 130) + '…';

  const fmLines = [
    '---',
    `title: ${yamlEscape(title)}`,
    `pubDate: ${pubDate}`,
    `description: ${yamlEscape(description)}`,
    'tags:',
    ...tags.map((t) => `  - ${yamlEscape(t)}`),
  ];
  if (thumbnailPath) {
    fmLines.push(`thumbnail: ${thumbnailPath}`);
  }
  fmLines.push('---', '');

  await fs.mkdir(BLOG_DIR, { recursive: true });
  const outFile = path.join(BLOG_DIR, `${slug}.md`);
  await fs.writeFile(outFile, `${fmLines.join('\n')}\n${bodyMd.trim()}\n`, 'utf8');

  return {
    slug,
    outFile,
    title,
    pubDate,
    updatedDate,
    tags,
    thumbnailPath,
    stats,
    blockTypeCounts: ctx.blockTypeCounts,
    unconvertedNotes: ctx.unconvertedNotes,
  };
}

function parseArgs(argv) {
  const args = argv.slice(2);
  if (args.length === 0 || args.includes('--preset')) {
    return { mode: 'preset' };
  }
  const target = args[0];
  let slug = null;
  let date = null;
  let tags = null;
  let description = null;
  for (let i = 1; i < args.length; i++) {
    if (args[i] === '--slug') slug = args[++i];
    else if (args[i] === '--date') date = args[++i];
    else if (args[i] === '--tags') tags = args[++i]?.split(',').map((s) => s.trim()).filter(Boolean);
    else if (args[i] === '--description') description = args[++i];
  }
  let origin = DEFAULT_ORIGIN;
  try {
    if (target.startsWith('http')) origin = new URL(target).origin;
  } catch {
    // ignore
  }
  return { mode: 'single', opt: { id: target, origin, slug, date, tags, description } };
}

async function main() {
  const parsed = parseArgs(process.argv);
  const targets = parsed.mode === 'preset' ? PRESET_PAGES : [parsed.opt];
  const results = [];

  for (const t of targets) {
    console.log(`Importing ${t.slug || t.id}...`);
    const r = await importOnePage(t);
    results.push(r);
    console.log(
      `  -> ${path.relative(REPO_ROOT, r.outFile)} | images: ${r.stats.imageCount} (${(
        r.stats.origBytes /
        1024 /
        1024
      ).toFixed(2)} MB -> ${(r.stats.savedBytes / 1024 / 1024).toFixed(2)} MB)`
    );
    if (r.unconvertedNotes.length) {
      console.log(`  -> Notes (${r.unconvertedNotes.length}):`, r.unconvertedNotes.slice(0, 5));
    }
  }

  const totalOrig = results.reduce((s, r) => s + r.stats.origBytes, 0);
  const totalSaved = results.reduce((s, r) => s + r.stats.savedBytes, 0);
  console.log(
    `\nDone! ${results.length} articles imported. Total images: ${(totalOrig / 1024 / 1024).toFixed(2)} MB -> ${(
      totalSaved /
      1024 /
      1024
    ).toFixed(2)} MB`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
