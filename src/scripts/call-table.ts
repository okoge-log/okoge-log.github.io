import { siteConfig } from '../config/site';
import sampleCallTable from '../data/call-table.sample.json';
import { resolveImageUrl } from '../lib/image';
import { normalizeCallTable, normalizeCallTableBundle } from '../lib/normalize';
import type { CallEntry, CallTableBundle, CallTableCharacter } from '../lib/types';

type View = 'matrix' | 'list';

const COPY_ICON =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" class="h-3.5 w-3.5" aria-hidden="true">' +
  '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/>' +
  '<path d="M10.5 3.5v-1a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h1"/></svg>';

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} が見つかりません`);
  return el as T;
};

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 非セキュア環境等は execCommand へフォールバック
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

async function loadBundle(): Promise<{ bundle: CallTableBundle; error?: string }> {
  if (!siteConfig.callTableApiUrl) {
    return { bundle: { items: normalizeCallTable(sampleCallTable) } };
  }
  try {
    const res = await fetch(siteConfig.callTableApiUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw = await res.json();
    if (raw && typeof raw === 'object' && !Array.isArray(raw) && (raw as { error?: boolean }).error) {
      throw new Error((raw as { message?: string }).message || 'GAS API エラー');
    }
    return { bundle: normalizeCallTableBundle(raw) };
  } catch (e) {
    console.error(e);
    return {
      bundle: { items: normalizeCallTable(sampleCallTable) },
      error: 'データの取得に失敗したため、サンプルデータを表示しています。時間をおいて再読み込みしてください。',
    };
  }
}

export async function initCallTable(): Promise<void> {
  const metaFiltersEl = $('ct-meta-filters');
  const brandEl = $<HTMLSelectElement>('ct-brand');
  const unitEl = $<HTMLSelectElement>('ct-unit');
  const callerEl = $<HTMLSelectElement>('ct-caller');
  const targetEl = $<HTMLSelectElement>('ct-target');
  const searchEl = $<HTMLInputElement>('ct-search');
  const countEl = $('ct-count');
  const freezeEl = $<HTMLInputElement>('ct-freeze');
  const showCopyEl = $<HTMLInputElement>('ct-show-copy');
  const matrixBtn = $('ct-view-matrix');
  const listBtn = $('ct-view-list');
  const resetEl = $('ct-reset');
  const matrixEl = $('ct-matrix');
  const listEl = $('ct-list');
  const emptyEl = $('ct-empty');
  const errorEl = $('ct-error');
  const toastEl = $('ct-toast');

  const { bundle, error } = await loadBundle();
  if (error) {
    errorEl.textContent = error;
    errorEl.classList.remove('hidden');
  }

  const entries = bundle.items;
  const charList = bundle.characters ?? [];
  const masters = bundle.masters;
  const charByName = new Map<string, CallTableCharacter>(charList.map((c) => [c.name, c]));
  const hasMeta = Boolean(masters && (masters.brands.length > 0 || masters.units.length > 0));

  // キャラクターの並び: メタ情報があればキャラクター順、なければデータ内の初出順
  const characters: string[] = [];
  for (const c of charList) if (!characters.includes(c.name)) characters.push(c.name);
  for (const e of entries) {
    for (const name of [e.caller, e.target]) {
      if (!characters.includes(name)) characters.push(name);
    }
  }
  const callers = [...new Set(entries.map((e) => e.caller))];
  const targets = [...new Set(entries.map((e) => e.target))];
  const optionHtml = (names: string[]) => names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
  callerEl.insertAdjacentHTML('beforeend', optionHtml(callers));
  targetEl.insertAdjacentHTML('beforeend', optionHtml(targets));

  if (hasMeta && masters) {
    metaFiltersEl.classList.remove('hidden');
    brandEl.insertAdjacentHTML(
      'beforeend',
      masters.brands.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join(''),
    );
  }

  function fillUnitOptions(brandId: string): void {
    if (!masters) return;
    const prev = unitEl.value;
    const visibleUnits = brandId
      ? masters.units.filter((u) => u.brandIds.includes(brandId))
      : masters.units;
    unitEl.innerHTML =
      '<option value="">すべてのユニット</option>' +
      visibleUnits.map((u) => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('');
    unitEl.value = visibleUnits.some((u) => u.id === prev) ? prev : '';
  }

  const state = {
    brand: '',
    unit: '',
    caller: '',
    target: '',
    q: '',
    view: 'matrix' as View,
    freeze: true,
    showCopy: true,
  };

  const p = new URLSearchParams(location.search);
  if (hasMeta && masters) {
    const bParam = p.get('brand') ?? '';
    state.brand = masters.brands.some((b) => b.id === bParam) ? bParam : '';
    brandEl.value = state.brand;
    fillUnitOptions(state.brand);
    const uParam = p.get('unit') ?? '';
    state.unit = masters.units.some((u) => u.id === uParam) ? uParam : '';
    unitEl.value = state.unit;
  }
  state.caller = callers.includes(p.get('caller') ?? '') ? (p.get('caller') as string) : '';
  state.target = targets.includes(p.get('target') ?? '') ? (p.get('target') as string) : '';
  state.q = p.get('q') ?? '';
  state.view = p.get('view') === 'list' ? 'list' : 'matrix';
  callerEl.value = state.caller;
  targetEl.value = state.target;
  searchEl.value = state.q;

  let toastTimer: number | undefined;
  function showToast(message: string): void {
    toastEl.textContent = message;
    toastEl.classList.remove('opacity-0');
    toastEl.classList.add('opacity-100');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove('opacity-100');
      toastEl.classList.add('opacity-0');
    }, 1500);
  }

  function writeUrl(): void {
    const params = new URLSearchParams();
    if (state.brand) params.set('brand', state.brand);
    if (state.unit) params.set('unit', state.unit);
    if (state.caller) params.set('caller', state.caller);
    if (state.target) params.set('target', state.target);
    if (state.q) params.set('q', state.q);
    if (state.view === 'list') params.set('view', 'list');
    const qs = params.toString();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
  }

  function matchesMeta(name: string): boolean {
    if (!state.brand && !state.unit) return true;
    const ch = charByName.get(name);
    if (!ch) return false;
    if (state.brand && !ch.brandIds.includes(state.brand)) return false;
    if (state.unit && !ch.unitIds.includes(state.unit)) return false;
    return true;
  }

  function filtered(): CallEntry[] {
    const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    return entries.filter((e) => {
      if ((state.brand || state.unit) && !matchesMeta(e.caller) && !matchesMeta(e.target)) return false;
      if (state.caller && e.caller !== state.caller) return false;
      if (state.target && e.target !== state.target) return false;
      if (words.length) {
        const hay = [e.caller, e.target, e.callName, e.firstPerson ?? '', e.note ?? ''].join(' ').toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return true;
    });
  }

  function ageDiffText(callerName: string, targetName: string): string {
    const a = charByName.get(callerName)?.age;
    const b = charByName.get(targetName)?.age;
    if (typeof a !== 'number' || typeof b !== 'number' || callerName === targetName) return '';
    const rel = a > b ? '年下' : a < b ? '年上' : '同年齢';
    const op = a > b ? '>' : a < b ? '<' : '=';
    return `${a}歳 ${op} ${b}歳（${rel}）`;
  }

  function thumbHtml(name: string): string {
    const thumb = charByName.get(name)?.thumb;
    if (!thumb) return '';
    const src = resolveImageUrl(thumb);
    return `<img src="${esc(src)}" alt="" loading="lazy" class="h-6 w-6 shrink-0 rounded-full bg-stone-100 object-cover" />`;
  }

  function copyBtnHtml(text: string): string {
    if (!state.showCopy) return '';
    return `<button type="button" class="ct-copy inline-flex shrink-0 items-center justify-center rounded p-1 text-stone-400 transition hover:bg-stone-100 hover:text-stone-700" data-copy="${esc(text)}" title="「${esc(text)}」をコピー" aria-label="「${esc(text)}」をコピー">${COPY_ICON}</button>`;
  }

  function renderMatrix(list: CallEntry[]): string {
    const rows = characters.filter((c) => list.some((e) => e.caller === c));
    const cols = characters.filter((c) => list.some((e) => e.target === c));
    const headSticky = state.freeze ? 'sticky top-0 z-10' : '';
    const cornerSticky = state.freeze ? 'sticky top-0 left-0 z-20' : '';
    const rowSticky = state.freeze ? 'sticky left-0 z-10' : '';

    const head = cols
      .map(
        (c) =>
          `<th scope="col" class="${headSticky} whitespace-nowrap border-b border-stone-200 bg-accent-50 px-4 py-3 text-left font-bold text-accent-800"><span class="inline-flex items-center gap-1.5">${thumbHtml(c)}<span>${esc(c)}</span></span><span class="block text-xs font-normal text-stone-500">に対して</span></th>`,
      )
      .join('');
    const body = rows
      .map((row) => {
        const mine = list.filter((e) => e.caller === row);
        const firstPersons = [...new Set(mine.map((e) => e.firstPerson).filter((v): v is string => !!v))];
        const cells = cols
          .map((col) => {
            const hits = mine.filter((e) => e.target === col);
            if (hits.length === 0) return '<td class="px-4 py-3 text-stone-300">—</td>';
            return `<td class="px-4 py-3 align-top">${hits
              .map(
                (h) =>
                  `<div class="mb-1 last:mb-0"><span class="inline-flex items-center gap-1"><span class="font-medium text-stone-900">${esc(h.callName)}</span>${copyBtnHtml(h.callName)}</span>${
                    h.note ? `<span class="block whitespace-pre-line text-xs text-stone-500">${esc(h.note)}</span>` : ''
                  }</div>`,
              )
              .join('')}</td>`;
          })
          .join('');
        return `<tr class="border-t border-stone-200"><th scope="row" class="${rowSticky} whitespace-nowrap border-r border-stone-200 bg-accent-50 px-4 py-3 text-left font-bold text-accent-800"><span class="inline-flex items-center gap-1.5">${thumbHtml(row)}<span>${esc(row)}</span></span>${
          firstPersons.length ? `<span class="block text-xs font-normal text-stone-500">一人称: ${esc(firstPersons.join(' / '))}</span>` : ''
        }</th>${cells}</tr>`;
      })
      .join('');
    return `<table class="min-w-full border-separate border-spacing-0 text-sm"><caption class="sr-only">縦軸が呼ぶキャラ、横軸が呼ばれるキャラの呼称マトリクス</caption><thead><tr><th scope="col" class="${cornerSticky} border-r border-b border-stone-200 bg-accent-100 px-4 py-3 text-left text-xs font-medium text-stone-600">呼ぶ側 ＼ 呼ばれる側</th>${head}</tr></thead><tbody>${body}</tbody></table>`;
  }

  function renderList(list: CallEntry[]): string {
    return `<ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">${list
      .map((e) => {
        const ageDiff = ageDiffText(e.caller, e.target);
        return `<li class="card p-4">
  <p class="flex flex-wrap items-center gap-1.5 text-sm text-stone-600"><span class="inline-flex items-center gap-1 font-bold text-accent-800">${thumbHtml(e.caller)}${esc(e.caller)}</span><span>→</span><span class="inline-flex items-center gap-1 font-bold text-accent-800">${thumbHtml(e.target)}${esc(e.target)}</span></p>
  <p class="mt-1.5 flex items-center gap-1.5"><span class="text-lg font-bold text-stone-900">${esc(e.callName)}</span>${copyBtnHtml(e.callName)}</p>
  ${e.firstPerson ? `<p class="mt-1 text-xs text-stone-600">一人称: ${esc(e.firstPerson)}</p>` : ''}
  ${ageDiff ? `<p class="mt-1 text-xs text-stone-500">年齢: ${esc(ageDiff)}</p>` : ''}
  ${e.note ? `<p class="mt-1 whitespace-pre-line text-xs text-stone-500">${esc(e.note)}</p>` : ''}
</li>`;
      })
      .join('')}</ul>`;
  }

  function applyFreezeWrap(): void {
    matrixEl.classList.toggle('max-h-[75vh]', state.freeze);
    matrixEl.classList.toggle('overflow-auto', state.freeze);
    matrixEl.classList.toggle('overflow-x-auto', !state.freeze);
  }

  function render(): void {
    const list = filtered();
    countEl.textContent = `${list.length} 件(全 ${entries.length} 件)`;
    emptyEl.classList.toggle('hidden', list.length > 0);
    const isMatrix = state.view === 'matrix';
    matrixBtn.setAttribute('aria-pressed', String(isMatrix));
    listBtn.setAttribute('aria-pressed', String(!isMatrix));
    matrixEl.classList.toggle('hidden', !isMatrix || list.length === 0);
    listEl.classList.toggle('hidden', isMatrix || list.length === 0);
    applyFreezeWrap();
    matrixEl.innerHTML = isMatrix && list.length ? renderMatrix(list) : '';
    listEl.innerHTML = !isMatrix && list.length ? renderList(list) : '';
    writeUrl();
  }

  async function handleCopyClick(e: Event): Promise<void> {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.ct-copy');
    if (!btn) return;
    const text = btn.dataset.copy ?? '';
    const ok = await copyText(text);
    const shortText = text.length > 28 ? `${text.slice(0, 28)}…` : text;
    showToast(ok ? `コピーしました: ${shortText}` : 'コピーできませんでした');
  }

  matrixEl.addEventListener('click', handleCopyClick);
  listEl.addEventListener('click', handleCopyClick);

  brandEl.addEventListener('change', () => {
    state.brand = brandEl.value;
    fillUnitOptions(state.brand);
    state.unit = unitEl.value;
    render();
  });
  unitEl.addEventListener('change', () => {
    state.unit = unitEl.value;
    render();
  });
  callerEl.addEventListener('change', () => {
    state.caller = callerEl.value;
    render();
  });
  targetEl.addEventListener('change', () => {
    state.target = targetEl.value;
    render();
  });
  searchEl.addEventListener('input', () => {
    state.q = searchEl.value.trim();
    render();
  });
  freezeEl.addEventListener('change', () => {
    state.freeze = freezeEl.checked;
    render();
  });
  showCopyEl.addEventListener('change', () => {
    state.showCopy = showCopyEl.checked;
    render();
  });
  matrixBtn.addEventListener('click', () => {
    state.view = 'matrix';
    render();
  });
  listBtn.addEventListener('click', () => {
    state.view = 'list';
    render();
  });
  resetEl.addEventListener('click', () => {
    state.brand = state.unit = state.caller = state.target = state.q = '';
    brandEl.value = '';
    fillUnitOptions('');
    unitEl.value = callerEl.value = targetEl.value = searchEl.value = '';
    render();
  });

  render();
}
