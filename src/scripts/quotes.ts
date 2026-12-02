import { siteConfig } from '../config/site';
import { INDEX_ROW_ORDER, KANA_ROWS, ROW_ALNUM, ROW_OTHER, normalizeText, type IndexRow } from '../lib/kana';
import { bundledQuotes, categoryClass, loadQuotesMeta, normalizeQuotes, prepareQuotes, type PreparedQuote } from '../lib/quotes';
import { thumbnailByName } from '../lib/thumbnail';
import { withBase } from '../lib/url';

type SortKey = 'new' | 'kana' | 'first-asc' | 'first-desc';

interface State {
  q: string;
  body: boolean;
  row: IndexRow | '';
  kana: string;
  categories: Set<string>;
  characters: Set<string>;
  year: string;
  sort: SortKey;
  page: number;
}

const SORTS: SortKey[] = ['new', 'kana', 'first-asc', 'first-desc'];
const collator = new Intl.Collator('ja');

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} が見つかりません`);
  return el as T;
};

const rowLabel = (row: IndexRow): string => (row === ROW_ALNUM ? '英数' : row === ROW_OTHER ? '他' : row);
const rowAria = (row: IndexRow): string =>
  row === ROW_ALNUM ? '英数字' : row === ROW_OTHER ? 'その他(漢字・記号など読みを推定できないもの)' : `${row}行`;

async function loadQuotes(): Promise<{ quotes: PreparedQuote[]; error?: string }> {
  if (!siteConfig.quotesApiUrl) return { quotes: prepareQuotes(bundledQuotes()) };
  try {
    const res = await fetch(siteConfig.quotesApiUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { quotes: prepareQuotes(normalizeQuotes(await res.json())) };
  } catch (e) {
    console.error(e);
    return {
      quotes: prepareQuotes(bundledQuotes()),
      error: 'データの取得に失敗したため、同梱データを表示しています。時間をおいて再読み込みしてください。',
    };
  }
}

export async function initQuotes(): Promise<void> {
  const searchEl = $<HTMLInputElement>('q-search');
  const bodyEl = $<HTMLInputElement>('q-body');
  const yearEl = $<HTMLSelectElement>('q-year');
  const sortEl = $<HTMLSelectElement>('q-sort');
  const indexEl = $('q-index');
  const kanaEl = $('q-kana');
  const catsEl = $('q-categories');
  const charsEl = $('q-characters');
  const charsDetails = $<HTMLDetailsElement>('q-chars-details');
  const charsSelectedEl = $('q-chars-selected');
  const countEl = $('q-count');
  const copyEl = $<HTMLButtonElement>('q-copy');
  const resetEl = $('q-reset');
  const gridEl = $('q-grid');
  const emptyEl = $('q-empty');
  const pagerEl = $('q-pagination');
  const errorEl = $('q-error');
  const pageSize = Number($('q-config').dataset.pageSize) || 20;

  const { quotes, error } = await loadQuotes();
  if (error) {
    errorEl.textContent = error;
    errorEl.classList.remove('hidden');
  }

  const meta = loadQuotesMeta();
  const colorOf = new Map(meta.categories.map((c) => [c.name, c.color]));
  const iconOf = new Map(meta.characters.map((c) => [c.name, c.icon]));

  const categoryNames = [
    ...meta.categories.map((c) => c.name).filter((n) => quotes.some((q) => q.categories.includes(n))),
    ...[...new Set(quotes.flatMap((q) => q.categories))].filter((n) => !colorOf.has(n)).sort(collator.compare),
  ];
  const categoryCount = new Map(categoryNames.map((n) => [n, quotes.filter((q) => q.categories.includes(n)).length]));

  const characterNames = [
    ...meta.characters.map((c) => c.name).filter((n) => quotes.some((q) => q.characters.includes(n))),
    ...[...new Set(quotes.flatMap((q) => q.characters))].filter((n) => !iconOf.has(n)).sort(collator.compare),
  ];
  const characterCount = new Map(characterNames.map((n) => [n, quotes.filter((q) => q.characters.includes(n)).length]));

  const years = [...new Set(quotes.map((q) => q.year).filter(Boolean))].sort().reverse();
  yearEl.insertAdjacentHTML('beforeend', years.map((y) => `<option value="${y}">${y}年</option>`).join(''));

  const state: State = {
    q: '',
    body: true,
    row: '',
    kana: '',
    categories: new Set(),
    characters: new Set(),
    year: '',
    sort: 'new',
    page: 1,
  };

  function readUrl(): void {
    const p = new URLSearchParams(location.search);
    const list = (key: string) => (p.get(key) ?? '').split(',').filter(Boolean);
    state.q = p.get('q') ?? '';
    state.body = p.get('body') !== '0';
    const row = p.get('index') ?? '';
    state.row = (INDEX_ROW_ORDER as string[]).includes(row) ? (row as IndexRow) : '';
    const kana = p.get('kana') ?? '';
    state.kana =
      state.row && KANA_ROWS.some((r) => r.key === state.row && (r.kana as readonly string[]).includes(kana)) ? kana : '';
    state.categories = new Set(list('category').filter((c) => categoryNames.includes(c)));
    state.characters = new Set(list('character').filter((c) => characterNames.includes(c)));
    const year = p.get('year') ?? '';
    state.year = years.includes(year) ? year : '';
    const sort = p.get('sort') as SortKey | null;
    state.sort = sort && SORTS.includes(sort) ? sort : 'new';
    state.page = Math.max(1, Number.parseInt(p.get('page') ?? '1', 10) || 1);
    searchEl.value = state.q;
    bodyEl.checked = state.body;
    yearEl.value = state.year;
    sortEl.value = state.sort;
    if (state.characters.size > 0) charsDetails.open = true;
  }

  function buildQuery(): string {
    const p = new URLSearchParams();
    const set = (k: string, v: string) => v && p.set(k, v);
    set('q', state.q);
    if (!state.body) p.set('body', '0');
    set('index', state.row);
    set('kana', state.kana);
    set('category', [...state.categories].join(','));
    set('character', [...state.characters].join(','));
    set('year', state.year);
    if (state.sort !== 'new') p.set('sort', state.sort);
    if (state.page > 1) p.set('page', String(state.page));
    return p.toString();
  }

  function writeUrl(): void {
    const qs = buildQuery();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
  }

  function matches(item: PreparedQuote, skip: { index?: boolean; kana?: boolean } = {}): boolean {
    if (!skip.index && state.row) {
      const inRow = state.row === ROW_ALNUM ? item.row === ROW_ALNUM || item.titleAlnum : item.row === state.row;
      if (!inRow) return false;
      if (!skip.kana && state.kana && item.kana !== state.kana) return false;
    }
    if (state.categories.size > 0 && !item.categories.some((c) => state.categories.has(c))) return false;
    if (state.characters.size > 0 && !item.characters.some((c) => state.characters.has(c))) return false;
    if (state.year && item.year !== state.year) return false;
    const words = normalizeText(state.q).split(/\s+/).filter(Boolean);
    if (words.length > 0) {
      const hay = state.body ? item.haystackFull : item.haystack;
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  }

  function sortList(list: PreparedQuote[]): PreparedQuote[] {
    const sorted = [...list];
    const byOrder = (a: PreparedQuote, b: PreparedQuote) => a.order - b.order;
    const first = (a: PreparedQuote, b: PreparedQuote, dir: 1 | -1) => {
      if (!a.firstAppearance && !b.firstAppearance) return 0;
      if (!a.firstAppearance) return 1;
      if (!b.firstAppearance) return -1;
      return dir * a.firstAppearance.localeCompare(b.firstAppearance);
    };
    switch (state.sort) {
      case 'kana':
        sorted.sort(
          (a, b) =>
            INDEX_ROW_ORDER.indexOf(a.row) - INDEX_ROW_ORDER.indexOf(b.row) ||
            collator.compare(normalizeText(a.reading || a.title), normalizeText(b.reading || b.title)) ||
            byOrder(a, b),
        );
        break;
      case 'first-asc':
        sorted.sort((a, b) => first(a, b, 1) || byOrder(a, b));
        break;
      case 'first-desc':
        sorted.sort((a, b) => first(a, b, -1) || byOrder(a, b));
        break;
      default:
        sorted.sort((a, b) => b.addedAt.localeCompare(a.addedAt) || byOrder(a, b));
    }
    return sorted;
  }

  const chip = (attrs: string, label: string, pressed: boolean, extra = '') =>
    `<button type="button" class="chip ${extra}" ${attrs} aria-pressed="${pressed}">${label}</button>`;

  function renderIndex(): void {
    const counts = new Map<IndexRow, number>();
    for (const row of INDEX_ROW_ORDER) {
      counts.set(
        row,
        quotes.filter((q) => {
          const inRow = row === ROW_ALNUM ? q.row === ROW_ALNUM || q.titleAlnum : q.row === row;
          return inRow && matchesWithRow(q);
        }).length,
      );
    }
    const total = quotes.filter((q) => matchesWithRow(q)).length;
    indexEl.innerHTML =
      chip('data-row=""', `すべて <span class="ml-1 opacity-60">${total}</span>`, state.row === '') +
      INDEX_ROW_ORDER.map((row) => {
        const n = counts.get(row) ?? 0;
        const disabled = n === 0 && state.row !== row;
        return `<button type="button" class="chip min-w-[2.75rem] justify-center ${disabled ? 'pointer-events-none opacity-35' : ''}" data-row="${esc(row)}" aria-pressed="${state.row === row}" aria-label="${esc(rowAria(row))} ${n}件" ${disabled ? 'disabled' : ''}>${esc(rowLabel(row))}<span class="ml-1 text-[10px] opacity-60">${n}</span></button>`;
      }).join('');

    const rowDef = KANA_ROWS.find((r) => r.key === state.row);
    if (!rowDef) {
      kanaEl.classList.add('hidden');
      kanaEl.classList.remove('flex');
      kanaEl.innerHTML = '';
      return;
    }
    kanaEl.classList.remove('hidden');
    kanaEl.classList.add('flex');
    kanaEl.innerHTML =
      chip('data-kana=""', `${rowDef.key}行すべて`, state.kana === '') +
      rowDef.kana
        .map((k) => {
          const n = quotes.filter((q) => q.row === rowDef.key && q.kana === k && matches(q, { kana: true })).length;
          const disabled = n === 0 && state.kana !== k;
          return `<button type="button" class="chip min-w-[2.5rem] justify-center ${disabled ? 'pointer-events-none opacity-35' : ''}" data-kana="${k}" aria-pressed="${state.kana === k}" ${disabled ? 'disabled' : ''}>${k}<span class="ml-1 text-[10px] opacity-60">${n}</span></button>`;
        })
        .join('');
  }

  /** 頭文字以外の条件のみを満たすか (頭文字チップの件数表示用) */
  function matchesWithRow(item: PreparedQuote): boolean {
    return matches(item, { index: true });
  }

  function renderCategories(): void {
    catsEl.innerHTML = categoryNames
      .map(
        (name) =>
          `<button type="button" class="chip" data-category="${esc(name)}" aria-pressed="${state.categories.has(name)}">${esc(name)}<span class="ml-1 text-[10px] opacity-60">${categoryCount.get(name)}</span></button>`,
      )
      .join('');
  }

  function renderCharacters(): void {
    charsEl.innerHTML = characterNames
      .map((name) => {
        const icon = thumbnailByName(name, iconOf.get(name));
        return `<button type="button" class="chip gap-1.5 !pl-1.5" data-character="${esc(name)}" aria-pressed="${state.characters.has(name)}">${
          icon
            ? `<img src="${esc(icon)}" alt="" width="20" height="20" loading="lazy" class="h-5 w-5 rounded-full bg-white object-cover" />`
            : ''
        }${esc(name)}<span class="text-[10px] opacity-60">${characterCount.get(name)}</span></button>`;
      })
      .join('');
    charsSelectedEl.textContent = state.characters.size > 0 ? `(${state.characters.size}人選択中)` : '';
  }

  function pageNumbers(current: number, total: number): (number | '…')[] {
    const set = new Set([1, total, current - 1, current, current + 1].filter((n) => n >= 1 && n <= total));
    const sorted = [...set].sort((a, b) => a - b);
    const out: (number | '…')[] = [];
    sorted.forEach((n, i) => {
      if (i > 0 && n - sorted[i - 1] > 1) out.push('…');
      out.push(n);
    });
    return out;
  }

  function renderPager(totalPages: number): void {
    if (totalPages <= 1) {
      pagerEl.innerHTML = '';
      return;
    }
    const btn = (label: string, page: number, opts: { current?: boolean; disabled?: boolean; aria?: string } = {}) =>
      `<button type="button" class="chip !px-3 !py-1.5 ${opts.disabled ? 'pointer-events-none opacity-40' : ''}" data-page="${page}" ${
        opts.current ? 'aria-current="page" aria-pressed="true"' : ''
      } ${opts.disabled ? 'disabled' : ''} aria-label="${opts.aria ?? `${page}ページ目`}">${label}</button>`;
    pagerEl.innerHTML =
      btn('‹ 前へ', state.page - 1, { disabled: state.page <= 1, aria: '前のページ' }) +
      pageNumbers(state.page, totalPages)
        .map((n) => (n === '…' ? '<span class="px-1 text-stone-400">…</span>' : btn(String(n), n, { current: n === state.page })))
        .join('') +
      btn('次へ ›', state.page + 1, { disabled: state.page >= totalPages, aria: '次のページ' });
  }

  function cardHtml(item: PreparedQuote): string {
    const badges = item.categories
      .map(
        (c) =>
          `<span class="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] leading-none ${categoryClass(colorOf.get(c))}">${esc(c)}</span>`,
      )
      .join('');
    const shown = item.characters.slice(0, 5);
    const icons = shown
      .map((name) => {
        const icon = thumbnailByName(name, iconOf.get(name));
        return icon
          ? `<img src="${esc(icon)}" alt="${esc(name)}" title="${esc(name)}" width="28" height="28" loading="lazy" decoding="async" class="h-7 w-7 rounded-full border-2 border-white bg-stone-100 object-cover" />`
          : `<span class="inline-flex h-7 min-w-7 items-center justify-center rounded-full border-2 border-white bg-stone-200 px-1 text-[10px]" title="${esc(name)}">${esc(name.slice(0, 1))}</span>`;
      })
      .join('');
    const more = item.characters.length > shown.length ? `<span class="pl-2 text-[11px] text-stone-500">+${item.characters.length - shown.length}</span>` : '';
    const first = item.firstAppearance
      ? `初出 ${esc(item.firstAppearance)}${item.firstAppearanceEnd ? ' 〜' : ''}`
      : '';
    return `<li>
  <a href="${esc(withBase(`/quotes/${encodeURIComponent(item.id)}/`))}" class="card group flex h-full flex-col p-4 no-underline transition hover:-translate-y-0.5 hover:border-accent-300 hover:shadow">
    <span class="flex flex-wrap gap-1">${badges}</span>
    ${item.reading ? `<span class="mt-2 block text-[11px] text-stone-500">${esc(item.reading)}</span>` : ''}
    <span class="${item.reading ? '' : 'mt-2 '}line-clamp-3 block text-base font-bold leading-snug text-stone-900 group-hover:text-accent-800">${esc(item.title)}</span>
    ${item.summary ? `<span class="mt-2 line-clamp-4 block whitespace-pre-line text-sm leading-relaxed text-stone-600">${esc(item.summary)}</span>` : ''}
    <span class="mt-auto flex items-end justify-between gap-2 pt-3">
      <span class="flex items-center -space-x-1.5">${icons}${more}</span>
      <span class="shrink-0 text-[11px] text-stone-400">${first}</span>
    </span>
  </a>
