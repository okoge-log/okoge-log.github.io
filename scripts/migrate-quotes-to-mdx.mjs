#!/usr/bin/env node
/**
 * 公開中の語録 (quotes.json + quotes-body/*.html) を Tina 用 MDX に変換する。
 *
 * 出力は src/content/quotes/<id>.mdx 。既定は draft: true で、公開ページは従来の HTML のまま。
 * --publish で draft: false にし、同じ id の公開ページ本文を MDX にする。
 * 既存 MDX・quotes.json・HTML は上書きしない (--force は今回の出力先 <id>.mdx だけ)。
 *
 *   node scripts/migrate-quotes-to-mdx.mjs
 *   node scripts/migrate-quotes-to-mdx.mjs --dry-run
 *   node scripts/migrate-quotes-to-mdx.mjs --publish --force
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const VOID = new Set(['br', 'img', 'hr', 'wbr', 'source', 'meta', 'link', 'input']);
const COLOR_SPANS = new Set([
  'nb-red',
  'nb-pink',
  'nb-gray',
  'nb-blue',
  'nb-brown',
  'nb-orange',
  'nb-purple',
  'nb-teal',
]);

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
};

export function createStats() {
  return {
    figures: 0,
    imageRows: 0,
    extCards: 0,
    archiveCards: 0,
    details: 0,
    tables: 0,
    codeBlocks: 0,
    callouts: 0,
    colorSpans: 0,
    eqSpans: 0,
    youtubeEmbeds: 0,
    xEmbeds: 0,
    videoFiles: 0,
    imageWidthsDropped: 0,
    columnsFlattened: 0,
    lists: 0,
    unknown: {},
  };
}

function decodeEntity(body) {
  if (body[0] === '#') {
    const hex = body[1] === 'x' || body[1] === 'X';
    const cp = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
    if (!Number.isFinite(cp)) return `&${body};`;
    try {
      return String.fromCodePoint(cp);
    } catch {
      return `&${body};`;
    }
  }
  return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, body) ? NAMED_ENTITIES[body] : `&${body};`;
}

function decodeAttr(value) {
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (_, body) => decodeEntity(body));
}

function parseAttrs(source) {
  const attrs = {};
  const re = /([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  for (const match of source.matchAll(re)) {
    const raw = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[match[1].toLowerCase()] = decodeAttr(raw);
  }
  return attrs;
}

function element(tag, attrs = {}) {
  return { type: 'el', tag, attrs, children: [] };
}

function pushText(parent, text) {
  if (!text) return;
  const kids = parent.children;
  const last = kids[kids.length - 1];
  if (last?.type === 'text') last.text += text;
  else kids.push({ type: 'text', text });
}

/** 取り込み HTML は整形式なので、依存を足さず断片を木にする。 */
export function parseQuoteHtml(html) {
  const root = element('root');
  const stack = [root];
  let i = 0;
  while (i < html.length) {
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      if (end < 0) throw new Error('コメントが閉じていません');
      i = end + 3;
      continue;
    }
    if (html[i] === '<') {
      if (html[i + 1] === '/') {
        const match = /^<\/([a-zA-Z0-9]+)\s*>/.exec(html.slice(i));
        if (!match) throw new Error(`閉じタグを読めません: ${html.slice(i, i + 40)}`);
        const tag = match[1].toLowerCase();
        const top = stack.pop();
        if (!top || top.tag !== tag) {
          throw new Error(`タグの対応が崩れています: </${tag}> / <${top?.tag}>`);
        }
        i += match[0].length;
        continue;
      }
      const match = /^<([a-zA-Z0-9]+)([^>]*?)>/.exec(html.slice(i));
      if (!match) throw new Error(`タグを読めません: ${html.slice(i, i + 40)}`);
      const tag = match[1].toLowerCase();
      let attrSrc = match[2].trim();
      let self = false;
      if (attrSrc.endsWith('/')) {
        self = true;
        attrSrc = attrSrc.slice(0, -1).trim();
      }
      const node = element(tag, parseAttrs(attrSrc));
      stack[stack.length - 1].children.push(node);
      if (!self && !VOID.has(tag)) stack.push(node);
      i += match[0].length;
      continue;
    }
    if (html[i] === '&') {
      const match = /^&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/.exec(html.slice(i));
      if (match) {
        pushText(stack[stack.length - 1], decodeEntity(match[1]));
        i += match[0].length;
        continue;
      }
    }
    const next = html.slice(i).search(/[<&]/);
    const end = next < 0 ? html.length : i + next;
    pushText(stack[stack.length - 1], html.slice(i, end));
    i = end;
  }
  if (stack.length !== 1) {
    throw new Error(`タグが閉じていません: ${stack.map((node) => node.tag).join(' > ')}`);
  }
  return root;
}

