import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  DETAIL_TITLE_H1_CLASS,
  DETAIL_TITLE_ICON_CLASS,
  ENTRY_ICON_PATH,
  PAGE_ICON_AS_PROVIDED,
  PAGE_ICON_COLOR,
  PAGE_ICON_PATH,
  STORY_SUMMARY_ICON_PATH,
  entryIconHtml,
  storyIconKey,
} from '../src/lib/entry-icon.ts';

const stories = JSON.parse(readFileSync(new URL('../src/data/stories.json', import.meta.url), 'utf8'));
const series = JSON.parse(readFileSync(new URL('../src/data/series.json', import.meta.url), 'utf8'));

test('雑誌カテゴリは漫画アイコン、リアルイベントは公演アイコン、それ以外はストーリーアイコン', () => {
  assert.equal(storyIconKey(['雑誌']), 'manga');
  assert.equal(storyIconKey(['リアルイベント']), 'performance');
  assert.equal(storyIconKey(['サイスタ・メインストーリー']), 'story');
  assert.equal(storyIconKey(['アイドルたちの1コマ']), 'story');
  assert.equal(storyIconKey(['Other（その他ストーリー）']), 'story');
  assert.equal(storyIconKey([]), 'story');
});

test('複数カテゴリでもリアルイベント・雑誌を判定する', () => {
  assert.equal(storyIconKey(['SideMemories', 'リアルイベント']), 'performance');
  assert.equal(storyIconKey(['日常での１コマ', '雑誌']), 'manga');
});

test('実データ: 雑誌ストーリーは漫画アイコン、リアルイベントはシリーズ側で公演アイコン', () => {
  const mag = stories.filter((s) => (s.categories || []).includes('雑誌'));
  const evStories = stories.filter((s) => (s.categories || []).includes('リアルイベント'));
  const evSeries = series.filter((s) => (s.categories || []).includes('リアルイベント'));
  assert.ok(mag.length > 0 && evSeries.length > 0);
  assert.equal(evStories.length, 0);
  assert.ok(mag.every((s) => storyIconKey(s.categories) === 'manga'));
  assert.ok(evSeries.every((s) => storyIconKey(s.categories) === 'performance'));
  const others = stories.filter((s) => !(s.categories || []).includes('雑誌'));
  assert.ok(others.every((s) => storyIconKey(s.categories) === 'story'));
});

test('アイコンのSVGは存在し、固定色を持たず currentColor 対応', () => {
  const asProvided = new Set(PAGE_ICON_AS_PROVIDED);
  for (const p of [...Object.values(ENTRY_ICON_PATH), STORY_SUMMARY_ICON_PATH, ...Object.values(PAGE_ICON_PATH)]) {
    const f = new URL(`../public${p}`, import.meta.url);
    assert.ok(existsSync(f), p);
    const svg = readFileSync(f, 'utf8');
    assert.match(svg, /viewBox="0 0 512 512"/);
    if (asProvided.has(p)) continue;
    assert.match(svg, /fill="currentColor"/);
    assert.doesNotMatch(svg, /fill="#|fill:\s*#|rgb\(|style=|<style/i);
  }
  assert.equal(ENTRY_ICON_PATH.performance, '/icons/performance.svg');
  assert.equal(STORY_SUMMARY_ICON_PATH, '/icons/dictionary.svg');
  assert.equal(PAGE_ICON_PATH.series, '/icons/series.svg');
  assert.equal(PAGE_ICON_PATH.music, '/icons/song.svg');
  assert.equal(PAGE_ICON_PATH.album, '/icons/album.svg');
  assert.equal(PAGE_ICON_COLOR, '#78716c');
  assert.match(DETAIL_TITLE_ICON_CLASS, /h-5 w-5/);
  assert.match(DETAIL_TITLE_H1_CLASS, /border-l-4 border-accent-500/);
  assert.ok(!existsSync(new URL('../public/icons/tokyo-dome.svg', import.meta.url)));
});

test('アイコンHTMLは装飾用 (aria-hidden) で、不正な色・パスを無害化する', () => {
  const h = entryIconHtml('/icons/manga.svg', '#7c3aed');
  assert.match(h, /aria-hidden="true"/);
  assert.match(h, /color:#7c3aed/);
  assert.match(h, /mask:url\(&quot;\/icons\/manga\.svg&quot;\)/);
  const bad = entryIconHtml('/x"onload="a.svg', 'red;background:url(x)');
  assert.doesNotMatch(bad, /onload="/);
  assert.match(bad, /color:currentColor/);
});

test('ナビの assignments: ストーリーまとめは辞書アイコン。詳細 h1 は accent バー＋種別アイコン', () => {
  const site = readFileSync(new URL('../src/config/site.ts', import.meta.url), 'utf8');
  assert.match(site, /icon: '\/icons\/dictionary\.svg',\s*href: '\/stories\/'/);
  assert.doesNotMatch(site, /icon: '\/icons\/manga\.svg',\s*href: MANGA_LIST_HREF/);
  const storyDetail = readFileSync(new URL('../src/pages/stories/[id].astro', import.meta.url), 'utf8');
  const seriesDetail = readFileSync(new URL('../src/pages/series/[id].astro', import.meta.url), 'utf8');
  assert.match(storyDetail, /DETAIL_TITLE_H1_CLASS/);
  assert.match(seriesDetail, /DETAIL_TITLE_H1_CLASS/);
});
