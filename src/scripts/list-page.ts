import { normalizeText } from '../lib/kana';
import { sortByParamOrder } from '../lib/param-order';
import { createProgressiveView, type ProgressiveOptions } from '../lib/progressive-view';
import { $, chip, copyCurrentUrl, esc, returnToListTop, scrollSearchAreaAfterReset, toggleSet } from './list-ui';

/**
 * 一覧ページの共通実装 (キーワード検索・単一選択・チップ(複数選択)・トグル・並び順・段階的読み込み・URLクエリ同期)。
 * DB ごとのページは、項目の取り出し方と1件分のHTMLだけを渡す。
 */

export interface SelectFilter<T> {
  param: string;
  el: HTMLSelectElement;
  options: { value: string; label: string }[];
  test: (item: T, value: string) => boolean;
  /** URL に無いときの値 (この値のときは URL に書き出さない) */
  defaultValue?: string;
  /**
   * 選択肢が他の条件 (ブランドなど) で変わるとき。options は URL 検証用の全候補で、画面には visible を通ったものだけ render で描く。
   * visible が null なら全候補。いま選んでいる値が visible に無くなったら解除する
   */
  dynamic?: { visible: () => Set<string> | null; render: (visible: Set<string> | null) => string };
  /** true のあいだは、この欄を URL と条件の要約に出さない (他の欄が空だと意味を持たない補助項目や、他の欄の写しの用) */
  inactive?: (api: StateApi) => boolean;
  /** 条件の要約に出す項目名 (既定は欄のラベル) */
  summaryLabel?: string;
}

/** 状態の読み書き。sync のコールバックや inactive で、他の欄の値を見たり写したりする用 */
export interface StatePatch {
  selects?: Record<string, string>;
  facets?: Record<string, string[]>;
}
export interface StateApi {
  select: (param: string) => string;
  facet: (param: string) => string[];
  /** 値を設定する (単一選択は選べない値を、複数選択は候補に無い値を無視)。描き直しは呼び出し側 */
  set: (patch: StatePatch) => void;
}
/** 追加のキーワード欄 (キーワード検索とは別に、項目ごとの文字列で絞り込む) */
export interface TextFilter<T> {
  param: string;
  el: HTMLInputElement;
  haystack: (item: T) => string;
}
export interface ToggleFilter<T> {
  param: string;
  el: HTMLInputElement;
  test: (item: T) => boolean;
}
export interface ChipFacet<T> {
  param: string;
  el: HTMLElement;
  values: string[];
  /** 項目が持つ値 */
  get: (item: T) => string[];
  /** 'any': いずれかに該当 / 'all': 選択をすべて含む */
  mode?: 'any' | 'all';
  /** チップの中身 (HTML)。既定は値のエスケープ */
  label?: (value: string) => string;
  /** 条件の要約に出す項目名 */
  title?: string;
  /** true のあいだは、この項目を URL と条件の要約に出さない (絞り込み自体は続ける) */
  inactive?: (api: StateApi) => boolean;
  /** 同じ条件を写している別の複数選択 (param)。この項目の件数を数えるときは、写しの絞り込みも外す */
  linked?: string[];
  /** 見出し付きで値を並べるとき (ブランド別のユニットなど)。値は values の部分集合で、ここに無い選択値は解除する */
  groups?: () => { heading?: string; values: string[] }[];
  /** 条件の要約に出す値の表記 (既定は値そのまま)。ID を名前に直す用 */
  summaryText?: (value: string) => string;
  /** チップに足す class (余白の調整など) */
  chipClass?: string;
  /** URL の値を現在の選択肢へ読み替える (旧パラメータの互換) */
  normalize?: (value: string) => string;
}
export interface HiddenFilter<T> {
  param: string;
  test: (item: T, value: string) => boolean;
  /** 条件の説明 (バナーに表示するHTML) */
  describe: (value: string) => string;
}
export interface SortDef<T> {
  value: string;
  compare: (a: T, b: T) => number;
}