function hasClass(node, name) {
  return (node.attrs?.class || '').split(/\s+/).includes(name);
}

function classList(node) {
  return (node.attrs?.class || '').split(/\s+/).filter(Boolean);
}

function findDesc(node, pred) {
  for (const child of node.children || []) {
    if (child.type !== 'el') continue;
    if (pred(child)) return child;
    const inner = findDesc(child, pred);
    if (inner) return inner;
  }
  return null;
}

function plainText(node, { br = '\n', links = 'paren' } = {}) {
  if (!node) return '';
  if (node.type === 'text') return node.text;
  if (node.tag === 'br') return br;
  let out = '';
  for (const child of node.children || []) {
    if (child.type === 'el' && child.tag === 'a' && links === 'paren') {
      const label = plainText(child, { br, links: 'none' }).trim();
      const href = child.attrs.href || '';
      if (href && !label.includes(href)) out += label ? `${label} (${href})` : href;
      else out += label;
    } else {
      out += plainText(child, { br, links });
    }
  }
  return out;
}

function captionOf(figure) {
  const cap = findDesc(figure, (node) => node.tag === 'figcaption');
  if (!cap) return '';
  const lines = plainText(cap, { br: '\n', links: 'paren' })
    .split('\n')
    .map((line) => line.replace(/^[ \t]+|[ \t]+$/g, ''));
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines.join('\n');
}

function readFigure(figure) {
  const img = findDesc(figure, (node) => node.tag === 'img');
  if (!img?.attrs.src) return null;
  return {
    src: img.attrs.src,
    alt: (img.attrs.alt || '').trim(),
    caption: captionOf(figure),
    widthDropped: (img.attrs.style || '').includes('max-width'),
  };
}

function noteWidth(fig, stats) {
  if (fig?.widthDropped) stats.imageWidthsDropped += 1;
}

