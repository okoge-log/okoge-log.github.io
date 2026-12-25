import { siteConfig } from '../config/site';
import { bloodText, birthdayLine, bodyText, cvText } from '../lib/character-fields';
import {
  KIND_LABELS,
  KIND_ORDER,
  type CharacterKind,
  type PreparedCharacter,
  loadCharacterMeta,
  loadCharactersClient,
  STAFF_UNIT,
  loadUnitsClient,
  prepareCharacters,
} from '../lib/characters';
import { resolveImageUrl } from '../lib/image';
import { normalizeText } from '../lib/kana';
import { encodeSortParam, rulesFromSortParam, type SortDir, type SortKeyDef, type SortRule } from '../lib/notion-sort';
import { colorDotHtml, personalColor, unitPaletteColor } from '../lib/palette';
import { CHARACTER_CHIP_CLASS, UNIT_CHIP_CLASS, characterSearchLabel, unitSearchLabel } from '../lib/search-chip';
import { stripLinks } from '../lib/rich-text';
import { createProgressiveView } from '../lib/progressive-view';
import { withBase } from '../lib/url';
import {
  $,
  collator,
  copyCurrentUrl,
  detailOpenAttr,
  esc,
  progressiveOptions,
  returnToListTop,
  toggleSet,
} from './list-ui';
import { createNotionSortPopup } from './notion-sort-popup';

const SORT_KEYS: readonly SortKeyDef[] = [
  { id: 'no', label: 'アイドルNo', type: 'number' },
  { id: 'age', label: '年齢', type: 'number' },
  { id: 'height', label: '身長', type: 'number' },
];
const DEFAULT_RULES: readonly SortRule[] = [{ key: 'no', dir: 'asc' }];
type ViewKey = 'detail' | 'age' | 'height';

const viewOf = (rules: readonly SortRule[]): ViewKey =>
  rules[0]?.key === 'age' ? 'age' : rules[0]?.key === 'height' ? 'height' : 'detail';

function rulesFromLocation(p: URLSearchParams): SortRule[] {
  const view = p.get('view');
  const raw = p.get('sort') ?? '';
  const legacy = raw.match(/^(no|age|height)-(asc|desc)$/);
  let rules: SortRule[];
  if (legacy) rules = [{ key: legacy[1], dir: legacy[2] as SortDir }];
  else if (raw === 'no') rules = [{ key: 'no', dir: 'asc' }];
  else rules = rulesFromSortParam(raw, SORT_KEYS, DEFAULT_RULES);
  if (view === 'age' || view === 'height') {
    if (rules[0]?.key === view) return rules;
    return [{ key: view, dir: 'asc' }];
  }
  if (view === 'simple') {
    const key = rules[0]?.key === 'height' || rules[0]?.key === 'age' ? rules[0].key : 'age';
    return [{ key, dir: rules[0]?.dir ?? 'asc' }];
  }
  if (view === 'detail' && rules[0]?.key !== 'no') return [{ key: 'no', dir: 'asc' }];
  return rules.length ? rules : DEFAULT_RULES.map((r) => ({ ...r }));
}

interface State {
  q: string;
  characters: Set<string>;
  attributes: Set<string>;
  units: Set<string>;
  bloods: Set<string>;
  hands: Set<string>;
  kind: CharacterKind | '';
  month: string;
  place: string;
  rules: SortRule[];
  view: ViewKey;
}

