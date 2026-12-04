import { siteConfig } from '../config/site';
import { bloodText, birthdayLine, bodyText, cvText } from '../lib/character-fields';
import {
  KIND_LABELS,
  KIND_ORDER,
  type CharacterKind,
  type PreparedCharacter,
  loadCharacterMeta,
  loadCharactersClient,
  loadUnitsClient,
  prepareCharacters,
} from '../lib/characters';
import { resolveImageUrl } from '../lib/image';
import { INDEX_ROW_ORDER, normalizeText, type IndexRow } from '../lib/kana';
import { categoryClass } from '../lib/notion-colors';
import { stripLinks } from '../lib/rich-text';
import { withBase } from '../lib/url';
import {
  $,
  collator,
  copyCurrentUrl,
  esc,
  readRowKana,
  renderKanaIndex,
  renderPager,
  toggleSet,
} from './list-ui';

type SortKey = 'no' | 'kana' | 'birthday' | 'age-asc' | 'age-desc' | 'height-desc' | 'height-asc';
const SORTS: SortKey[] = ['no', 'kana', 'birthday', 'age-asc', 'age-desc', 'height-desc', 'height-asc'];

interface State {
  q: string;
  row: IndexRow | '';
  kana: string;
  attributes: Set<string>;
  units: Set<string>;
  bloods: Set<string>;
  kind: CharacterKind | '';
  month: string;
  sort: SortKey;
  page: number;
}