export type { ProgressiveOptions };

export interface ListPageOptions<T> {
  items: T[];
  haystack: (item: T) => string;
  renderItem: (item: T) => string;
  /** 並び順ごとの見出し (電池別・種別ごとなど)。返した値が前の項目と変わるところに見出し行を入れる。undefined なら見出しなし */
  groupOf?: (item: T, sort: string) => string | undefined;
  /** 見出し行の HTML。省略時は一覧カード用の li */
  groupHeading?: (group: string) => string;
  searchEl: HTMLInputElement;
  /** 条件の要約に出すキーワード欄の名前 (既定は「キーワード」) */
  searchLabel?: string;
  texts?: TextFilter<T>[];
  sortEl?: HTMLSelectElement;
  sorts: SortDef<T>[];
  /**
   * Notion 風の自由形式ソートなど、sorts に列挙しきれない値を許すとき。
   * parse が比較関数を返せばそれを使い、null なら不正として defaultSort に戻す。
   */
  customSort?: {
    parse: (value: string) => ((a: T, b: T) => number) | null;
  };
  selects?: SelectFilter<T>[];
  toggles?: ToggleFilter<T>[];
  facets?: ChipFacet<T>[];
  hidden?: HiddenFilter<T>[];
  /** URL クエリと適用中条件の表示で、キーワード欄・単一選択・チップの param をこの順に並べる (未指定の param は宣言順のまま後ろ) */
  paramOrder?: readonly string[];
  /**
   * 描き直しの直前に呼ばれ、欄どうしの整合を取る (changed: 利用者が変えた欄の param。URL からの読み込み・リセットは null、外からの一括設定は '*')。
   * 条件の写しの更新などで state を書き換えてよい。
   */
  sync?: (changed: string | null, api: StateApi) => void;
  /** 描き直しのたびに最後に呼ばれる */
  afterRender?: (api: StateApi) => void;
  bannerEl?: HTMLElement;
  /** 適用中の条件 (キーワード・単一選択・チップ) の要約の出力先。折りたたんだ絞り込みでも見せる用 */
  summaryEl?: HTMLElement;
  gridEl: HTMLElement;
  emptyEl: HTMLElement;
  /**
   * 絞り込みと並びのあとに、描画する項目を組み替える。
   * カードのチェンジ前後を1枠に畳むときに使う。件数と続きの読み込みはこの結果を数える。
   */
  present?: (matched: T[]) => T[];
  /** 呼称表など、表示順の組み直し。present と同じく件数はこの戻り値を数える */
  arrange?: (items: T[]) => T[];
  /** 最初は一定件数だけ表示し、末尾が近づいたら続きを追加する (list-ui の progressiveOptions で作る) */
  progressive: ProgressiveOptions;
  copyEl: HTMLButtonElement;
  resetEl: HTMLElement;
  /**
   * この一覧では使わないが、タブを往復しても残したい URL パラメータ。
   * 絞り込みには使わず、描き直しのときに同じ値を書き戻す。
   */
  preserveParams?: readonly string[];
}