export async function initCharacters(): Promise<void> {
  const searchEl = $<HTMLInputElement>('c-search');
  const kindEl = $<HTMLSelectElement>('c-kind');
  const monthEl = $<HTMLSelectElement>('c-month');
  const placeEl = $<HTMLSelectElement>('c-place');
  const charsEl = $('c-characters');
  const viewEl = $('c-view');
  const attrsEl = $('c-attributes');
  const unitsEl = $('c-units');
  const bloodsEl = $('c-bloods');
  const handsEl = $('c-hands');
  const copyEl = $<HTMLButtonElement>('c-copy');
  const resetEl = $('c-reset');
  const gridEl = $('c-grid');
  const emptyEl = $('c-empty');
  const errorEl = $('c-error');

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
  const bloodKey = (value: string) => value.replace(/型$/, '');
  const bloodOrder = ['A', 'B', 'O', 'AB', '不明'];
  const bloodSeen = [...new Set(chars.map((c) => bloodKey(c.bloodType)).filter(Boolean))];
  const bloodNames = [
    ...bloodOrder.filter((n) => bloodSeen.includes(n)),
    ...bloodSeen.filter((n) => !bloodOrder.includes(n)).sort(collator.compare),
  ];
  const bloodLabel = (name: string) => (name === '不明' ? '不明' : `${name}型`);
  const handOrder = ['右利き', '左利き', '両利き'];
  const handNames = [
    ...handOrder.filter((n) => chars.some((c) => c.handedness === n)),
    ...[...new Set(chars.map((c) => c.handedness).filter(Boolean))].filter((n) => !handOrder.includes(n)).sort(collator.compare),
  ];
  const places = [...new Set(chars.map((c) => c.birthplace).filter(Boolean))].sort(collator.compare);
  const byNo = (a: PreparedCharacter, b: PreparedCharacter) => (a.no ?? 9999) - (b.no ?? 9999) || a.order - b.order;
  const characterNames = [...chars].sort(byNo).map((c) => c.name);
  const iconOf = new Map(chars.map((c) => [c.name, c.icon || c.thumbnail || c.image]));
  const kinds = KIND_ORDER.filter((k) => chars.some((c) => c.kind === k));

  kindEl.insertAdjacentHTML('beforeend', kinds.map((k) => `<option value="${k}">${KIND_LABELS[k]}</option>`).join(''));
  const months = [...new Set(chars.map((c) => c.birthMonth).filter((m): m is number => !!m))].sort((a, b) => a - b);
  monthEl.insertAdjacentHTML('beforeend', months.map((m) => `<option value="${m}">${m}月生まれ</option>`).join(''));
  placeEl.insertAdjacentHTML('beforeend', places.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join(''));

  const state: State = {
    q: '',
    characters: new Set(),
    attributes: new Set(),
    units: new Set(),
    bloods: new Set(),
    hands: new Set(),
    kind: '',
    month: '',
    place: '',
    rules: DEFAULT_RULES.map((r) => ({ ...r })),
    view: 'detail',
  };

  function readUrl(): void {
    const p = new URLSearchParams(location.search);
    const list = (key: string) => (p.get(key) ?? '').split(',').filter(Boolean);
    state.q = p.get('q') ?? '';
    state.characters = new Set(list('character').filter((n) => characterNames.includes(n)));
    state.attributes = new Set(list('attribute').filter((a) => attributeNames.includes(a)));
    state.units = new Set(list('unit').filter((u) => unitNames.includes(u)));
    state.bloods = new Set(list('blood').filter((b) => bloodNames.includes(b)));
    state.hands = new Set(list('hand').filter((h) => handNames.includes(h)));
    const kind = p.get('kind') as CharacterKind | null;
    state.kind = kind && kinds.includes(kind) ? kind : '';
    const month = p.get('month') ?? '';
    state.month = months.map(String).includes(month) ? month : '';
    const place = p.get('place') ?? '';
    state.place = places.includes(place) ? place : '';
    state.rules = rulesFromLocation(p);
    state.view = viewOf(state.rules);
    searchEl.value = state.q;
    kindEl.value = state.kind;
    monthEl.value = state.month;
    placeEl.value = state.place;
  }

  function buildQuery(): string {
    const p = new URLSearchParams();
    const set = (k: string, v: string) => v && p.set(k, v);
    set('q', state.q);
    set('character', [...state.characters].join(','));
    set('attribute', [...state.attributes].join(','));
    set('unit', [...state.units].join(','));
    set('blood', [...state.bloods].join(','));
    set('hand', [...state.hands].join(','));
    set('kind', state.kind);
    set('month', state.month);
    set('place', state.place);
    const sort = encodeSortParam(state.rules, DEFAULT_RULES);
    if (sort) p.set('sort', sort);
    if (state.view !== 'detail') p.set('view', state.view);
    return p.toString();
  }

  function writeUrl(): void {
    const qs = buildQuery();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
  }

  function matches(item: PreparedCharacter): boolean {
    if (state.characters.size > 0 && !state.characters.has(item.name)) return false;
    if (state.attributes.size > 0 && !state.attributes.has(item.attribute)) return false;
    if (state.units.size > 0 && !item.units.some((u) => state.units.has(u))) return false;
    if (state.bloods.size > 0 && !state.bloods.has(bloodKey(item.bloodType))) return false;
    if (state.hands.size > 0 && !state.hands.has(item.handedness)) return false;
    if (state.kind && item.kind !== state.kind) return false;
    if (state.month && String(item.birthMonth ?? '') !== state.month) return false;
    if (state.place && item.birthplace !== state.place) return false;
    const words = normalizeText(state.q).split(/\s+/).filter(Boolean);
    if (words.length > 0 && !words.every((w) => item.haystack.includes(w))) return false;
    return true;
  }

  function sortList(list: PreparedCharacter[]): PreparedCharacter[] {
    const rules = state.rules.length ? state.rules : DEFAULT_RULES;
    const metric = (c: PreparedCharacter, key: string): number | null =>
      key === 'age' ? c.age : key === 'height' ? c.height : c.no;
    const sorted = [...list];
    sorted.sort((a, b) => {
      for (const rule of rules) {
        const x = metric(a, rule.key);
        const y = metric(b, rule.key);
        if (x === null && y === null) continue;
        if (x === null) return 1;
        if (y === null) return -1;
        const diff = (rule.dir === 'desc' ? -1 : 1) * (x - y);
        if (diff) return diff;
      }
      return byNo(a, b);
    });
    return sorted;
  }

  const summaryEl = $('c-summary');

  function renderSummary(): void {
    const parts: string[] = [];
    if (state.q) parts.push(`キーワード: ${esc(state.q)}`);
    if (state.characters.size) parts.push(`キャラクター: ${[...state.characters].map(esc).join('、')}`);
    if (state.units.size) parts.push(`ユニット: ${[...state.units].map(esc).join('、')}`);
    if (state.attributes.size) parts.push(`属性: ${[...state.attributes].map(esc).join('、')}`);
    if (state.bloods.size) parts.push(`血液型: ${[...state.bloods].map((b) => esc(bloodLabel(b))).join('、')}`);
    if (state.hands.size) parts.push(`利き手: ${[...state.hands].map(esc).join('、')}`);
    if (state.kind) parts.push(`カテゴリ: ${esc(KIND_LABELS[state.kind])}`);
    if (state.month) parts.push(`誕生月: ${esc(`${state.month}月生まれ`)}`);
    if (state.place) parts.push(`出身地: ${esc(state.place)}`);
    summaryEl.innerHTML = parts.length
      ? parts.map((x) => `<span class="chip max-w-full !cursor-default whitespace-normal !py-0.5 hover:!border-stone-300 hover:!bg-white hover:!text-stone-600">${x}</span>`).join('')
      : '<span class="text-xs text-stone-500">絞り込み条件なし</span>';
  }

  function renderFilters(): void {
    charsEl.innerHTML = characterNames
      .map(
        (n) =>
          `<button type="button" class="chip ${CHARACTER_CHIP_CLASS}" data-character="${esc(n)}" aria-pressed="${state.characters.has(n)}">${characterSearchLabel(n, iconOf.get(n) ?? '')}</button>`,
      )
      .join('');

    attrsEl.innerHTML = attributeNames
      .map(
        (n) =>
          `<button type="button" class="chip" data-attribute="${esc(n)}" aria-pressed="${state.attributes.has(n)}">${esc(n)}</button>`,
      )
      .join('');

    unitsEl.innerHTML = unitNames
      .map(
        (n) =>
          `<button type="button" class="chip ${UNIT_CHIP_CLASS}" data-unit="${esc(n)}" aria-pressed="${state.units.has(n)}">${unitSearchLabel(n)}</button>`,
      )
      .join('');

    bloodsEl.innerHTML = bloodNames
      .map(
        (n) =>
          `<button type="button" class="chip" data-blood="${esc(n)}" aria-pressed="${state.bloods.has(n)}">${esc(bloodLabel(n))}</button>`,
      )
      .join('');

    handsEl.innerHTML = handNames
      .map(
        (n) =>
          `<button type="button" class="chip" data-hand="${esc(n)}" aria-pressed="${state.hands.has(n)}">${esc(n)}</button>`,
      )
      .join('');

    for (const b of viewEl.querySelectorAll<HTMLButtonElement>('[data-view]')) {
      const on = b.dataset.view === state.view;
      b.setAttribute('aria-pressed', String(on));
      b.className = `px-2.5 py-1.5 ${b.dataset.view === 'detail' ? '' : 'border-l border-stone-300 '}${on ? 'bg-stone-800 text-white' : 'text-stone-700'}`;
    }
  }

  let chartMax = 1;

  function cardHtml(c: PreparedCharacter): string {
    const colorUnit = c.units.find((name) => name !== STAFF_UNIT && unitPaletteColor(name)) ?? c.units.find((name) => unitPaletteColor(name)) ?? '';
    const bar = (colorUnit && unitPaletteColor(colorUnit)) || '#daefe5';
    const mine = personalColor(c.name);
    const href = esc(withBase(`/characters/${encodeURIComponent(c.id)}/`));
    const open = detailOpenAttr(c.name);
    if (state.view === 'age' || state.view === 'height') {
      const value = state.view === 'height' ? c.height : c.age;
      const unit = state.view === 'height' ? 'cm' : '歳';
      const pct = value === null ? 0 : Math.round((value / chartMax) * 1000) / 10;
      const face = c.icon || c.thumbnail || c.image;
      const label = value === null ? '—' : `${value}${unit}`;
      const fill = mine || '#a8a29e';
      return `<li>
  <a href="${href}" ${open} class="group flex items-center gap-2 rounded-lg border border-stone-200 bg-white px-2 py-1.5 no-underline hover:border-accent-300">
    <span class="block h-8 w-8 shrink-0 overflow-hidden rounded-full bg-stone-100">
      ${face ? `<img src="${esc(resolveImageUrl(face))}" alt="" width="32" height="32" loading="lazy" decoding="async" class="h-full w-full object-cover" />` : ''}
    </span>
    <span class="w-[8.5rem] shrink-0 truncate text-sm font-bold leading-tight text-stone-900 group-hover:text-accent-800">${esc(c.name)}</span>
    <span class="relative h-3 min-w-0 flex-1 overflow-hidden rounded-full bg-stone-100" aria-hidden="true">
      <span class="absolute inset-y-0 left-0 rounded-full" style="width:${pct}%;background-color:${esc(fill)}"></span>
    </span>
    <span class="w-14 shrink-0 text-right text-xs tabular-nums text-stone-700">${esc(label)}</span>
  </a>
</li>`;
    }
    const img = c.thumbnail || c.image || c.icon;
    const badge = (label: string, color: string | undefined) =>
      `<span class="inline-flex max-w-full items-center gap-1 truncate rounded-full border border-stone-200 bg-white px-2 py-0.5 text-[10px] leading-none text-stone-700">${colorDotHtml(label, color ?? '', 'inline-block h-2 w-2 shrink-0 rounded-full border')}${esc(label)}</span>`;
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
  <a href="${href}" ${open} class="card group flex h-full flex-col overflow-hidden no-underline transition hover:-translate-y-0.5 hover:border-accent-300 hover:shadow">
    <span class="block h-2.5 shrink-0" style="background-color:${esc(bar)}" aria-hidden="true"></span>
    <span class="relative block bg-stone-50 px-2 py-2">
      <span class="relative mx-auto block aspect-square w-3/5 overflow-hidden rounded-lg bg-stone-100">
        ${img ? `<img src="${esc(resolveImageUrl(img))}" alt="" width="360" height="360" loading="lazy" decoding="async" class="h-full w-full object-cover" />` : ''}
      </span>
      ${c.no !== null && c.hasIdolNo ? `<span class="absolute left-1.5 top-1.5 rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-medium text-stone-600">No.${c.no}</span>` : ''}
      ${c.isUnitLeader ? '<span class="absolute right-1.5 top-1.5 rounded bg-accent-600/90 px-1.5 py-0.5 text-[10px] font-medium text-white">リーダー</span>' : ''}
    </span>
    <span class="block h-0.5 shrink-0" style="${mine ? `background-color:${esc(mine)}` : ''}" aria-hidden="true"></span>
    <span class="flex flex-1 flex-col gap-1 p-2.5">
      <span class="flex flex-col">
        ${c.reading ? `<span class="block truncate text-[10px] leading-none text-stone-500">${esc(c.reading)}</span>` : ''}
        <span class="mt-0.5 block truncate text-sm font-bold leading-tight text-stone-900 group-hover:text-accent-800">${esc(c.name)}</span>
      </span>
      ${c.copy ? `<span class="line-clamp-2 text-[11px] leading-snug text-stone-500">${esc(stripLinks(c.copy))}</span>` : ''}
      ${rows.length ? `<span class="mt-1 flex flex-col gap-1 text-[11px] leading-snug">${rows.join('')}</span>` : ''}
    </span>
  </a>
</li>`;
  }

  let currentList: PreparedCharacter[] = [];
  const view = createProgressiveView(
    progressiveOptions('c', Number($('c-config').dataset.pageSize) || siteConfig.charactersPageSize, { unit: '人' }),
    gridEl,
    (from, to) => gridEl.insertAdjacentHTML('beforeend', currentList.slice(from, to).map(cardHtml).join('')),
  );
  let rendered = false;

  function render(): void {
    const list = sortList(chars.filter((c) => matches(c)));
    if (state.view === 'age' || state.view === 'height') {
      chartMax = list.reduce((max, c) => {
        const value = state.view === 'height' ? c.height : c.age;
        return value !== null && value > max ? value : max;
      }, 0) || 1;
    }

    gridEl.className =
      state.view === 'detail'
        ? 'grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
        : 'flex flex-col gap-1.5';
    gridEl.innerHTML = list.slice(0, view.reset(list.length)).map(cardHtml).join('');
    currentList = list;
    view.update();
    emptyEl.classList.toggle('hidden', list.length > 0);
    renderFilters();
    renderSummary();
    writeUrl();
    if (rendered) returnToListTop(searchEl, gridEl);
    rendered = true;
  }

  searchEl.addEventListener('input', () => {
    state.q = searchEl.value.trim();
    render();
  });
  kindEl.addEventListener('change', () => {
    state.kind = kindEl.value as CharacterKind | '';
    render();
  });
  monthEl.addEventListener('change', () => {
    state.month = monthEl.value;
    render();
  });
  placeEl.addEventListener('change', () => {
    state.place = placeEl.value;
    render();
  });
  const applyRules = (rules: readonly SortRule[]) => {
    state.rules = (rules.length ? rules : DEFAULT_RULES).map((r) => ({ ...r }));
    state.view = viewOf(state.rules);
  };
  const sortPopup = createNotionSortPopup({
    button: $<HTMLButtonElement>('c-sort-btn'),
    anchor: $('c-sort-wrap'),
    keys: SORT_KEYS,
    defaultRules: DEFAULT_RULES,
    onChange: (rules) => {
      applyRules(rules);
      render();
    },
  });
  viewEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-view]');
    const next = btn?.dataset.view;
    if (next !== 'detail' && next !== 'age' && next !== 'height') return;
    const key = next === 'detail' ? 'no' : next;
    const dir = state.rules.find((r) => r.key === key)?.dir ?? 'asc';
    const rules = [{ key, dir }];
    sortPopup.setRules(rules);
    applyRules(rules);
    render();
  });
  const bind = (el: HTMLElement, attr: string, pick: () => Set<string>) =>
    el.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>(`[data-${attr}]`);
      const value = btn?.dataset[attr];
      if (!value) return;
      toggleSet(pick(), value);
      render();
    });
  bind(charsEl, 'character', () => state.characters);
  bind(attrsEl, 'attribute', () => state.attributes);
  bind(unitsEl, 'unit', () => state.units);
  bind(bloodsEl, 'blood', () => state.bloods);
  bind(handsEl, 'hand', () => state.hands);
  resetEl.addEventListener('click', () => {
    Object.assign(state, {
      q: '',
      kind: '',
      month: '',
      place: '',
    });
    state.characters.clear();
    state.attributes.clear();
    state.units.clear();
    state.bloods.clear();
    state.hands.clear();
    searchEl.value = '';
    kindEl.value = '';
    monthEl.value = '';
    placeEl.value = '';
    sortPopup.setRules(DEFAULT_RULES.map((r) => ({ ...r })));
    applyRules(DEFAULT_RULES);
    render();
  });
  copyEl.addEventListener('click', () => {
    const qs = buildQuery();
    void copyCurrentUrl(copyEl, `${location.origin}${location.pathname}${qs ? `?${qs}` : ''}`, 'この条件のURLをコピー');
  });

  readUrl();
  sortPopup.setRules(state.rules);
  render();
}
