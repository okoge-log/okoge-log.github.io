import { siteConfig } from '../config/site';
import { type PreparedUnit, loadCharactersClient, loadUnitsClient, prepareUnits } from '../lib/characters';
import { resolveImageUrl } from '../lib/image';
import { characterThumbnail } from '../lib/thumbnail';
import { INDEX_ROW_ORDER, normalizeText, type IndexRow } from '../lib/kana';
import { categoryClass } from '../lib/notion-colors';
import { withBase } from '../lib/url';
import { $, collator, copyCurrentUrl, esc, readRowKana, renderKanaIndex, renderPager } from './list-ui';

type SortKey = 'no' | 'kana' | 'members';

export async function initUnits(): Promise<void> {
  const searchEl = $<HTMLInputElement>('u-search');
  const sortEl = $<HTMLSelectElement>('u-sort');
  const indexEl = $('u-index');
  const kanaEl = $('u-kana');
  const countEl = $('u-count');
  const copyEl = $<HTMLButtonElement>('u-copy');
  const resetEl = $('u-reset');
  const gridEl = $('u-grid');
  const emptyEl = $('u-empty');
  const pagerEl = $('u-pagination');
  const errorEl = $('u-error');
  const pageSize = Number($('u-config').dataset.pageSize) || siteConfig.unitsPageSize;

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
  const state = { q: '', row: '' as IndexRow | '', kana: '', sort: 'no' as SortKey, page: 1 };

  function readUrl(): void {
    const p = new URLSearchParams(location.search);
    state.q = p.get('q') ?? '';
    Object.assign(state, readRowKana(p));
    const sort = p.get('sort') as SortKey | null;
    state.sort = sort && ['no', 'kana', 'members'].includes(sort) ? sort : 'no';
    state.page = Math.max(1, Number.parseInt(p.get('page') ?? '1', 10) || 1);
    searchEl.value = state.q;
    sortEl.value = state.sort;
  }

  function buildQuery(): string {
    const p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.row) p.set('index', state.row);
    if (state.kana) p.set('kana', state.kana);
    if (state.sort !== 'no') p.set('sort', state.sort);
    if (state.page > 1) p.set('page', String(state.page));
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
        const icon = thumb
          ? `<img src="${esc(thumb)}" alt="" width="28" height="28" loading="lazy" class="h-7 w-7 rounded-full bg-stone-100 object-cover" />`
          : '';
        return `<li class="inline-flex items-center gap-1 text-xs text-stone-600">${icon}${esc(n)}</li>`;
      })
      .join('');
    return `<li>
  <a href="${esc(withBase(`/units/${encodeURIComponent(u.id)}/`))}" class="card group flex h-full flex-col overflow-hidden no-underline transition hover:-translate-y-0.5 hover:border-accent-300 hover:shadow">
    ${u.image ? `<img src="${esc(resolveImageUrl(u.image))}" alt="" width="480" height="270" loading="lazy" decoding="async" class="aspect-[16/9] w-full bg-stone-100 object-cover" />` : ''}
    <span class="flex flex-1 flex-col p-4">
      ${u.reading ? `<span class="block text-[10px] text-stone-500">${esc(u.reading)}</span>` : ''}
      <span class="inline-flex items-center gap-2 text-base font-bold text-stone-900 group-hover:text-accent-800"><span class="inline-block h-3 w-3 shrink-0 rounded-full border ${categoryClass(u.color)}"></span>${esc(u.name)}</span>
      ${u.catchCopy ? `<span class="mt-1 block whitespace-pre-line text-xs leading-relaxed text-stone-600">${esc(u.catchCopy)}</span>` : ''}
      <ul class="mt-3 flex flex-wrap gap-x-3 gap-y-1.5">${members}</ul>
    </span>
  </a>
</li>`;
  }

  function render(scrollToTop = false): void {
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

    const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
    state.page = Math.min(state.page, totalPages);
    const start = (state.page - 1) * pageSize;
    const pageInfo = totalPages > 1 ? `(${state.page} / ${totalPages} ページ)` : '';
    countEl.textContent =
      list.length === units.length
        ? `全 ${units.length} ユニット${pageInfo}`
        : `${list.length} ユニットがヒット(全 ${units.length})${pageInfo}`;
    gridEl.innerHTML = list.slice(start, start + pageSize).map(cardHtml).join('');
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
    renderPager(pagerEl, state.page, totalPages);
    const qs = buildQuery();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
    if (scrollToTop) searchEl.closest('section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  searchEl.addEventListener('input', () => {
    state.q = searchEl.value.trim();
    state.page = 1;
    render();
  });
  sortEl.addEventListener('change', () => {
    state.sort = sortEl.value as SortKey;
    state.page = 1;
    render();
  });
  indexEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-row]');
    if (!btn) return;
    state.row = (btn.dataset.row ?? '') as IndexRow | '';
    state.kana = '';
    state.page = 1;
    render();
  });
  kanaEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-kana]');
    if (!btn) return;
    state.kana = btn.dataset.kana ?? '';
    state.page = 1;
    render();
  });
  pagerEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-page]');
    if (!btn || btn.disabled) return;
    state.page = Number(btn.dataset.page) || 1;
    render(true);
  });
  resetEl.addEventListener('click', () => {
    Object.assign(state, { q: '', row: '', kana: '', sort: 'no', page: 1 });
    searchEl.value = '';
    sortEl.value = 'no';
    render();
  });
  copyEl.addEventListener('click', () => {
    const qs = buildQuery();
    void copyCurrentUrl(copyEl, `${location.origin}${location.pathname}${qs ? `?${qs}` : ''}`, 'この条件のURLをコピー');
  });

  readUrl();
  render();
}
