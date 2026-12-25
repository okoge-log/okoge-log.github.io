import { siteConfig } from '../config/site';
import { type PreparedUnit, loadCharactersClient, loadUnitsClient, prepareUnits } from '../lib/characters';
import { resolveImageUrl } from '../lib/image';
import { characterThumbnail } from '../lib/thumbnail';
import { INDEX_ROW_ORDER, normalizeText, type IndexRow } from '../lib/kana';
import { type SortKeyDef, type SortRule } from '../lib/notion-sort';
import { createProgressiveView } from '../lib/progressive-view';
import { withBase } from '../lib/url';
import { $, collator, copyCurrentUrl, detailOpenAttr, esc, progressiveOptions, readRowKana, renderKanaIndex, returnToListTop } from './list-ui';
import { createNotionSortPopup } from './notion-sort-popup';
import { characterFaceHtml, unitMarkHtml } from '../lib/search-chip';

type SortKey = 'no' | 'kana' | 'members';

const UNIT_SORT_KEYS: readonly SortKeyDef[] = [
  { id: 'no', label: 'No.順', type: 'number' },
  { id: 'kana', label: '五十音順', type: 'text' },
  { id: 'members', label: 'メンバーが多い順', type: 'number' },
];
const DEFAULT_UNIT_RULES: readonly SortRule[] = [{ key: 'no', dir: 'asc' }];

