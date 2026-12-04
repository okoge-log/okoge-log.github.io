#!/usr/bin/env node
/**
 * 漫画 (メディアが「ポプマス」「サイスタ」) と、公式アカウントの漫画投稿 (X のポスト) を日付・本文の目印で紐づける。
 *
 *   npm run sync:manga-x                         X API (要 X_BEARER_TOKEN) で取得して src/data/manga-x-links.json を更新
 *   npm run sync:manga-x -- --dry-run            ファイルを書かず、結果だけ表示
 *   npm run sync:manga-x -- --fixture <file>     API の代わりに JSON ファイルのポストを使う (手元確認・テスト用。トークン不要)
 *   npm run sync:manga-x -- --endpoint search    全期間検索 (/2/tweets/search/all。対応する契約プランが必要) を使う。既定は timeline (直近 3,200 件)
 *   --summary-md <path>                          結果を Markdown で追記出力 (GitHub Actions の PR 本文・Job Summary 用)
 *   --manga <file> / --links <file> / --review <file>   入出力ファイルの差し替え (テスト用)
 *
 * トークンが無く --fixture も無いときは何もせず正常終了する (定期実行がトークン未設定でも失敗しない)。
 * 既に X のリンクがある漫画 (手動入力・アーカイブ URL が X のポスト・対応表に登録済み) は上書きしない。
 * 確信が持てない漫画は設定せず、要確認として src/data/manga-x-links.review.json に出力する。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, parseArgs, readJson } from './lib/notion-import.mjs';
import { appendSummaryFile } from './lib/diff-summary.mjs';
import { createFixtureSource, createXApiSource, XApiError } from './lib/x-posts-source.mjs';
import { MANGA_X_RULES, linkMangaToPosts, pendingRanges } from '../src/lib/manga-x-links.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const PAD_DAYS = 2;

const REASON_LABEL = {
  ambiguous: '候補が複数 / 決め手なし',
  conflict: '同じポストが複数の漫画に当たった',
  'no-post': '該当ポストなし',
  'out-of-coverage': '取得範囲より前',
  'no-date': '日付なし',
  'month-only': '日付が月まで',
  'existing-x': '既に X のリンクあり',
  'existing-link': '対応表に登録済み',
};

const tally = (items) => {
  const out = {};
  for (const i of items) out[i.reason] = (out[i.reason] ?? 0) + 1;
  return out;
};

const fmtTally = (t) => Object.entries(t).map(([k, v]) => `${REASON_LABEL[k] ?? k} ${v}`).join(' / ') || 'なし';

/** JST の暦日 (YYYY-MM-DD) の 0 時を ISO (UTC) にする。days だけずらす */
const jstDayStartIso = (ymd, days = 0) => new Date(Date.parse(`${ymd}T00:00:00+09:00`) + days * DAY_MS).toISOString();

