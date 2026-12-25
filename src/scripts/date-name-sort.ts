/**
 * カード一覧の並べ替え。ストーリー一覧と同じポップアップ (初出 / タイトル、既定は初出の新しい順)。
 * 空の初出・タイトルは昇順・降順どちらでも末尾。
 */
import { compareNullable, encodeSortParam, isBlank, parseSortToken, rulesFromSortParam, type SortRule } from '../lib/notion-sort';
import { STORY_DEFAULT_SORT, STORY_NOTION_SORT, STORY_SORT_KEYS } from '../lib/story-sort';
import { $ } from './list-ui';
import { createNotionSortPopup } from './notion-sort-popup';

export interface DateNameItem {
  date: string;
  name: string;
}

/** ストーリー一覧と同じ比較。初出は文字列順、タイトルは日本語ロケール。空は方向に関わらず末尾 */
function compareDateName(a: DateNameItem, b: DateNameItem, rules: readonly SortRule[]): number {
  for (const r of rules) {
    const c =
      r.key === 'date'
        ? compareNullable(a.date, b.date, r.dir, isBlank, (x, y) => (x < y ? -1 : x > y ? 1 : 0))
        : r.key === 'name'
          ? compareNullable(a.name, b.name, r.dir, isBlank, (x, y) => x.localeCompare(y, 'ja'))
          : 0;
    if (c !== 0) return c;
  }
  return 0;
}

export function dateNameListSort<T extends DateNameItem>(): {
  initialRules: SortRule[];
  initialSort: string;
  sorts: { value: string; compare: (a: T, b: T) => number }[];
  customSort: { parse: (value: string) => ((a: T, b: T) => number) | null };
} {
  const initialRules = rulesFromSortParam(new URLSearchParams(location.search).get('sort'), STORY_SORT_KEYS, STORY_NOTION_SORT);
  const initialSort = encodeSortParam(initialRules, STORY_NOTION_SORT) || STORY_DEFAULT_SORT;
  return {
    initialRules,
    initialSort,
    sorts: [{ value: STORY_DEFAULT_SORT, compare: (a, b) => compareDateName(a, b, STORY_NOTION_SORT) }],
    customSort: {
      parse: (value) => {
        const rules = parseSortToken(value, STORY_SORT_KEYS);
        if (!rules) return null;
        return (a, b) => compareDateName(a, b, rules);
      },
    },
  };
}

export function mountDateNameSort(
  page: { setSort: (value: string) => void },
  prefix: string,
  initialRules: readonly SortRule[],
  initialSort: string,
): void {
  const sortPopup = createNotionSortPopup({
    button: $<HTMLButtonElement>(`${prefix}-sort-btn`),
    anchor: $(`${prefix}-sort-wrap`),
    keys: STORY_SORT_KEYS,
    allowAdd: false,
    defaultRules: STORY_NOTION_SORT,
    initialRules,
    onChange: (rules) => {
      page.setSort(encodeSortParam(rules, STORY_NOTION_SORT) || STORY_DEFAULT_SORT);
    },
  });
  if (initialSort !== STORY_DEFAULT_SORT) page.setSort(initialSort);
  $(`${prefix}-reset`).addEventListener('click', () => sortPopup.setRules(STORY_NOTION_SORT.map((r) => ({ ...r }))));
}