export async function initUnits(): Promise<void> {
  const searchEl = $<HTMLInputElement>('u-search');
  const indexEl = $('u-index');
  const kanaEl = $('u-kana');
  const copyEl = $<HTMLButtonElement>('u-copy');
  const resetEl = $('u-reset');
  const gridEl = $('u-grid');
  const emptyEl = $('u-empty');
  const errorEl = $('u-error');

  const [{ units: entries, error: uErr }, { characters, error: cErr }] = await Promise.all([
    loadUnitsClient(),
    loadCharactersClient(),
  ]);
  const error = uErr || cErr;
  if (error) {
    errorEl.textContent = error;
    errorEl.classList.remove('hidden');
  }
  const units = prepareUnits(entries);
  const charByName = new Map(characters.map((c) => [c.name, c]));
  const state = { q: '', row: '' as IndexRow | '', kana: '', sort: 'no' as SortKey };

  function readUrl(): void {
    const p = new URLSearchParams(location.search);
    state.q = p.get('q') ?? '';
    Object.assign(state, readRowKana(p));
    const sort = p.get('sort') as SortKey | null;
    state.sort = sort && ['no', 'kana', 'members'].includes(sort) ? sort : 'no';
    searchEl.value = state.q;
  }

  function buildQuery(): string {
    const p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.row) p.set('index', state.row);
    if (state.kana) p.set('kana', state.kana);
    if (state.sort !== 'no') p.set('sort', state.sort);
    return p.toString();
  }

  function matches(u: PreparedUnit, skip: { index?: boolean; kana?: boolean } = {}): boolean {
    if (!skip.index && state.row) {
      if (u.row !== state.row) return false;
      if (!skip.kana && state.kana && u.kana !== state.kana) return false;
    }
    const words = normalizeText(state.q).split(/\s+/).filter(Boolean);
    return words.every((w) => u.haystack.includes(w));
  }

  function cardHtml(u: PreparedUnit): string {
    const members = u.members
      .map((n) => {
        const c = charByName.get(n);
        const thumb = c ? characterThumbnail(c) : '';
        const icon = characterFaceHtml(n, thumb);
        return `<li class="inline-flex items-center gap-1 text-xs text-stone-600">${icon}${esc(n)}</li>`;
      })
      .join('');
    return `<li>
  <a href="${esc(withBase(`/units/${encodeURIComponent(u.id)}/`))}" ${detailOpenAttr(u.name)} class="card group flex h-full flex-col overflow-hidden no-underline transition hover:-translate-y-0.5 hover:border-accent-300 hover:shadow">
    ${u.image ? `<span class="flex h-16 items-center justify-center bg-stone-50 px-3 pt-3"><img src="${esc(resolveImageUrl(u.image))}" alt="" width="240" height="80" loading="lazy" decoding="async" class="max-h-14 w-auto max-w-full object-contain" /></span>` : ''}
    <span class="flex flex-1 flex-col p-3">
      ${u.reading ? `<span class="block text-[10px] text-stone-500">${esc(u.reading)}</span>` : ''}
      <span class="inline-flex items-center gap-2 text-base font-bold text-stone-900 group-hover:text-accent-800">${unitMarkHtml(u.name)}${esc(u.name)}</span>
      ${u.catchCopy ? `<span class="mt-1 block whitespace-pre-line text-xs leading-relaxed text-stone-600">${esc(u.catchCopy)}</span>` : ''}
      <ul class="mt-3 flex flex-wrap gap-x-3 gap-y-1.5">${members}</ul>
    </span>
  </a>
</li>`;
  }

  let currentList: PreparedUnit[] = [];
  const view = createProgressiveView(
    progressiveOptions('u', Number($('u-config').dataset.pageSize) || siteConfig.unitsPageSize, { unit: 'ユニット' }),
    gridEl,
    (from, to) => gridEl.insertAdjacentHTML('beforeend', currentList.slice(from, to).map(cardHtml).join('')),
  );
  let rendered = false;

  function render(): void {
    const byNo = (a: PreparedUnit, b: PreparedUnit) => (a.no ?? 9999) - (b.no ?? 9999) || a.order - b.order;
    const list = units.filter((u) => matches(u));
    if (state.sort === 'kana') {
      list.sort(
        (a, b) =>
          INDEX_ROW_ORDER.indexOf(a.row) - INDEX_ROW_ORDER.indexOf(b.row) ||
          collator.compare(normalizeText(a.reading || a.name), normalizeText(b.reading || b.name)) ||
          byNo(a, b),
      );
    } else if (state.sort === 'members') {
      list.sort((a, b) => b.members.length - a.members.length || byNo(a, b));
    } else list.sort(byNo);

    gridEl.innerHTML = list.slice(0, view.reset(list.length)).map(cardHtml).join('');
    currentList = list;
    view.update();
    emptyEl.classList.toggle('hidden', list.length > 0);
    renderKanaIndex({
      indexEl,
      kanaEl,
      items: units,
      row: state.row,
      kana: state.kana,
      matchesWithoutIndex: (u) => matches(u, { index: true }),
      matchesWithoutKana: (u) => matches(u, { kana: true }),
    });
    const qs = buildQuery();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
    if (rendered) returnToListTop(searchEl, gridEl);
    rendered = true;
  }

  searchEl.addEventListener('input', () => {
    state.q = searchEl.value.trim();
    render();
  });
  const sortKey = (rules: readonly SortRule[]): SortKey => {
    const k = rules[0]?.key;
    return k === 'kana' || k === 'members' ? k : 'no';
  };
  const sortPopup = createNotionSortPopup({
    button: $<HTMLButtonElement>('u-sort-btn'),
    anchor: $('u-sort-wrap'),
    keys: UNIT_SORT_KEYS,
    defaultRules: DEFAULT_UNIT_RULES,
    initialRules: (() => {
      const sort = new URLSearchParams(location.search).get('sort') as SortKey | null;
      if (sort === 'kana' || sort === 'members') return [{ key: sort, dir: 'asc' as const }];
      return DEFAULT_UNIT_RULES.map((r) => ({ ...r }));
    })(),
    allowAdd: false,
    onChange: (rules) => {
      state.sort = sortKey(rules);
      render();
    },
  });
  indexEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-row]');
    if (!btn) return;
    state.row = (btn.dataset.row ?? '') as IndexRow | '';
    state.kana = '';
    render();
  });
  kanaEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-kana]');
    if (!btn) return;
    state.kana = btn.dataset.kana ?? '';
    render();
  });
  resetEl.addEventListener('click', () => {
    Object.assign(state, { q: '', row: '', kana: '', sort: 'no' });
    searchEl.value = '';
    sortPopup.setRules(DEFAULT_UNIT_RULES.map((r) => ({ ...r })));
    render();
  });
  copyEl.addEventListener('click', () => {
    const qs = buildQuery();
    void copyCurrentUrl(copyEl, `${location.origin}${location.pathname}${qs ? `?${qs}` : ''}`, 'この条件のURLをコピー');
  });

  readUrl();
  render();
}
