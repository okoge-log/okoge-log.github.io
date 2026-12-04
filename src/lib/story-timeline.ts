/**
 * ストーリーの「古い順タイムライン」(履修ページ) 用の純粋関数。
 * 並び順は story-sort.ts (一覧と同じ土台) の古い順を使い、ここでは絞り込み・年ごとの区切り・連番だけを扱う。
 * 依存は story-sort.ts のみ (Node のテストからも読み込める)。
 */
import { type StorySortable, mediaRank, sortStoriesOldest } from './story-sort.ts';

export interface TimelineStory extends StorySortable {
  id: string;
  characters: string[];
  pickupCharacters: string[];
  timelineHidden: boolean;
}

export interface TimelineRow<T extends TimelineStory> {
  story: T;
  /** 古い順の連番 (1 始まり。この絞り込みの中での通し番号) */
  seq: number;
  /** その絞り込みで「中心」のストーリーか (キャラ別=ピックアップ対象 / ユニット別=メンバー全員が登場) */
  core: boolean;
}

export interface TimelineYear<T extends TimelineStory> {
  /** 年 (初出が空のものは '') */
  year: string;
  rows: TimelineRow<T>[];
  /** 年の中の初出メディアごとの件数 (MEDIA_ORDER の並び) */
  mediaCounts: { media: string; count: number }[];
}

/** 範囲: all = 全体 / character = 1キャラ / unit = ユニットのメンバー */
export type TimelineScope = { kind: 'all' } | { kind: 'character'; name: string } | { kind: 'unit'; members: string[] };

/** Notion の「タイムライン非表示」にチェックのあるものを除き、古い順に並べる */
export function timelineStories<T extends TimelineStory>(stories: readonly T[]): T[] {
  return sortStoriesOldest(stories.filter((s) => !s.timelineHidden));
}

/** 絞り込みと「中心」判定。全体では全件が中心 */
export function scopeMatch(scope: TimelineScope, story: TimelineStory): { match: boolean; core: boolean } {
  if (scope.kind === 'character') {
    const match = story.characters.includes(scope.name);
    return { match, core: match && story.pickupCharacters.includes(scope.name) };
  }
  if (scope.kind === 'unit') {
    const hit = scope.members.filter((n) => story.characters.includes(n)).length;
    return { match: hit > 0, core: scope.members.length > 0 && hit === scope.members.length };
  }
  return { match: true, core: true };
}

export function buildTimeline<T extends TimelineStory>(stories: readonly T[], scope: TimelineScope = { kind: 'all' }): TimelineYear<T>[] {
  const rows: TimelineRow<T>[] = [];
  for (const story of timelineStories(stories)) {
    const { match, core } = scopeMatch(scope, story);
    if (match) rows.push({ story, seq: rows.length + 1, core });
  }
  const years: TimelineYear<T>[] = [];
  for (const row of rows) {
    const year = row.story.date.slice(0, 4);
    let last = years[years.length - 1];
    if (!last || last.year !== year) {
      last = { year, rows: [], mediaCounts: [] };
      years.push(last);
    }
    last.rows.push(row);
  }
  for (const y of years) {
    const counts = new Map<string, number>();
    for (const r of y.rows) counts.set(r.story.media, (counts.get(r.story.media) ?? 0) + 1);
    y.mediaCounts = [...counts]
      .map(([media, count]) => ({ media, count }))
      .sort((a, b) => (a.media === '' ? 1 : b.media === '' ? -1 : mediaRank(a.media) - mediaRank(b.media) || (a.media < b.media ? -1 : 1)));
  }
  return years;
}

/** 同じ初出日の先頭行か (日付ラベルを日ごとに 1 回だけ出すため) */
export const isFirstOfDate = <T extends TimelineStory>(rows: readonly TimelineRow<T>[], i: number): boolean =>
  i === 0 || rows[i - 1].story.date !== rows[i].story.date;

/** 共有URL (サイト内パス。base は呼び出し側で withBase する) */
export const timelinePath = (scope: { kind: 'all' } | { kind: 'character'; id: string } | { kind: 'unit'; id: string }): string =>
  scope.kind === 'all' ? '/stories/timeline/' : `/stories/timeline/${scope.kind}/${encodeURIComponent(scope.id)}/`;