export async function initCharacters(): Promise<void> {
  const searchEl = $<HTMLInputElement>('c-search');
  const kindEl = $<HTMLSelectElement>('c-kind');
  const monthEl = $<HTMLSelectElement>('c-month');
  const sortEl = $<HTMLSelectElement>('c-sort');
  const indexEl = $('c-index');
  const kanaEl = $('c-kana');
  const attrsEl = $('c-attributes');
  const unitsEl = $('c-units');
  const bloodsEl = $('c-bloods');
  const countEl = $('c-count');
  const copyEl = $<HTMLButtonElement>('c-copy');
  const resetEl = $('c-reset');
  const gridEl = $('c-grid');
  const emptyEl = $('c-empty');
  const pagerEl = $('c-pagination');
  const errorEl = $('c-error');
  const pageSize = Number($('c-config').dataset.pageSize) || siteConfig.charactersPageSize;

  const [{ characters: entries, error: cErr }, { units: unitEntries, error: uErr }] = await Promise.all([
    loadCharactersClient(),
    loadUnitsClient(),
  ]);
  const error = cErr || uErr;
  if (error) {
    errorEl.textContent = error;
    errorEl.classList.remove('hidden');
  }

  const chars = prepareCharacters(entries);
  const meta = loadCharacterMeta();
  const attrColor = new Map(meta.attributes.map((a) => [a.name, a.color]));
  const unitColor = new Map(unitEntries.map((u) => [u.name, u.color]));
  const unitId = new Map(unitEntries.map((u) => [u.name, u.id]));

  const attributeNames = [
    ...meta.attributes.map((a) => a.name).filter((n) => chars.some((c) => c.attribute === n)),
    ...[...new Set(chars.map((c) => c.attribute).filter(Boolean))].filter((n) => !attrColor.has(n)).sort(collator.compare),
  ];
  const unitNames = [
    ...unitEntries.map((u) => u.name).filter((n) => chars.some((c) => c.units.includes(n))),
    ...[...new Set(chars.flatMap((c) => c.units))].filter((n) => !unitId.has(n)).sort(collator.compare),
  ];
  const bloodNames = [...new Set(chars.map((c) => c.bloodType).filter(Boolean))].sort(collator.compare);
  const kinds = KIND_ORDER.filter((k) => chars.some((c) => c.kind === k));

  kindEl.insertAdjacentHTML('beforeend', kinds.map((k) => `<option value="${k}">${KIND_LABELS[k]}</option>`).join(''));
  const months = [...new Set(chars.map((c) => c.birthMonth).filter((m): m is number => !!m))].sort((a, b) => a - b);
  monthEl.insertAdjacentHTML('beforeend', months.map((m) => `<option value="${m}">${m}月生まれ</option>`).join(''));

  const state: State = {
    q: '',
    row: '',
    kana: '',
    attributes: new Set(),
    units: new Set(),
    bloods: new Set(),
    kind: '',
    month: '',
    sort: 'no',
    page: 1,
  };

  function readUrl(): void {
    const p = new URLSearchParams(location.search);
    const list = (key: string) => (p.get(key) ?? '').split(',').filter(Boolean);
    state.q = p.get('q') ?? '';
    Object.assign(state, readRowKana(p));
    state.attributes = new Set(list('attribute').filter((a) => attributeNames.includes(a)));
    state.units = new Set(list('unit').filter((u) => unitNames.includes(u)));
    state.bloods = new Set(list('blood').filter((b) => bloodNames.includes(b)));
    const kind = p.get('kind') as CharacterKind | null;
    state.kind = kind && kinds.includes(kind) ? kind : '';
    const month = p.get('month') ?? '';
    state.month = months.map(String).includes(month) ? month : '';
    const sort = p.get('sort') as SortKey | null;
    state.sort = sort && SORTS.includes(sort) ? sort : 'no';
    state.page = Math.max(1, Number.parseInt(p.get('page') ?? '1', 10) || 1);
    searchEl.value = state.q;
    kindEl.value = state.kind;
    monthEl.value = state.month;
    sortEl.value = state.sort;
  }

  function buildQuery(): string {
    const p = new URLSearchParams();
    const set = (k: string, v: string) => v && p.set(k, v);
    set('q', state.q);
    set('index', state.row);
    set('kana', state.kana);
    set('attribute', [...state.attributes].join(','));
    set('unit', [...state.units].join(','));
    set('blood', [...state.bloods].join(','));
    set('kind', state.kind);
    set('month', state.month);
    if (state.sort !== 'no') p.set('sort', state.sort);
    if (state.page > 1) p.set('page', String(state.page));
    return p.toString();
  }

  function writeUrl(): void {
    const qs = buildQuery();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
  }

  type Skip = { index?: boolean; kana?: boolean; attributes?: boolean; units?: boolean; bloods?: boolean };
  function matches(item: PreparedCharacter, skip: Skip = {}): boolean {
    if (!skip.index && state.row) {
      if (item.row !== state.row) return false;
      if (!skip.kana && state.kana && item.kana !== state.kana) return false;
    }
    if (!skip.attributes && state.attributes.size > 0 && !state.attributes.has(item.attribute)) return false;
    if (!skip.units && state.units.size > 0 && !item.units.some((u) => state.units.has(u))) return false;
    if (!skip.bloods && state.bloods.size > 0 && !state.bloods.has(item.bloodType)) return false;
    if (state.kind && item.kind !== state.kind) return false;
    if (state.month && String(item.birthMonth ?? '') !== state.month) return false;
    const words = normalizeText(state.q).split(/\s+/).filter(Boolean);
    if (words.length > 0 && !words.every((w) => item.haystack.includes(w))) return false;
    return true;
  }

  function sortList(list: PreparedCharacter[]): PreparedCharacter[] {
    const byNo = (a: PreparedCharacter, b: PreparedCharacter) => (a.no ?? 9999) - (b.no ?? 9999) || a.order - b.order;
    const numeric = (get: (c: PreparedCharacter) => number | null, dir: 1 | -1) => (a: PreparedCharacter, b: PreparedCharacter) => {
      const x = get(a);
      const y = get(b);
      if (x === null && y === null) return byNo(a, b);
      if (x === null) return 1;
      if (y === null) return -1;
      return dir * (x - y) || byNo(a, b);
    };
    const sorted = [...list];
    switch (state.sort) {
      case 'kana':
        sorted.sort(
          (a, b) =>
            INDEX_ROW_ORDER.indexOf(a.row) - INDEX_ROW_ORDER.indexOf(b.row) ||
            collator.compare(normalizeText(a.reading || a.name), normalizeText(b.reading || b.name)) ||
            byNo(a, b),
        );
        break;
      case 'birthday':
        sorted.sort(numeric((c) => (c.birthKey === 9999 ? null : c.birthKey), 1));
        break;
      case 'age-asc':
        sorted.sort(numeric((c) => c.age, 1));
        break;
      case 'age-desc':
        sorted.sort(numeric((c) => c.age, -1));
        break;
      case 'height-asc':
        sorted.sort(numeric((c) => c.height, 1));
        break;
      case 'height-desc':
        sorted.sort(numeric((c) => c.height, -1));
        break;
      default:
        sorted.sort(byNo);
    }
    return sorted;
  }

  const count = (names: string[], skipKey: keyof Skip, test: (c: PreparedCharacter, n: string) => boolean) =>
    new Map(names.map((n) => [n, chars.filter((c) => test(c, n) && matches(c, { [skipKey]: true })).length]));

  function renderFilters(): void {
    renderKanaIndex({
      indexEl,
      kanaEl,
      items: chars,
      row: state.row,
      kana: state.kana,
      matchesWithoutIndex: (c) => matches(c, { index: true }),
      matchesWithoutKana: (c) => matches(c, { kana: true }),
    });

    const attrCount = count(attributeNames, 'attributes', (c, n) => c.attribute === n);
    attrsEl.innerHTML = attributeNames
      .map(
        (n) =>
          `<button type="button" class="chip" data-attribute="${esc(n)}" aria-pressed="${state.attributes.has(n)}">${esc(n)}<span class="ml-1 text-[10px] opacity-60">${attrCount.get(n)}</span></button>`,
      )
      .join('');

    const unitCount = count(unitNames, 'units', (c, n) => c.units.includes(n));
    unitsEl.innerHTML = unitNames
      .map(
        (n) =>
          `<button type="button" class="chip" data-unit="${esc(n)}" aria-pressed="${state.units.has(n)}">${esc(n)}<span class="ml-1 text-[10px] opacity-60">${unitCount.get(n)}</span></button>`,
      )
      .join('');

    const bloodCount = count(bloodNames, 'bloods', (c, n) => c.bloodType === n);
    bloodsEl.innerHTML = bloodNames
      .map(
        (n) =>
          `<button type="button" class="chip" data-blood="${esc(n)}" aria-pressed="${state.bloods.has(n)}">${esc(n)}型<span class="ml-1 text-[10px] opacity-60">${bloodCount.get(n)}</span></button>`,
      )
      .join('');
  }

  function cardHtml(c: PreparedCharacter): string {
    const img = c.thumbnail || c.image || c.icon;
    const badge = (label: string, color: string | undefined) =>
      `<span class="inline-flex max-w-full items-center truncate rounded-full border px-2 py-0.5 text-[10px] leading-none ${categoryClass(color)}">${esc(label)}</span>`;
    const labelled = (label: string, valueHtml: string) =>
      `<span class="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5"><span class="shrink-0 text-[10px] text-stone-400">${label}</span>${valueHtml}</span>`;
    const text = (label: string, value: string) => (value ? labelled(label, `<span class="min-w-0 break-words text-stone-700">${esc(value)}</span>`) : '');
    const unitRow = c.units.length ? labelled('ユニット', c.units.map((u) => badge(u, unitColor.get(u))).join('')) : '';
    const attrRow = c.attribute ? labelled('属性', badge(c.attribute, attrColor.get(c.attribute))) : '';
    const rows = [
      unitRow,
      attrRow,
      text('CV', stripLinks(cvText(c))),
      text('誕生日', birthdayLine(c)),
      text('身長・体重', bodyText(c).replace(/身長 |体重 /g, '')),
      text('血液型・利き手', [bloodText(c), c.handedness].filter(Boolean).join(' / ')),
      text('出身地', c.birthplace),
    ].filter(Boolean);
    return `<li>
  <a href="${esc(withBase(`/characters/${encodeURIComponent(c.id)}/`))}" class="card group flex h-full flex-col overflow-hidden no-underline transition hover:-translate-y-0.5 hover:border-accent-300 hover:shadow">
    <span class="relative block bg-stone-50 px-3 pt-3">
      <span class="relative mx-auto block aspect-square w-4/5 overflow-hidden rounded-lg bg-stone-100">
        ${img ? `<img src="${esc(resolveImageUrl(img))}" alt="" width="360" height="360" loading="lazy" decoding="async" class="h-full w-full object-cover" />` : ''}
      </span>
      ${c.no !== null && c.hasIdolNo ? `<span class="absolute left-1.5 top-1.5 rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-medium text-stone-600">No.${c.no}</span>` : ''}
      ${c.isUnitLeader ? '<span class="absolute right-1.5 top-1.5 rounded bg-accent-600/90 px-1.5 py-0.5 text-[10px] font-medium text-white">リーダー</span>' : ''}
    </span>
    <span class="flex flex-1 flex-col gap-1 p-3">
      ${c.reading ? `<span class="block truncate text-[10px] text-stone-500">${esc(c.reading)}</span>` : ''}
      <span class="block text-sm font-bold leading-snug text-stone-900 group-hover:text-accent-800">${esc(c.name)}</span>
      ${c.copy ? `<span class="line-clamp-2 text-[11px] leading-snug text-stone-500">${esc(stripLinks(c.copy))}</span>` : ''}
      ${rows.length ? `<span class="mt-1 flex flex-col gap-1 text-[11px] leading-snug">${rows.join('')}</span>` : ''}
    </span>
  </a>
</li>`;
  }

  function render(scrollToTop = false): void {
    const list = sortList(chars.filter((c) => matches(c)));
    const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
    state.page = Math.min(state.page, totalPages);
    const start = (state.page - 1) * pageSize;
    const pageInfo = totalPages > 1 ? `(${state.page} / ${totalPages} ページ)` : '';
    countEl.textContent =
      list.length === chars.length
        ? `全 ${chars.length} 人${pageInfo}`
        : `${list.length} 人ヒット(全 ${chars.length} 人)${pageInfo}`;

    gridEl.innerHTML = list.slice(start, start + pageSize).map(cardHtml).join('');
    emptyEl.classList.toggle('hidden', list.length > 0);
    renderFilters();
    renderPager(pagerEl, state.page, totalPages);
    writeUrl();
    if (scrollToTop) searchEl.closest('section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  searchEl.addEventListener('input', () => {
    state.q = searchEl.value.trim();
    state.page = 1;
    render();
  });
  kindEl.addEventListener('change', () => {
    state.kind = kindEl.value as CharacterKind | '';
    state.page = 1;
    render();
  });
  monthEl.addEventListener('change', () => {
    state.month = monthEl.value;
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
  const bind = (el: HTMLElement, attr: string, pick: () => Set<string>) =>
    el.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>(`[data-${attr}]`);
      const value = btn?.dataset[attr];
      if (!value) return;
      toggleSet(pick(), value);
      state.page = 1;
      render();
    });
  bind(attrsEl, 'attribute', () => state.attributes);
  bind(unitsEl, 'unit', () => state.units);
  bind(bloodsEl, 'blood', () => state.bloods);
  pagerEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-page]');
    if (!btn || btn.disabled) return;
    state.page = Number(btn.dataset.page) || 1;
    render(true);
  });
  resetEl.addEventListener('click', () => {
    Object.assign(state, {
      q: '',
      row: '',
      kana: '',
      kind: '',
      month: '',
      sort: 'no' as SortKey,
      page: 1,
    });
    state.attributes.clear();
    state.units.clear();
    state.bloods.clear();
    searchEl.value = '';
    kindEl.value = '';
    monthEl.value = '';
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
