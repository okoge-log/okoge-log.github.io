#!/usr/bin/env node
/**
 * ストーリー・シリーズの外部リンクを集計し、到達性を確認する (ビルドとは独立。ネットワークが必要)。
 *   node scripts/check-links.mjs                 ドメイン別の件数だけ表示
 *   node scripts/check-links.mjs --check         ドメインごとに --per-host 件 (既定5) をサンプルして GET で確認
 *   node scripts/check-links.mjs --check --all   全URLを確認 (時間がかかる。同一ホストへは間隔を空ける)
 *   --host <ドメイン> を付けると、そのドメインのURLを全件確認する
 * 結果は標準出力に表示し、--out <file> で JSON 保存できる。
 */
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, parseArgs, readJson } from './lib/notion-import.mjs';
import { mapLimit, sleep } from './lib/notion-public.mjs';
import { buildStoryLinks } from '../src/lib/story-links.ts';

const args = parseArgs();
const stories = await readJson(path.join(DATA_DIR, 'stories.json'), []);
const series = await readJson(path.join(DATA_DIR, 'series.json'), []);
const seriesById = new Map(series.map((s) => [s.id, s]));

const urls = new Map();
const add = (url, from) => {
  if (!/^https?:\/\//.test(url)) return;
  if (!urls.has(url)) urls.set(url, []);
  urls.get(url).push(from);
};
for (const s of stories) {
  const links = buildStoryLinks(
    { categories: s.categories ?? [], sourceId: s.sourceId ?? '', archiveMissing: !!s.archiveMissing, officialUrl: s.officialUrl ?? '', otherUrl: s.otherUrl ?? '', videoId: s.videoId ?? '', videoStart: s.videoStart ?? null, episodeNo: s.episodeNo ?? null, magazineId: s.magazineId ?? '' },
    seriesById.get(s.seriesIds?.[0])?.wikiUrl ?? '',
  );
  for (const l of links) add(l.url, `story:${s.id}`);
}
for (const r of series) for (const u of [r.wikiUrl, r.archiveUrl, r.otherUrl]) add(u, `series:${r.id}`);

const host = (u) => new URL(u).hostname.replace(/^www\./, '');
const byHost = new Map();
for (const u of urls.keys()) {
  const h = host(u);
  if (!byHost.has(h)) byHost.set(h, []);
  byHost.get(h).push(u);
}
console.log(`外部リンク ${urls.size} 件 / ${byHost.size} ドメイン`);
for (const [h, list] of [...byHost].sort((a, b) => b[1].length - a[1].length)) console.log(`  ${String(list.length).padStart(5)}  ${h}`);

if (!args.flag('--check')) process.exit(0);

const perHost = Number(args.option('--per-host', '5'));
const only = args.option('--host', '');
const pool = only ? (byHost.get(only) ?? []) : [...urls.keys()];
const targets = args.flag('--all') || only ? pool : [...byHost.values()].flatMap((l) => l.slice(0, perHost));
console.log(`\n確認対象 ${targets.length} 件`);
const results = [];
await mapLimit(targets, 4, async (url) => {
  let status = 0;
  let error = '';
  try {
    // YouTube は通常ページだと巨大なヘッダで Node の fetch が失敗するため、動画の存在確認は oEmbed で行う
    const probe = host(url) === 'youtube.com' ? `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url.replace(/&t=\d+$/, ''))}` : url;
    const res = await fetch(probe, { redirect: 'follow', signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'okoge-log-link-check/1.0' } });
    status = res.status;
  } catch (e) {
    error = String(e.cause?.code || e.message);
  }
  results.push({ url, host: host(url), status, error, from: urls.get(url).length });
  await sleep(300);
});
const ok = results.filter((r) => r.status >= 200 && r.status < 400);
const ng = results.filter((r) => !(r.status >= 200 && r.status < 400));
console.log(`到達 ${ok.length} / 失敗 ${ng.length}`);
const perHostSummary = {};
for (const r of results) {
  const h = (perHostSummary[r.host] ??= { ok: 0, ng: 0, statuses: {} });
  (r.status >= 200 && r.status < 400 ? (h.ok++, 0) : (h.ng++, 0));
  const k = r.status || r.error;
  h.statuses[k] = (h.statuses[k] ?? 0) + 1;
}
console.log(JSON.stringify(perHostSummary, null, 2));
for (const r of ng.slice(0, 30)) console.log(`NG ${r.status || r.error} ${r.url}`);
const out = args.option('--out', '');
if (out) fs.writeFileSync(out, JSON.stringify({ checkedAt: new Date().toISOString(), results }, null, 2));