export async function run(argv = process.argv.slice(2), env = process.env, log = console.log) {
  const args = parseArgs(argv);
  const dryRun = args.flag('--dry-run');
  const fixture = args.option('--fixture', '');
  const endpoint = args.option('--endpoint', 'timeline');
  const summaryMd = args.option('--summary-md', '');
  const mangaFile = args.option('--manga', path.join(DATA_DIR, 'manga.json'));
  const linksFile = args.option('--links', path.join(DATA_DIR, 'manga-x-links.json'));
  const reviewFile = args.option('--review', path.join(DATA_DIR, 'manga-x-links.review.json'));
  const token = (env.X_BEARER_TOKEN ?? '').trim();

  if (!['timeline', 'search'].includes(endpoint)) throw new Error(`--endpoint は timeline か search です: ${endpoint}`);
  if (!fixture && !token) {
    const msg = 'X_BEARER_TOKEN が未設定のため、漫画と X ポストの紐づけをスキップしました (--fixture <file> で手元確認もできます)。';
    log(msg);
    if (summaryMd) await appendSummaryFile(summaryMd, `### 漫画 × X ポストの紐づけ\n- ${msg}`);
    return { skipped: true };
  }

  const manga = await readJson(mangaFile, []);
  const current = await readJson(linksFile, { updatedAt: '', links: {} });
  const existing = current.links ?? {};
  const existingIds = new Set(Object.keys(existing));

  const ranges = pendingRanges(manga, existingIds);
  const source = fixture ? createFixtureSource(fixture) : createXApiSource({ bearerToken: token, endpoint });
  log(`取得元: ${source.name}`);

  const posts = [];
  const coverageFrom = {};
  const now = Date.now();
  for (const rule of MANGA_X_RULES) {
    const range = ranges[rule.username];
    if (!range) {
      log(`@${rule.username}: 紐づけ待ちの漫画がないため取得しません`);
      continue;
    }
    const startTime = jstDayStartIso(range.from, -PAD_DAYS);
    // X API は end_time が現在より 10 秒以上前であることを要求する
    const endTime = new Date(Math.min(Date.parse(jstDayStartIso(range.to, PAD_DAYS + 1)), now - 60_000)).toISOString();
    const got = await source.fetchPosts({ username: rule.username, startTime, endTime, marker: rule.marker });
    log(`@${rule.username}: ${range.count} 件の漫画 (${range.from}〜${range.to}) に対し ${got.posts.length} 件のポストを取得`);
    posts.push(...got.posts);
    if (got.coverageFrom) coverageFrom[rule.username] = new Date(Date.parse(got.coverageFrom) + 9 * 3600 * 1000).toISOString().slice(0, 10);
  }

  const result = linkMangaToPosts(manga, posts, { coverageFrom, existingLinkIds: existingIds });
  const added = Object.keys(result.links);
  const mergedLinks = { ...existing };
  for (const id of added.sort()) mergedLinks[id] = result.links[id];
  const sortedLinks = Object.fromEntries(Object.entries(mergedLinks).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

  const review = [...result.review, ...result.notFound.filter((n) => n.reason === 'out-of-coverage' || n.reason === 'no-post'), ...result.skipped.filter((s) => s.reason === 'no-date' || s.reason === 'month-only')];
  const reviewDoc = {
    note: '自動紐づけで X のポストを設定できなかった漫画の一覧です (src/data/manga-x-links.json に反映されていないもの)。誤った紐づけを避けるため、確信が持てないものは設定していません。',
    counts: tally(review),
    items: review,
  };

  const linksChanged = added.length > 0;
  const nextLinks = linksChanged ? { updatedAt: new Date().toISOString(), links: sortedLinks } : current;
  const prevReview = await readJson(reviewFile, null);
  const reviewChanged = JSON.stringify(prevReview) !== JSON.stringify(reviewDoc);

  const methodCounts = {};
  for (const id of added) methodCounts[result.links[id].method] = (methodCounts[result.links[id].method] ?? 0) + 1;
  const lines = [
    '### 漫画 × X ポストの紐づけ',
    `- 取得元: \`${source.name}\``,
    `- 新規に紐づけ: **${added.length} 件**${added.length ? ` (${Object.entries(methodCounts).map(([k, v]) => `${k} ${v}`).join(' / ')})` : ''}`,
    `- 要確認 (設定せず): ${result.review.length} 件 (${fmtTally(tally(result.review))})`,
    `- 該当なし: ${result.notFound.length} 件 (${fmtTally(tally(result.notFound))})`,
    `- 対象外: ${result.skipped.length} 件 (${fmtTally(tally(result.skipped))})`,
    `- 対応表の合計: ${Object.keys(sortedLinks).length} 件`,
  ];
  if (added.length) {
    lines.push('', '#### 追加した紐づけ');
    for (const id of added) {
      const m = manga.find((x) => x.id === id);
      lines.push(`- ${m?.name ?? id} (${m?.date ?? ''}) → ${result.links[id].url} [${result.links[id].method}]`);
    }
  }
  if (result.review.length) {
    lines.push('', '#### 要確認 (自動では設定していません)');
    for (const r of result.review) lines.push(`- ${r.name} (${r.date}): ${REASON_LABEL[r.reason]}${r.candidates?.length ? ` — 候補: ${r.candidates.join(' , ')}` : ''}`);
  }
  for (const l of lines) log(l);

  if (dryRun) {
    log('(--dry-run のためファイルは書き換えていません)');
  } else {
    if (linksChanged) await fs.writeFile(linksFile, `${JSON.stringify(nextLinks, null, 2)}\n`);
    if (reviewChanged) await fs.writeFile(reviewFile, `${JSON.stringify(reviewDoc, null, 2)}\n`);
  }
  if (summaryMd) await appendSummaryFile(summaryMd, lines.join('\n'));
  return { skipped: false, added: added.length, review: result.review.length, links: result.links, reviewDoc };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run().catch((e) => {
    console.error(e instanceof XApiError ? `X API エラー: ${e.message}` : e);
    process.exit(1);
  });
}