</li>`;
  }

  function render(scrollToTop = false): void {
    const list = sortList(quotes.filter((q) => matches(q)));
    const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
    state.page = Math.min(state.page, totalPages);
    const start = (state.page - 1) * pageSize;

    const pageInfo = totalPages > 1 ? `(${state.page} / ${totalPages} ページ)` : '';
    countEl.textContent =
      list.length === quotes.length
        ? `全 ${quotes.length} 件${pageInfo}`
        : `${list.length} 件ヒット(全 ${quotes.length} 件)${pageInfo}`;

    gridEl.innerHTML = list.slice(start, start + pageSize).map(cardHtml).join('');
    emptyEl.classList.toggle('hidden', list.length > 0);
    renderIndex();
    renderCategories();
    renderCharacters();
    renderPager(totalPages);
    writeUrl();
    if (scrollToTop) searchEl.closest('section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const reset = () => {
    state.q = '';
    state.body = true;
    state.row = '';
    state.kana = '';
    state.categories.clear();
    state.characters.clear();
    state.year = '';
    state.sort = 'new';
    state.page = 1;
    searchEl.value = '';
    bodyEl.checked = true;
    yearEl.value = '';
    sortEl.value = 'new';
  };

  searchEl.addEventListener('input', () => {
    state.q = searchEl.value.trim();
    state.page = 1;
    render();
  });
  bodyEl.addEventListener('change', () => {
    state.body = bodyEl.checked;
    state.page = 1;
    render();
  });
  yearEl.addEventListener('change', () => {
    state.year = yearEl.value;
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
  const toggle = (set: Set<string>, value: string) => (set.has(value) ? set.delete(value) : set.add(value));
  catsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-category]');
    if (!btn?.dataset.category) return;
    toggle(state.categories, btn.dataset.category);
    state.page = 1;
    render();
  });
  charsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-character]');
    if (!btn?.dataset.character) return;
    toggle(state.characters, btn.dataset.character);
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
    reset();
    render();
  });
  copyEl.addEventListener('click', async () => {
    const qs = buildQuery();
    const url = `${location.origin}${location.pathname}${qs ? `?${qs}` : ''}`;
    try {
      await navigator.clipboard.writeText(url);
      copyEl.textContent = 'コピーしました';
    } catch {
      window.prompt('このURLをコピーしてください', url);
    }
    setTimeout(() => {
      copyEl.textContent = 'この条件のURLをコピー';
    }, 2000);
  });

  readUrl();
  render();
}