function escapeMd(value) {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/([*_`[\]])/g, '\\$1')
    .replace(/[{}]/g, '\\$&')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function finishParagraph(value) {
  if (!value) return '';
  const lines = value.split('\n');
  while (lines.length && lines[0].replace(/[ \t]/g, '') === '') lines.shift();
  while (lines.length && lines[lines.length - 1].replace(/[ \t]/g, '') === '') lines.pop();
  if (!lines.length) return '';
  lines[0] = lines[0].replace(/^[ \t]+/, '');
  for (let i = 0; i < lines.length - 1; i += 1) {
    lines[i] = `${lines[i].replace(/[ \t]+$/, '')}  `;
  }
  lines[lines.length - 1] = lines[lines.length - 1].replace(/[ \t]+$/, '');
  if (!lines.join('').replace(/[ \t]/g, '')) return '';
  return lines.join('\n');
}

function wrapMark(marker, inner) {
  if (!inner) return '';
  return inner
    .split('\n')
    .map((line) => {
      const trail = line.match(/[ \t]*$/)[0];
      const trimmed = line.slice(0, line.length - trail.length);
      const lead = trimmed.match(/^[ \t]*/)[0];
      const core = trimmed.slice(lead.length);
      if (!core) return line;
      return `${lead}${marker}${core}${marker}${trail}`;
    })
    .join('\n');
}

function jsxString(value) {
  return `{${JSON.stringify(value)}}`;
}

function figureTag(fig) {
  const attrs = [`src=${jsxString(fig.src)}`];
  if (fig.alt) attrs.push(`alt=${jsxString(fig.alt)}`);
  if (fig.caption) attrs.push(`caption=${jsxString(fig.caption)}`);
  if (attrs.length === 1) return `<Figure ${attrs[0]} />`;
  return `<Figure\n  ${attrs.join('\n  ')}\n/>`;
}

function imageRow(figs) {
  const items = figs.map((fig) => {
    const parts = [`src: ${JSON.stringify(fig.src)}`];
    if (fig.alt) parts.push(`alt: ${JSON.stringify(fig.alt)}`);
    if (fig.caption) parts.push(`caption: ${JSON.stringify(fig.caption)}`);
    return `{ ${parts.join(', ')} }`;
  });
  return `<ImageRow\n  images={[\n    ${items.join(',\n    ')}\n  ]}\n/>`;
}

function extCard(props) {
  const lines = ['<ExtLinkCard', `  href=${jsxString(props.href)}`, `  title=${jsxString(props.title)}`];
  if (props.description) lines.push(`  description=${jsxString(props.description)}`);
  if (props.caption) lines.push(`  caption=${jsxString(props.caption)}`);
  if (props.image) lines.push(`  image=${jsxString(props.image)}`);
  if (props.x) lines.push('  x={true}');
  lines.push('/>');
  return lines.join('\n');
}

function archiveCard(props) {
  const lines = ['<ArchiveLinkCard', `  kind=${jsxString(props.kind)}`, `  id=${jsxString(props.id)}`];
  if (props.title) lines.push(`  title=${jsxString(props.title)}`);
  if (props.meta) lines.push(`  meta=${jsxString(props.meta)}`);
  if (props.image) lines.push(`  image=${jsxString(props.image)}`);
  lines.push('/>');
  return lines.join('\n');
}

function bumpUnknown(stats, key) {
  stats.unknown[key] = (stats.unknown[key] || 0) + 1;
}

/** 色 span の中に改行を残すと MDX が段落の途中でタグを閉じられず失敗する */
function colorSpans(color, inner) {
  const parts = inner.split(/\n[ \t]*\n/).map((part) => (
    part.replace(/[ \t]*\n[ \t]*/g, ' ').replace(/[ \t]{2,}/g, ' ').trim()
  )).filter(Boolean);
  if (!parts.length) return '';
  return parts.map((part) => `<span class="${color}">${part}</span>`).join('\n\n');
}

function renderInline(node, stats) {
  let out = '';
  for (const child of node.children || []) {
    if (child.type === 'text') out += escapeMd(child.text);
    else out += renderInlineElement(child, stats);
  }
  return out;
}

function renderInlineElement(node, stats) {
  const tag = node.tag;
  if (tag === 'br') return '  \n';
  if (tag === 'strong' || tag === 'b') return wrapMark('**', renderInline(node, stats));
  if (tag === 'em' || tag === 'i') return wrapMark('*', renderInline(node, stats));
  if (tag === 's' || tag === 'del' || tag === 'strike') return wrapMark('~~', renderInline(node, stats));
  if (tag === 'code') {
    const text = plainText(node, { br: ' ', links: 'none' }).replace(/\s+/g, ' ').trim();
    if (!text) return '';
    const fence = text.includes('`') ? '``' : '`';
    return `${fence}${text}${fence}`;
  }
  if (tag === 'span') {
    const classes = classList(node);
    const color = classes.find((name) => COLOR_SPANS.has(name));
    if (classes.includes('nb-eq')) stats.eqSpans += 1;
    else if (color) stats.colorSpans += 1;
    else if (classes.length) bumpUnknown(stats, `span.${classes.join('.')}`);
    const inner = renderInline(node, stats);
    return color ? colorSpans(color, inner) : inner;
  }
  if (tag === 'a') {
    if (hasClass(node, 'nb-card')) {
      bumpUnknown(stats, 'a.nb-card-inline');
      return escapeMd(plainText(node, { br: ' ', links: 'paren' }));
    }
    const href = node.attrs.href || '';
    const text = renderInline(node, stats).replace(/[ \t]*\n/g, ' ').replace(/[ \t]+/g, ' ').trim();
    if (!/^(https?:|mailto:|tel:|\/)/i.test(href)) {
      const label = text || 'リンク';
      return href ? `${label} (${escapeMd(href)})` : label;
    }
    const dest = href.includes(')') || /\s/.test(href) ? `<${href}>` : href;
    return `[${text || href}](${dest})`;
  }
  bumpUnknown(stats, tag);
  return renderInline(node, stats);
}

function isInline(node) {
  if (node.type === 'text') return true;
  const tag = node.tag;
  if (tag === 'a' && hasClass(node, 'nb-card')) return false;
  return ['br', 'strong', 'b', 'em', 'i', 's', 'del', 'strike', 'span', 'a', 'code'].includes(tag);
}

function blocksFrom(nodes, stats) {
  const out = [];
  let inlineBuf = [];
  const flush = () => {
    if (!inlineBuf.length) return;
    const para = finishParagraph(inlineBuf.map((node) => (
      node.type === 'text' ? escapeMd(node.text) : renderInlineElement(node, stats)
    )).join(''));
    inlineBuf = [];
    if (para) out.push(para);
  };
  for (const node of nodes) {
    if (node.type === 'text') {
      if (!node.text.trim()) continue;
      inlineBuf.push(node);
      continue;
    }
    if (isInline(node)) {
      inlineBuf.push(node);
      continue;
    }
    flush();
    out.push(...convertElement(node, stats));
  }
  flush();
  return out;
}

function parseArchivePath(href) {
  const path = href.replace(/^[a-z]+:\/\/[^/]+/i, '').split(/[?#]/)[0] || '';
  const match = path.match(/(?:^|\/)(quotes|stories|series)\/([^/]+)\/?$/);
  if (!match) return null;
  const kind = match[1] === 'quotes' ? 'quote' : match[1] === 'stories' ? 'story' : 'series';
  try {
    return { kind, id: decodeURIComponent(match[2]) };
  } catch {
    return { kind, id: match[2] };
  }
}

function collapsedText(node) {
  return plainText(node, { br: ' ', links: 'none' }).replace(/\s+/g, ' ').trim();
}

function textByClass(node, className) {
  const found = findDesc(node, (child) => hasClass(child, className));
  return found ? collapsedText(found) : '';
}

function splitLegacyCaption(urlLabel) {
  const raw = (urlLabel || '').trim();
  const match = raw.match(/^(.*?)\s+\/\s+https?:\/\/\S+$/i);
  return match ? match[1].trim() : '';
}

function isXHost(href) {
  try {
    const host = new URL(href).hostname.replace(/^www\./i, '');
    return host === 'x.com' || host === 'twitter.com' || host.endsWith('.twitter.com');
  } catch {
    return false;
  }
}

/** ステータス URL だけ埋め込みにする。検索やプロフィールはカードのまま。 */
function xStatusUrl(href) {
  try {
    const url = new URL(href);
    const host = url.hostname.replace(/^www\./i, '');
    if (host !== 'x.com' && host !== 'twitter.com' && !host.endsWith('.twitter.com')) return '';
    const match = url.pathname.match(/^\/([A-Za-z0-9_]+)\/status\/(\d+)/);
    if (!match) return '';
    return `https://x.com/${match[1]}/status/${match[2]}`;
  } catch {
    return '';
  }
}

function xPostTag(url) {
  return `<XPost url={${JSON.stringify(url)}} />`;
}

function youtubeTag(props) {
  const lines = ['<YouTube', `  href={${JSON.stringify(props.href)}}`];
  if (props.title) lines.push(`  title={${JSON.stringify(props.title)}}`);
  if (props.caption) lines.push(`  caption={${JSON.stringify(props.caption)}}`);
  lines.push('/>');
  return lines.join('\n');
}

function youtubeWatch(embedSrc, fallbackHref) {
  if (fallbackHref && /youtube\.com|youtu\.be/i.test(fallbackHref)) return fallbackHref;
  const match = (embedSrc || '').match(/youtube(?:-nocookie)?\.com\/embed\/([^?&#/]+)/i);
  if (!match) return fallbackHref || embedSrc || '';
  const start = (embedSrc || '').match(/[?&]start=(\d+)/);
  const t = start ? `&t=${start[1]}s` : '';
  return `https://www.youtube.com/watch?v=${match[1]}${t}`;
}

function columnFigures(col) {
  const elements = (col.children || []).filter((node) => node.type === 'el');
  if (!elements.length) return null;
  const figs = [];
  for (const node of elements) {
    if (node.tag !== 'figure' || hasClass(node, 'nb-video')) return null;
    if (findDesc(node, (child) => child.tag === 'video')) return null;
    const fig = readFigure(node);
    if (!fig) return null;
    figs.push(fig);
  }
  return figs;
}

function convertCols(node, stats) {
  const cols = (node.children || []).filter((child) => child.type === 'el' && hasClass(child, 'nb-col'));
  const figCols = cols.map(columnFigures);
  if (cols.length >= 2 && figCols.every(Boolean)) {
    const max = Math.max(...figCols.map((col) => col.length));
    const out = [];
    for (let i = 0; i < max; i += 1) {
      const pair = figCols.map((col) => col[i]).filter(Boolean);
      for (const fig of pair) noteWidth(fig, stats);
      if (pair.length >= 2) {
        stats.imageRows += 1;
        out.push(imageRow(pair));
      } else if (pair[0]) {
        stats.figures += 1;
        out.push(figureTag(pair[0]));
      }
    }
    return out;
  }
  stats.columnsFlattened += 1;
  const source = cols.length ? cols.flatMap((col) => col.children || []) : node.children || [];
  return blocksFrom(source, stats);
}

function calloutColor(node) {
  const name = classList(node).find((item) => item.startsWith('nb-bg-'));
  return name ? name.slice('nb-bg-'.length) : 'gray';
}

function convertCallout(node, stats) {
  stats.callouts += 1;
  const inner = blocksFrom(node.children || [], stats).join('\n\n');
  if (!inner.trim()) return [];
  const color = calloutColor(node);
  return [`<Callout background={${JSON.stringify(color)}} border={${JSON.stringify(color)}}>\n\n${inner}\n\n</Callout>`];
}

function convertList(node, stats, ordered) {
  stats.lists += 1;
  const items = (node.children || []).filter((child) => child.type === 'el' && child.tag === 'li');
  const lines = [];
  items.forEach((item, index) => {
    const marker = ordered ? `${index + 1}. ` : '- ';
    const inner = blocksFrom(item.children || [], stats);
    if (!inner.length) {
      lines.push(marker.trimEnd());
      return;
    }
    inner.forEach((block, blockIndex) => {
      const blockLines = block.split('\n');
      if (blockIndex === 0) {
        lines.push(marker + blockLines[0]);
        for (const rest of blockLines.slice(1)) lines.push(`  ${rest}`);
      } else {
        lines.push('');
        for (const line of blockLines) lines.push(`  ${line}`);
      }
    });
  });
  return lines.length ? [lines.join('\n')] : [];
}

function convertTable(node, stats) {
  stats.tables += 1;
  const rows = [];
  const walk = (current) => {
    if (current.type !== 'el') return;
    if (current.tag === 'tr') {
      const cells = (current.children || []).filter(
        (child) => child.type === 'el' && (child.tag === 'td' || child.tag === 'th'),
      );
      rows.push({
        header: cells.some((cell) => cell.tag === 'th'),
        cells: cells.map((cell) => collapsedText(cell).replace(/\|/g, '\\|')),
      });
      return;
    }
    for (const child of current.children || []) walk(child);
  };
  walk(node);
  if (!rows.length) return [];
  const head = rows[0].header ? rows[0].cells : rows[0].cells;
  const body = rows[0].header ? rows.slice(1) : rows.slice(1);
  const width = Math.max(head.length, ...body.map((row) => row.cells.length), 1);
  const pad = (cells) => Array.from({ length: width }, (_, index) => cells[index] || ' ');
  const line = (cells) => `| ${pad(cells).join(' | ')} |`;
  const sep = `| ${Array.from({ length: width }, () => '---').join(' | ')} |`;
  return [[line(head), sep, ...body.map((row) => line(row.cells))].join('\n')];
}

function convertPre(node, stats) {
  stats.codeBlocks += 1;
  const code = (node.children || []).find((child) => child.type === 'el' && child.tag === 'code') || node;
  const lang = code.attrs?.['data-lang'] || node.attrs?.['data-lang'] || '';
  const text = plainText(code, { br: '\n', links: 'none' }).replace(/^\n/, '').replace(/\n$/, '');
  let fence = '```';
  while (text.includes(fence)) fence += '`';
  return [`${fence}${lang}\n${text}\n${fence}`];
}

function convertDetails(node, stats) {
  stats.details += 1;
  const summaryEl = (node.children || []).find((child) => child.type === 'el' && child.tag === 'summary');
  const summary = summaryEl ? collapsedText(summaryEl) : '詳細';
  const rest = (node.children || []).filter((child) => child !== summaryEl);
  const inner = blocksFrom(rest, stats);
  const body = inner.length ? `\n${inner.join('\n\n')}\n` : '\n';
  return [`<Details summary={${JSON.stringify(summary || '詳細')}}>${body}</Details>`];
}

function convertYoutube(node, stats) {
  stats.youtubeEmbeds += 1;
  const iframe = findDesc(node, (child) => child.tag === 'iframe');
  const link = findDesc(node, (child) => child.tag === 'a' && child.attrs.href);
  const href = youtubeWatch(iframe?.attrs.src || '', link?.attrs.href || '');
  const fromLink = collapsedText(link).replace(/^YouTube で見る:\s*/, '');
  const title = (iframe?.attrs.title || fromLink || 'YouTube').trim();
  const caption = captionOf(node);
  return [youtubeTag({ href, title, caption })];
}

function convertLocalVideo(node, stats) {
  stats.videoFiles += 1;
  const video = findDesc(node, (child) => child.tag === 'video');
  if ((video?.attrs.style || '').includes('max-width')) stats.imageWidthsDropped += 1;
  const src = video?.attrs.src || '';
  const label = (video?.attrs['aria-label'] || '').trim() || '動画';
  const caption = captionOf(node);
  const blocks = [`[${escapeMd(label)}](${src})`];
  const captionPara = finishParagraph(escapeMd(caption));
  if (captionPara && captionPara.replace(/\s+/g, ' ') !== label) blocks.push(captionPara);
  return blocks;
}

function convertFigure(node, stats) {
  const fig = readFigure(node);
  if (!fig) {
    bumpUnknown(stats, 'figure');
    return blocksFrom(node.children || [], stats);
  }
  stats.figures += 1;
  noteWidth(fig, stats);
  return [figureTag(fig)];
}

function convertCard(node, stats) {
  const href = node.attrs.href || '';
  const title = textByClass(node, 'nb-card-title') || href || 'リンク';
  const description = textByClass(node, 'nb-card-desc');
  const caption = splitLegacyCaption(textByClass(node, 'nb-card-url'));
  const image = findDesc(node, (child) => child.tag === 'img')?.attrs.src || '';
  const status = xStatusUrl(href);
  if (status) {
    stats.xEmbeds += 1;
    const blocks = [xPostTag(status)];
    const note = finishParagraph(escapeMd(caption));
    if (note) blocks.push(note);
    return blocks;
  }
  const archive = parseArchivePath(href);
  if (archive && !hasClass(node, 'nb-card-x')) {
    stats.archiveCards += 1;
    return [archiveCard({
      kind: archive.kind,
      id: archive.id,
      title,
      meta: description || caption,
      image,
    })];
  }
  stats.extCards += 1;
  return [extCard({
    href,
    title,
    description,
    caption,
    image,
    x: hasClass(node, 'nb-card-x') || isXHost(href),
  })];
}

function convertElement(node, stats) {
  const tag = node.tag;
  if (tag === 'p') {
    const para = finishParagraph(renderInline(node, stats));
    return para ? [para] : [];
  }
  if (/^h[1-6]$/.test(tag)) {
    const text = finishParagraph(renderInline(node, stats)).replace(/\s*\n\s*/g, ' ').trim();
    return text ? [`${'#'.repeat(Number(tag[1]))} ${text}`] : [];
  }
  if (tag === 'hr') return ['---'];
  if (tag === 'ul') return convertList(node, stats, false);
  if (tag === 'ol') return convertList(node, stats, true);
  if (tag === 'pre') return convertPre(node, stats);
  if (tag === 'table') return convertTable(node, stats);
  if (tag === 'details') return convertDetails(node, stats);
  if (tag === 'div' && hasClass(node, 'nb-cols')) return convertCols(node, stats);
  if (tag === 'div' && hasClass(node, 'nb-callout')) return convertCallout(node, stats);
  if (
    tag === 'div'
    && ['nb-callout-body', 'nb-col', 'nb-linklist', 'nb-video-frame', 'nb-table-wrap'].some((name) => hasClass(node, name))
  ) {
    return blocksFrom(node.children || [], stats);
  }
  if (tag === 'figure' && hasClass(node, 'nb-video')) return convertYoutube(node, stats);
  if (tag === 'figure' && findDesc(node, (child) => child.tag === 'video')) return convertLocalVideo(node, stats);
  if (tag === 'figure') return convertFigure(node, stats);
  if (tag === 'a' && hasClass(node, 'nb-card')) return convertCard(node, stats);
  if (tag === 'blockquote') {
    const blocks = blocksFrom(node.children || [], stats);
    return blocks.map(quoteBlock);
  }
  bumpUnknown(stats, tag);
  return blocksFrom(node.children || [], stats);
}

export function htmlToMdxBody(html, stats = createStats()) {
  const root = parseQuoteHtml(html);
  return blocksFrom(root.children, stats).join('\n\n');
}

function yamlStr(value) {
  const text = String(value ?? '');
  if (!text) return '""';
  // 日付・数字・真偽値を素のまま書くと YAML 1.1 が Date や number にする。
  // Tina の文字列欄は索引時に string を前提にしていて、そこで起動が止まる。
  return JSON.stringify(text);
}

function listBlock(key, arr) {
  const items = Array.isArray(arr) ? arr.filter(Boolean) : [];
  if (items.length === 0) return `${key}: []`;
  return `${key}:\n${items.map((item) => `  - ${yamlStr(item)}`).join('\n')}`;
}

export function buildQuoteFrontmatter(entry, opts = {}) {
  const draft = opts.draft !== false;
  const related = Array.isArray(entry.related) ? entry.related : [];
  const links = Array.isArray(entry.links) ? entry.links : [];
  const relatedYaml = related.length === 0
    ? 'related: []'
    : `related:\n${related
      .map((item) => `  - id: ${yamlStr(item.id)}\n    title: ${yamlStr(item.title || '')}`)
      .join('\n')}`;
  const linksYaml = links.length === 0
    ? 'links: []'
    : `links:\n${links
      .map((item) => {
        const lines = [`  - title: ${yamlStr(item.title || '')}`, `    url: ${yamlStr(item.url || '')}`];
        if (item.date) lines.push(`    date: ${yamlStr(item.date)}`);
        return lines.join('\n');
      })
      .join('\n')}`;
  const search = entry.searchText ? `searchText: ${yamlStr(entry.searchText)}\n` : '';
  const notion = entry.notionUrl ? `notionUrl: ${yamlStr(entry.notionUrl)}\n` : '';
  const cover = entry.cover ? `cover: ${yamlStr(entry.cover)}\n` : '';
  const og = entry.ogImage ? `ogImage: ${yamlStr(entry.ogImage)}\n` : '';
  const end = entry.firstAppearanceEnd ? `firstAppearanceEnd: ${yamlStr(entry.firstAppearanceEnd)}\n` : '';
  return `---
title: ${yamlStr(entry.title)}
reading: ${yamlStr(entry.reading || '')}
index: ${yamlStr(entry.index || '')}
${listBlock('categories', entry.categories)}
${listBlock('characters', entry.characters)}
summary: ${yamlStr(entry.summary || '')}
aliases: ${yamlStr(entry.aliases || '')}
source: ${yamlStr(entry.source || '')}
firstAppearance: ${yamlStr(entry.firstAppearance || '')}
${end}addedAt: ${yamlStr(entry.addedAt || '')}
updatedAt: ${yamlStr(entry.updatedAt || entry.addedAt || '')}
${cover}${og}draft: ${draft ? 'true' : 'false'}
${relatedYaml}
${linksYaml}
${search}${notion}---`;
}

export function buildQuoteMdx(entry, html, stats = createStats(), opts = {}) {
  const body = htmlToMdxBody(html, stats);
  return `${buildQuoteFrontmatter(entry, opts)}\n\n${body}\n`;
}

function argValues(name) {
  const values = [];
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === name && args[i + 1]) values.push(args[++i]);
    else if (args[i].startsWith(`${name}=`)) values.push(args[i].slice(name.length + 1));
  }
  return values;
}

function addStats(total, part) {
  for (const [key, value] of Object.entries(part)) {
    if (key === 'unknown') {
      for (const [name, count] of Object.entries(value)) {
        total.unknown[name] = (total.unknown[name] || 0) + count;
      }
    } else {
      total[key] += value;
    }
  }
}

function main() {
  const dryRun = process.argv.includes('--dry-run');
  const force = process.argv.includes('--force');
  const publish = process.argv.includes('--publish');
  const only = new Set(argValues('--id'));
  const quotes = JSON.parse(readFileSync(join(root, 'src/data/quotes.json'), 'utf8'));
  const outDir = join(root, 'src/content/quotes');
  const total = createStats();
  let written = 0;
  let skipped = 0;
  let failed = 0;

  for (const entry of quotes) {
    if (only.size && !only.has(entry.id)) continue;
    const htmlPath = join(root, 'src/data/quotes-body', `${entry.id}.html`);
    const outFile = join(outDir, `${entry.id}.mdx`);
    if (!existsSync(htmlPath)) {
      failed += 1;
      console.error(`本文がありません: ${entry.id}`);
      continue;
    }
    if (existsSync(outFile) && !force) {
      skipped += 1;
      console.log(`skip ${entry.id} (既存)`);
      continue;
    }
    try {
      const html = readFileSync(htmlPath, 'utf8');
      const stats = createStats();
      const mdx = buildQuoteMdx(entry, html, stats, { draft: !publish });
      addStats(total, stats);
      if (!dryRun) {
        mkdirSync(outDir, { recursive: true });
        writeFileSync(outFile, mdx, 'utf8');
      }
      written += 1;
      const unknown = Object.entries(stats.unknown).map(([name, count]) => `${name}:${count}`).join(', ');
      console.log(`${dryRun ? 'dry' : 'write'} ${entry.id}${unknown ? `  unknown ${unknown}` : ''}`);
    } catch (error) {
      failed += 1;
      console.error(`fail ${entry.id}: ${error.message}`);
    }
  }

  console.log('');
  console.log(`${dryRun ? '変換予定' : '書き出し'} ${written} 件 / スキップ ${skipped} 件 / 失敗 ${failed} 件`);
  console.log(publish
    ? 'draft: false（同じ id の公開ページは MDX。JSON と HTML は残す）'
    : 'draft: true（公開 URL は今の HTML。プレビューは /quotes/preview/<id>/）');
  const lines = [
    ['Figure', total.figures],
    ['ImageRow', total.imageRows],
    ['ExtLinkCard', total.extCards],
    ['ArchiveLinkCard', total.archiveCards],
    ['Details', total.details],
    ['表', total.tables],
    ['コード', total.codeBlocks],
    ['箇条書き', total.lists],
    ['引用にした吹き出し', total.callouts],
    ['色を外した文字', total.colorSpans],
    ['nb-eq', total.eqSpans],
    ['YouTube 埋め込み', total.youtubeEmbeds],
    ['X 埋め込み', total.xEmbeds],
    ['動画ファイルをリンク化', total.videoFiles],
    ['落とした画像幅', total.imageWidthsDropped],
    ['縦並びにした段組み', total.columnsFlattened],
  ];
  for (const [label, count] of lines) {
    if (count) console.log(`  ${label}: ${count}`);
  }
  const unknown = Object.entries(total.unknown);
  if (unknown.length) {
    console.log(`  未対応タグ: ${unknown.map(([name, count]) => `${name} ${count}`).join(', ')}`);
  }
  if (failed) process.exitCode = 1;
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invoked) main();