export function createListPage<T>(o: ListPageOptions<T>): {
  render: () => void;
  /** 単一選択・複数選択の値を外から一括で設定し、結果の先頭へ戻して描き直す */
  setState: (patch: StatePatch) => void;
  /** 並び順を外から設定して描き直す (Notion 風ポップアップ用) */
  setSort: (value: string) => void;
  api: StateApi;
} {
  const selects = o.selects ?? [];
  const texts = o.texts ?? [];
  const toggles = o.toggles ?? [];
  const facets = o.facets ?? [];
  const hidden = o.hidden ?? [];
  const defaultSort = o.sorts[0].value;

  const resolveCompare = (sort: string): ((a: T, b: T) => number) => {
    const custom = o.customSort?.parse(sort);
    if (custom) return custom;
    return (o.sorts.find((s) => s.value === sort) ?? o.sorts[0]).compare;
  };

  const isKnownSort = (sort: string): boolean => {
    if (o.sorts.some((s) => s.value === sort)) return true;
    return Boolean(o.customSort?.parse(sort));
  };

  const state = {
    q: '',
    sort: defaultSort,
    selects: new Map<string, string>(),
    texts: new Map<string, string>(),
    toggles: new Set<string>(),
    facets: new Map<string, Set<string>>(facets.map((f) => [f.param, new Set<string>()])),
    hidden: new Map<string, string>(),
    preserved: new Map<string, string>(),
  };

  const api: StateApi = {
    select: (param) => state.selects.get(param) ?? '',
    facet: (param) => [...(state.facets.get(param) ?? [])],
    set: (patch) => {
      for (const [param, value] of Object.entries(patch.selects ?? {})) {
        const s = selects.find((x) => x.param === param);
        if (!s || !(s.options.some((op) => op.value === value) || value === (s.defaultValue ?? ''))) continue;
        state.selects.set(param, value);
        s.el.value = value;
      }
      for (const [param, values] of Object.entries(patch.facets ?? {})) {
        const f = facets.find((x) => x.param === param);
        if (f) state.facets.set(param, new Set(values.filter((v) => f.values.includes(v))));
      }
    },
  };
  /** 直近に利用者が変えた欄 (render の sync に渡す)。undefined は欄の変更ではない描き直し */
  let pendingChange: string | null | undefined = null;

  for (const s of selects) {
    if (s.dynamic) continue;
    s.el.insertAdjacentHTML('beforeend', s.options.map((op) => `<option value="${esc(op.value)}">${esc(op.label)}</option>`).join(''));
  }
  const prepared = o.items.map((item) => ({ item, hay: normalizeText(o.haystack(item)) }));

  function readUrl(): void {
    const p = new URLSearchParams(location.search);
    state.q = p.get('q') ?? '';
    o.searchEl.value = state.q;
    const sort = p.get('sort') ?? '';
    state.sort = isKnownSort(sort) ? sort : defaultSort;
    if (o.sortEl) o.sortEl.value = state.sort;
    for (const s of selects) {
      const v = p.get(s.param) ?? s.defaultValue ?? '';
      const ok = s.options.some((op) => op.value === v);
      const value = ok ? v : (s.defaultValue ?? '');
      state.selects.set(s.param, value);
      s.el.value = value;
    }
    for (const t of texts) {
      const v = (p.get(t.param) ?? '').trim();
      state.texts.set(t.param, v);
      t.el.value = v;
    }
    state.toggles = new Set(toggles.filter((t) => p.get(t.param) === '1').map((t) => t.param));
    for (const t of toggles) t.el.checked = state.toggles.has(t.param);
    for (const f of facets) {
      const wanted = (p.get(f.param) ?? '')
        .split(',')
        .map((v) => (f.normalize ? f.normalize(v) : v))
        .filter((v) => f.values.includes(v));
      state.facets.set(f.param, new Set(wanted));
    }
    for (const h of hidden) {
      const v = p.get(h.param);
      if (v) state.hidden.set(h.param, v);
      else state.hidden.delete(h.param);
    }
    state.preserved.clear();
    for (const key of o.preserveParams ?? []) {
      const v = p.get(key);
      if (v) state.preserved.set(key, v);
    }
  }

  const byParamOrder = <U extends { param: string }>(list: U[]): U[] => sortByParamOrder(list, o.paramOrder);

  function buildQuery(): string {
    const p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    const pairs: { param: string; value: string }[] = [];
    for (const s of selects) {
      const v = state.selects.get(s.param);
      if (v && v !== (s.defaultValue ?? '') && !s.inactive?.(api)) pairs.push({ param: s.param, value: v });
    }
    for (const t of texts) {
      const v = state.texts.get(t.param);
      if (v) pairs.push({ param: t.param, value: v });
    }
    const toggleIndex = pairs.length;
    for (const f of facets) {
      const set = state.facets.get(f.param) as Set<string>;
      if (set.size && !f.inactive?.(api)) pairs.push({ param: f.param, value: [...set].join(',') });
    }
    const emit = (list: { param: string; value: string }[]): void => list.forEach(({ param, value }) => p.set(param, value));
    if (o.paramOrder) {
      emit(byParamOrder(pairs));
      for (const k of state.toggles) p.set(k, '1');
    } else {
      emit(pairs.slice(0, toggleIndex));
      for (const k of state.toggles) p.set(k, '1');
      emit(pairs.slice(toggleIndex));
    }
    for (const [k, v] of state.hidden) p.set(k, v);
    for (const [k, v] of state.preserved) if (!p.has(k)) p.set(k, v);
    if (state.sort !== defaultSort) p.set('sort', state.sort);
    return p.toString();
  }

  type Row = (typeof prepared)[number];
  function matches(row: Row, skipFacet: string[] = []): boolean {
    for (const s of selects) {
      const v = state.selects.get(s.param);
      if (v && !s.test(row.item, v)) return false;
    }
    for (const t of toggles) if (state.toggles.has(t.param) && !t.test(row.item)) return false;
    for (const h of hidden) {
      const v = state.hidden.get(h.param);
      if (v && !h.test(row.item, v)) return false;
    }
    for (const f of facets) {
      if (skipFacet.includes(f.param)) continue;
      const sel = state.facets.get(f.param) as Set<string>;
      if (sel.size === 0) continue;
      const have = f.get(row.item);
      const ok = f.mode === 'all' ? [...sel].every((v) => have.includes(v)) : have.some((v) => sel.has(v));
      if (!ok) return false;
    }
    for (const t of texts) {
      const words = normalizeText(state.texts.get(t.param) ?? '').split(/\s+/).filter(Boolean);
      if (words.length === 0) continue;
      const hay = normalizeText(t.haystack(row.item));
      if (!words.every((w) => hay.includes(w))) return false;
    }
    const words = normalizeText(state.q).split(/\s+/).filter(Boolean);
    return words.every((w) => row.hay.includes(w));
  }

  const selectKeys = new Map<string, string>();
  /** 選択肢が他の条件で変わる単一選択を描き直し、選べなくなった値と facet の選択を解除する */
  function syncDynamic(): void {
    for (const s of selects) {
      if (!s.dynamic) continue;
      const visible = s.dynamic.visible();
      const cur = state.selects.get(s.param) ?? '';
      if (cur && visible && !visible.has(cur)) state.selects.set(s.param, '');
      const key = visible ? [...visible].join('\n') : '*';
      if (selectKeys.get(s.param) !== key) {
        selectKeys.set(s.param, key);
        s.el.innerHTML = s.dynamic.render(visible);
      }
      s.el.value = state.selects.get(s.param) ?? '';
    }
    for (const f of facets) {
      if (!f.groups) continue;
      const allowed = new Set(f.groups().flatMap((g) => g.values));
      const sel = state.facets.get(f.param) as Set<string>;
      for (const v of [...sel]) if (!allowed.has(v)) sel.delete(v);
    }
  }

  function renderFacets(): void {
    for (const f of facets) {
      const sel = state.facets.get(f.param) as Set<string>;
      const counts = new Map<string, number>();
      for (const row of prepared) {
        if (!matches(row, [f.param, ...(f.linked ?? [])])) continue;
        for (const v of f.get(row.item)) counts.set(v, (counts.get(v) ?? 0) + 1);
      }
      const chipOf = (v: string): string => {
        const n = counts.get(v) ?? 0;
        const disabled = n === 0 && !sel.has(v);
        const label = f.label ? f.label(v) : esc(v);
        return chip(
          `data-facet="${esc(f.param)}" data-value="${esc(v)}" ${disabled ? 'disabled' : ''}`,
          label,
          sel.has(v),
          `${f.chipClass ?? ''} ${disabled ? 'pointer-events-none opacity-35' : ''}`,
        );
      };
      f.el.innerHTML = f.groups
        ? f
            .groups()
            .map((g) => {
              const chips = g.values.map(chipOf).join('');
              return g.heading
                ? `<div class="w-full" role="group" aria-label="${esc(g.heading)}"><p class="mb-1 text-[11px] font-bold text-stone-500">${esc(g.heading)}</p><div class="flex flex-wrap gap-1.5">${chips}</div></div>`
                : chips;
            })
            .join('')
        : f.values.map(chipOf).join('');
    }
  }

  function renderSummary(): void {
    if (!o.summaryEl) return;
    const parts: string[] = [];
    if (state.q) parts.push(`${esc(o.searchLabel ?? 'キーワード')}: ${esc(state.q)}`);
    const ordered: { param: string; html: string }[] = [];
    const toggleParts: string[] = [];
    for (const t of texts) {
      const v = state.texts.get(t.param);
      if (v) ordered.push({ param: t.param, html: `${esc(t.el.labels?.[0]?.textContent?.trim() ?? t.param)}: ${esc(v)}` });
    }
    for (const s of selects) {
      const v = state.selects.get(s.param);
      if (!v || v === (s.defaultValue ?? '') || s.inactive?.(api)) continue;
      const name = s.summaryLabel ?? s.el.labels?.[0]?.textContent?.trim() ?? s.param;
      ordered.push({ param: s.param, html: `${esc(name)}: ${esc(s.options.find((op) => op.value === v)?.label ?? v)}` });
    }
    for (const t of toggles) {
      if (state.toggles.has(t.param)) toggleParts.push(esc(t.el.labels?.[0]?.textContent?.trim() ?? t.param));
    }
    const toggleIndex = ordered.length;
    for (const f of facets) {
      const sel = [...(state.facets.get(f.param) as Set<string>)];
      if (sel.length && !f.inactive?.(api)) {
        ordered.push({ param: f.param, html: `${esc(f.title ?? f.param)}: ${sel.map((v) => esc(f.summaryText ? f.summaryText(v) : v)).join('、')}` });
      }
    }
    if (o.paramOrder) {
      parts.push(...byParamOrder(ordered).map((e) => e.html), ...toggleParts);
    } else {
      parts.push(...ordered.slice(0, toggleIndex).map((e) => e.html), ...toggleParts, ...ordered.slice(toggleIndex).map((e) => e.html));
    }
    o.summaryEl.innerHTML = parts.length
      ? parts.map((x) => `<span class="chip max-w-full !cursor-default whitespace-normal !py-0.5 hover:!border-stone-300 hover:!bg-white hover:!text-stone-600">${x}</span>`).join('')
      : '<span class="text-xs text-stone-500">絞り込み条件なし</span>';
  }

  let currentList: T[] = [];
  let currentSort = defaultSort;
  let lastGroup: string | undefined;

  function itemsHtml(items: T[], sort: string): string {
    return items
      .map((item) => {
        const group = o.groupOf?.(item, sort);
        const heading =
          group !== undefined && group !== lastGroup
            ? (o.groupHeading?.(group) ??
              `<li class="col-span-full mt-2 border-b border-stone-200 pb-1 text-sm font-bold text-stone-700 first:mt-0" role="presentation">${esc(group)}</li>`)
            : '';
        lastGroup = group;
        return heading + o.renderItem(item);
      })
      .join('');
  }

  const view = createProgressiveView(o.progressive, o.gridEl, (from, to) => {
    o.gridEl.insertAdjacentHTML('beforeend', itemsHtml(currentList.slice(from, to), currentSort));
  });

  let rendered = false;

  function render(): void {
    syncDynamic();
    if (o.sync && pendingChange !== undefined) {
      o.sync(pendingChange, api);
      syncDynamic();
    }
    pendingChange = undefined;
    const compare = resolveCompare(state.sort);
    const matched = prepared.filter((r) => matches(r)).map((r) => r.item).sort(compare);
    const reshape = o.present ?? o.arrange;
    const list = reshape ? reshape(matched) : matched;
    const first = view.reset(list.length);
    currentList = list;
    currentSort = state.sort;
    lastGroup = undefined;
    o.gridEl.innerHTML = itemsHtml(list.slice(0, first), state.sort);
    view.update();
    o.emptyEl.classList.toggle('hidden', list.length > 0);
    renderFacets();
    renderSummary();
    if (o.bannerEl) {
      o.bannerEl.innerHTML = hidden
        .filter((h) => state.hidden.get(h.param))
        .map(
          (h) =>
            `<span class="chip" aria-pressed="true">${h.describe(state.hidden.get(h.param) as string)}<button type="button" class="ml-1.5 opacity-70 hover:opacity-100" data-clear="${esc(h.param)}" aria-label="この条件を解除">×</button></span>`,
        )
        .join('');
      o.bannerEl.classList.toggle('hidden', state.hidden.size === 0);
    }
    const qs = buildQuery();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
    if (rendered) returnToListTop(o.searchEl, o.gridEl);
    rendered = true;
    o.afterRender?.(api);
  }

  o.searchEl.addEventListener('input', () => {
    state.q = o.searchEl.value.trim();
    pendingChange = 'q';
    render();
  });
  for (const t of texts) {
    t.el.addEventListener('input', () => {
      state.texts.set(t.param, t.el.value.trim());
        pendingChange = t.param;
      render();
    });
  }
  o.sortEl?.addEventListener('change', () => {
    state.sort = (o.sortEl as HTMLSelectElement).value;
    render();
  });
  for (const s of selects) {
    s.el.addEventListener('change', () => {
      state.selects.set(s.param, s.el.value);
        pendingChange = s.param;
      render();
    });
  }
  for (const t of toggles) {
    t.el.addEventListener('change', () => {
      if (t.el.checked) state.toggles.add(t.param);
      else state.toggles.delete(t.param);
        render();
    });
  }
  for (const f of facets) {
    f.el.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-value]');
      if (!btn?.dataset.value || (btn as HTMLButtonElement).disabled) return;
      toggleSet(state.facets.get(f.param) as Set<string>, btn.dataset.value);
        pendingChange = f.param;
      render();
    });
  }
  o.bannerEl?.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-clear]');
    if (!btn?.dataset.clear) return;
    state.hidden.delete(btn.dataset.clear);
    render();
  });
  o.resetEl.addEventListener('click', () => {
    scrollSearchAreaAfterReset(o.resetEl);
    state.q = '';
    state.sort = defaultSort;
    state.toggles.clear();
    state.hidden.clear();
    state.preserved.clear();
    for (const s of selects) state.selects.set(s.param, s.defaultValue ?? '');
    for (const set of state.facets.values()) set.clear();
    for (const t of texts) {
      state.texts.set(t.param, '');
      t.el.value = '';
    }
    o.searchEl.value = '';
    if (o.sortEl) o.sortEl.value = defaultSort;
    for (const s of selects) s.el.value = s.defaultValue ?? '';
    for (const t of toggles) t.el.checked = false;
    pendingChange = null;
    render();
  });
  o.copyEl.addEventListener('click', () => {
    const qs = buildQuery();
    void copyCurrentUrl(o.copyEl, `${location.origin}${location.pathname}${qs ? `?${qs}` : ''}`, 'この条件のURLをコピー');
  });

  readUrl();
  pendingChange = null;
  render();
  return {
    render: () => render(),
    api,
    setSort: (value) => {
      state.sort = isKnownSort(value) ? value : defaultSort;
      if (o.sortEl) o.sortEl.value = state.sort;
      render();
    },
    setState: (patch) => {
      api.set(patch);
        pendingChange = '*';
      render();
    },
  };
}
