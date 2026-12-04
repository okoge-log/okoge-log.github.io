import { loadCharactersAtBuild, loadUnitsAtBuild } from './characters';
import { loadSeriesAtBuild, loadStoriesAtBuild } from './stories-bundled';
import { buildTimeline, scopeMatch, timelineStories } from './story-timeline';

/** タイムライン各ページ (全体・キャラ別・ユニット別) が共有するビルド時のデータ読み込み */
export async function loadTimelineSources() {
  const [stories, series, characters, units] = await Promise.all([loadStoriesAtBuild(), loadSeriesAtBuild(), loadCharactersAtBuild(), loadUnitsAtBuild()]);
  const seriesNames = Object.fromEntries(series.map((s) => [s.id, s.name]));
  const visible = timelineStories(stories);
  const countOf = (scope: Parameters<typeof scopeMatch>[0]) => visible.filter((s) => scopeMatch(scope, s).match).length;
  const characterCounts = new Map(characters.map((c) => [c.id, countOf({ kind: 'character', name: c.name })]));
  const unitCounts = new Map(units.map((u) => [u.id, countOf({ kind: 'unit', members: u.members })]));
  return { stories, seriesNames, characters, units, characterCounts, unitCounts, buildTimeline };
}
