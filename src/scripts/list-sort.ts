/**
 * 一覧の並べ替えをストーリーと同じポップアップに載せつつ、
 * 以前の ?sort=new などのトークンと、そのときの比較関数を残す。
 */
import {
  type SortDir,
  type SortKeyDef,
  type SortRule,
  encodeSortParam,
  parseSortToken,
  rulesEqual,
  rulesFromSortParam,
  serializeSortRules,
} from '../lib/notion-sort';
import { createNotionSortPopup } from './notion-sort-popup';
import { $ } from './list-ui';

export interface SortPreset<T> {
  /** 旧 URL の sort 値。新しいルール文字列とは別に受け付ける */
  token: string;
  rules: readonly SortRule[];
  compare: (a: T, b: T) => number;
}

export function applyDir(dir: SortDir, cmp: number): number {
  if (!cmp) return 0;
  return dir === 'desc' ? -cmp : cmp;
}

export function buildNotionSort<T>(opts: {
  keys: readonly SortKeyDef[];
  /** 先頭が、URL に sort が無いときの並び */
  presets: readonly SortPreset<T>[];
  compareRules: (a: T, b: T, rules: readonly SortRule[]) => number;
}) {
  const first = opts.presets[0];
  if (!first) throw new Error('並べ替えの既定がありません');
  const defaultRules = first.rules;
  const defaultSort = serializeSortRules(defaultRules);
  return {
    defaultRules,
    defaultSort,
    sorts: [{ value: defaultSort, compare: first.compare }],
    customSort: {
      parse: (value: string) => {
        const preset = opts.presets.find((p) => p.token === value);
        if (preset) return preset.compare;
        const rules = parseSortToken(value, opts.keys);
        if (!rules) return null;
        if (rulesEqual(rules, defaultRules)) return first.compare;
        const matched = opts.presets.find((p) => rulesEqual(rules, p.rules));
        if (matched) return matched.compare;
        return (a: T, b: T) => opts.compareRules(a, b, rules);
      },
    },
    attach(prefix: string, page: { setSort: (value: string) => void }, resetEl: HTMLElement) {
      const raw = new URLSearchParams(location.search).get('sort');
      const legacy = opts.presets.find((p) => p.token === raw);
      const initialRules = legacy ? legacy.rules.map((r) => ({ ...r })) : rulesFromSortParam(raw, opts.keys, defaultRules);
      const popup = createNotionSortPopup({
        button: $<HTMLButtonElement>(`${prefix}-sort-btn`),
        anchor: $(`${prefix}-sort-wrap`),
        keys: opts.keys,
        defaultRules,
        initialRules,
        onChange: (rules) => {
          page.setSort(encodeSortParam(rules, defaultRules) || defaultSort);
        },
      });
      const encoded = encodeSortParam(initialRules, defaultRules) || defaultSort;
      if (!legacy && encoded !== defaultSort) page.setSort(encoded);
      resetEl.addEventListener('click', () => popup.setRules(defaultRules.map((r) => ({ ...r }))));
    },
  };
}
