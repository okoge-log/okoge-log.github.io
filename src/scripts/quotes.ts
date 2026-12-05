import { siteConfig } from '../config/site';
import { INDEX_ROW_ORDER, KANA_ROWS, ROW_ALNUM, ROW_OTHER, normalizeText, type IndexRow } from '../lib/kana';
import { bundledQuotes, categoryClass, loadQuotesMeta, normalizeQuotes, prepareQuotes, type PreparedQuote } from '../lib/quotes';
import { createProgressiveView } from '../lib/progressive-view';
import { thumbnailByName } from '../lib/thumbnail';
import { progressiveOptions, returnToListTop } from './list-ui';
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
  const countEl = $('q-count');
  const summaryEl = $('q-summary');
  const copyEl = $<HTMLButtonElement>('q-copy');
  const resetEl = $('q-reset');
  const gridEl = $('q-grid');
  const emptyEl = $('q-empty');
  const errorEl = $('q-error');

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

  const years = [...new Set(quotes.map((q) => q.year).filter(Boolean))].sort().reverse();
  yearEl.insertAdjacentHTML('beforeend', years.map((y) => `<option value="${y}">${y}年</option>`).join(''));

  const faceThumb = (name: string, size = 'h-5 w-5'): string => {
    const src = thumbnailByName(name, iconOf.get(name));
    return src
      ? `<img src="${esc(src)}" alt="" width="20" height="20" loading="lazy" decoding="async" class="${size} shrink-0 rounded-full bg-white object-cover" />`
      : `<span aria-hidden="true" class="inline-flex ${size} shrink-0 items-center justify-center rounded-full bg-stone-200 text-[10px] text-stone-600">${esc(name.slice(0, 1))}</span>`;
  };

  /** ストーリー／シリーズ一覧カードと同じキャラ顔アイコン列 */
  const facesHtml = (names: string[]): string => {
    const faces = names
      .slice(0, 8)
      .map((n) => {
        const src = thumbnailByName(n, iconOf.get(n));
        return src
          ? `<img src="${esc(src)}" alt="${esc(n)}" title="${esc(n)}" width="28" height="28" loading="lazy" decoding="async" class="h-7 w-7 rounded-full border-2 border-white bg-stone-100 object-cover" />`
          : `<span class="inline-flex h-7 min-w-7 items-center justify-center rounded-full border-2 border-white bg-stone-200 px-1 text-[10px]" title="${esc(n)}">${esc(n.slice(0, 1))}</span>`;
      })
      .join('');
    const more = names.length > 8 ? `<span class="pl-2 text-[11px] text-stone-500">+${names.length - 8}</span>` : '';
    return faces ? `<span class="mt-3 flex items-center -space-x-1.5">${faces}${more}</span>` : '';
  };

  const state: State = {
    q: '',
    body: true,
    row: '',
    kana: '',
    categories: new Set(),
    characters: new Set(),
    year: '',
    sort: 'new',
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
    searchEl.value = state.q;
    bodyEl.checked = state.body;
    yearEl.value = state.year;
    sortEl.value = state.sort;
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
    // ストーリー／シリーズと同じく、選択したキャラが全員登場するもの
    if (state.characters.size > 0 && ![...state.characters].every((c) => item.characters.includes(c))) return false;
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
    // ストーリー一覧と同じチップ見た目 (顔アイコン + 名前、件数なし)
    charsEl.innerHTML = characterNames
      .map(
        (name) =>
          `<button type="button" class="chip !pl-1.5 gap-1.5" data-character="${esc(name)}" aria-pressed="${state.characters.has(name)}">${faceThumb(name)}${esc(name)}</button>`,
      )
      .join('');
  }

  function renderSummary(): void {
    const parts: string[] = [];
    if (state.q) parts.push(`キーワード: ${esc(state.q)}`);
    if (state.characters.size > 0) parts.push(`キャラクター: ${[...state.characters].map(esc).join('・')}`);
    if (state.year) parts.push(`初出年: ${esc(state.year)}年`);
    if (state.row) {
      parts.push(state.kana ? `頭文字: ${esc(state.kana)}` : `頭文字: ${esc(rowLabel(state.row))}行`);
    }
    if (state.categories.size > 0) parts.push(`カテゴリ: ${[...state.categories].map(esc).join('・')}`);
    if (!state.body) parts.push('本文検索オフ');
    if (state.sort !== 'new') {
      const sortLabel =
        ({ kana: '五十音順', 'first-asc': '初出が古い順', 'first-desc': '初出が新しい順' } as Record<string, string>)[state.sort] ??
        state.sort;
      parts.push(`並び: ${esc(sortLabel)}`);
    }
    summaryEl.innerHTML = parts.length
      ? parts.map((x) => `<span class="chip max-w-full !cursor-default whitespace-normal !py-0.5 hover:!border-stone-300 hover:!bg-white hover:!text-stone-600">${x}</span>`).join('')
      : '<span class="text-xs text-stone-500">絞り込み条件なし</span>';
  }

  function cardHtml(item: PreparedQuote): string {
    const badges = item.categories
      .map(
        (c) =>
          `<span class="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] leading-none ${categoryClass(colorOf.get(c))}">${esc(c)}</span>`,
      )
      .join('');
    const first = item.firstAppearance
      ? `初出 ${esc(item.firstAppearance)}${item.firstAppearanceEnd ? ' 〜' : ''}`
      : '';
    return `<li class="card group flex h-full flex-col transition hover:border-accent-300 hover:shadow">
  <a href="${esc(withBase(`/quotes/${encodeURIComponent(item.id)}/`))}" class="block flex-1 p-4 no-underline">
    ${badges ? `<span class="flex flex-wrap gap-1">${badges}</span>` : ''}
    ${item.reading ? `<span class="mt-2 block text-[11px] text-stone-500">${esc(item.reading)}</span>` : ''}
    <span class="${item.reading ? '' : 'mt-2 '}line-clamp-3 block text-base font-bold leading-snug text-stone-900 group-hover:text-accent-800">${esc(item.title)}</span>
    ${item.summary ? `<span class="mt-2 line-clamp-4 block whitespace-pre-line text-sm leading-relaxed text-stone-600">${esc(item.summary)}</span>` : ''}
    ${facesHtml(item.characters)}
    ${first ? `<span class="mt-2 block text-[11px] text-stone-400">${first}</span>` : ''}
  </a>
</li>`;
  }

  let currentList: PreparedQuote[] = [];
  const view = createProgressiveView(
    progressiveOptions('q', Number($('q-config').dataset.pageSize) || 20),
    gridEl,
    (from, to) => gridEl.insertAdjacentHTML('beforeend', currentList.slice(from, to).map(cardHtml).join('')),
  );
  let rendered = false;

  function render(): void {
    const list = sortList(quotes.filter((q) => matches(q)));
    countEl.textContent =
      list.length === quotes.length
        ? `全 ${quotes.length} 件`
        : `${list.length} 件ヒット(全 ${quotes.length} 件)`;

    gridEl.innerHTML = list.slice(0, view.reset(list.length)).map(cardHtml).join('');
    currentList = list;
    view.update();
    emptyEl.classList.toggle('hidden', list.length > 0);
    renderIndex();
    renderCategories();
    renderCharacters();
    renderSummary();
    writeUrl();
    if (rendered) returnToListTop(searchEl, gridEl);
    rendered = true;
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
    searchEl.value = '';
    bodyEl.checked = true;
    yearEl.value = '';
    sortEl.value = 'new';
  };

  searchEl.addEventListener('input', () => {
    state.q = searchEl.value.trim();
    render();
  });
  bodyEl.addEventListener('change', () => {
    state.body = bodyEl.checked;
    render();
  });
  yearEl.addEventListener('change', () => {
    state.year = yearEl.value;
    render();
  });
  sortEl.addEventListener('change', () => {
    state.sort = sortEl.value as SortKey;
    render();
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
  const toggle = (set: Set<string>, value: string) => (set.has(value) ? set.delete(value) : set.add(value));
  catsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-category]');
    if (!btn?.dataset.category) return;
    toggle(state.categories, btn.dataset.category);
    render();
  });
  charsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-character]');
    if (!btn?.dataset.character) return;
    toggle(state.characters, btn.dataset.character);
    render();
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
