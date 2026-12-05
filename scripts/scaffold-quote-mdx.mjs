#!/usr/bin/env node
/**
 * 既存 quotes.json 1件から Tina 用 MDX のひな形を作る。
 * 本文 HTML の自動変換はしない (Tina リッチテキスト向けに手で書き直す前提)。
 *
 * 使い方:
 *   node scripts/scaffold-quote-mdx.mjs <id>
 *   node scripts/scaffold-quote-mdx.mjs e600fd9d3e5b --force
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const id = process.argv[2];
const force = process.argv.includes('--force');

if (!id || id.startsWith('-')) {
  console.error('使い方: node scripts/scaffold-quote-mdx.mjs <id> [--force]');
  process.exit(1);
}

const quotes = JSON.parse(readFileSync(join(root, 'src/data/quotes.json'), 'utf8'));
const entry = quotes.find((q) => q.id === id);
if (!entry) {
  console.error(`quotes.json に id=${id} がありません`);
  process.exit(1);
}

const outDir = join(root, 'src/content/quotes');
const outFile = join(outDir, `${id}.mdx`);
if (existsSync(outFile) && !force) {
  console.error(`既に存在します: ${outFile} (--force で上書き)`);
  process.exit(1);
}

const yamlStr = (s) => {
  const t = String(s ?? '');
  if (!t) return '""';
  if (/[:#{}[\],&*?|>!%@`]/.test(t) || t.includes('\n') || t.includes('"')) {
    return JSON.stringify(t);
  }
  return t;
};

const listBlock = (key, arr) => {
  const items = Array.isArray(arr) ? arr.filter(Boolean) : [];
  if (items.length === 0) return `${key}: []`;
  return `${key}:\n${items.map((x) => `  - ${yamlStr(x)}`).join('\n')}`;
};

const related = Array.isArray(entry.related) ? entry.related : [];
const relatedStories = Array.isArray(entry.relatedStories) ? entry.relatedStories : [];
const links = Array.isArray(entry.links) ? entry.links : [];

const relatedYaml =
  related.length === 0
    ? 'related: []'
    : `related:\n${related
        .map((r) => `  - id: ${yamlStr(r.id)}\n    title: ${yamlStr(r.title || '')}`)
        .join('\n')}`;

const relatedStoriesYaml =
  relatedStories.length === 0
    ? 'relatedStories: []'
    : `relatedStories:\n${relatedStories
        .map((r) => `  - id: ${yamlStr(r.id)}\n    title: ${yamlStr(r.title || '')}`)
        .join('\n')}`;

const linksYaml =
  links.length === 0
    ? 'links: []'
    : `links:\n${links
        .map((l) => {
          const lines = [`  - title: ${yamlStr(l.title || '')}`, `    url: ${yamlStr(l.url || '')}`];
          if (l.date) lines.push(`    date: ${yamlStr(l.date)}`);
          return lines.join('\n');
        })
        .join('\n')}`;

const fm = `---
title: ${yamlStr(entry.title)}
reading: ${yamlStr(entry.reading || '')}
index: ${yamlStr(entry.index || '')}
${listBlock('categories', entry.categories)}
${listBlock('characters', entry.characters)}
summary: ${yamlStr(entry.summary || '')}
aliases: ${yamlStr(entry.aliases || '')}
source: ${yamlStr(entry.source || '')}
firstAppearance: ${yamlStr(entry.firstAppearance || '')}
${entry.firstAppearanceEnd ? `firstAppearanceEnd: ${yamlStr(entry.firstAppearanceEnd)}\n` : ''}addedAt: ${yamlStr(entry.addedAt || '')}
updatedAt: ${yamlStr(entry.updatedAt || entry.addedAt || '')}
${entry.cover ? `cover: ${yamlStr(entry.cover)}\n` : ''}${entry.ogImage ? `ogImage: ${yamlStr(entry.ogImage)}\n` : ''}draft: true
${relatedYaml}
${relatedStoriesYaml}
${linksYaml}
${entry.notionUrl ? `notionUrl: ${yamlStr(entry.notionUrl)}\n` : ''}---

<!--
  ひな形です。ファイル名 ${entry.id}.mdx = URL /quotes/${entry.id}/ 。
  draft: true のあいだは公開されず、既存の quotes.json + quotes-body が使われます。
  本文を Tina のリッチテキスト向けに書き直し、下書き OFF にすると MDX が優先されます。
  既存 HTML: src/data/quotes-body/${entry.id}.html
-->

`;

mkdirSync(outDir, { recursive: true });
writeFileSync(outFile, fm, 'utf8');
console.log(`wrote ${outFile}`);
console.log('draft: true のままなので公開 URL には出ません。');
console.log(`プレビュー: /quotes/preview/${id}/  （Tina で本文を書いて確認 → 下書き OFF で公開）`);
