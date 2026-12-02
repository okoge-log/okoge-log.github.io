import { siteConfig } from '../config/site';
import sampleCallTable from '../data/call-table.sample.json';
import { normalizeCallTable } from '../lib/normalize';
import type { CallEntry } from '../lib/types';

type View = 'matrix' | 'list';

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} が見つかりません`);
  return el as T;
};

async function loadEntries(): Promise<{ entries: CallEntry[]; error?: string }> {
  if (!siteConfig.callTableApiUrl) return { entries: normalizeCallTable(sampleCallTable) };
  try {
    const res = await fetch(siteConfig.callTableApiUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { entries: normalizeCallTable(await res.json()) };
  } catch (e) {
    console.error(e);
    return {
      entries: normalizeCallTable(sampleCallTable),
      error: 'データの取得に失敗したため、サンプルデータを表示しています。時間をおいて再読み込みしてください。',
    };
  }
}

export async function initCallTable(): Promise<void> {
  const callerEl = $<HTMLSelectElement>('ct-caller');
  const targetEl = $<HTMLSelectElement>('ct-target');
  const searchEl = $<HTMLInputElement>('ct-search');
  const countEl = $('ct-count');
  const matrixBtn = $('ct-view-matrix');
  const listBtn = $('ct-view-list');
  const resetEl = $('ct-reset');
  const matrixEl = $('ct-matrix');
  const listEl = $('ct-list');
  const emptyEl = $('ct-empty');
  const errorEl = $('ct-error');

  const { entries, error } = await loadEntries();
  if (error) {
    errorEl.textContent = error;
    errorEl.classList.remove('hidden');
  }

  // キャラクターの並びはデータ内の初出順
  const characters: string[] = [];
  for (const e of entries) for (const name of [e.caller, e.target]) if (!characters.includes(name)) characters.push(name);
  const callers = [...new Set(entries.map((e) => e.caller))];
  const targets = [...new Set(entries.map((e) => e.target))];
  const optionHtml = (names: string[]) => names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
  callerEl.insertAdjacentHTML('beforeend', optionHtml(callers));
  targetEl.insertAdjacentHTML('beforeend', optionHtml(targets));

  const state = { caller: '', target: '', q: '', view: 'matrix' as View };

  const p = new URLSearchParams(location.search);
  state.caller = callers.includes(p.get('caller') ?? '') ? (p.get('caller') as string) : '';
  state.target = targets.includes(p.get('target') ?? '') ? (p.get('target') as string) : '';
  state.q = p.get('q') ?? '';
  state.view = p.get('view') === 'list' ? 'list' : 'matrix';
  callerEl.value = state.caller;
  targetEl.value = state.target;
  searchEl.value = state.q;

  function writeUrl(): void {
    const params = new URLSearchParams();
    if (state.caller) params.set('caller', state.caller);
    if (state.target) params.set('target', state.target);
    if (state.q) params.set('q', state.q);
    if (state.view === 'list') params.set('view', 'list');
    const qs = params.toString();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
  }

  function filtered(): CallEntry[] {
    const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    return entries.filter((e) => {
      if (state.caller && e.caller !== state.caller) return false;
      if (state.target && e.target !== state.target) return false;
      if (words.length) {
        const hay = [e.caller, e.target, e.callName, e.firstPerson ?? '', e.note ?? ''].join(' ').toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return true;
    });
  }

  function renderMatrix(list: CallEntry[]): string {
    const rows = characters.filter((c) => list.some((e) => e.caller === c));
    const cols = characters.filter((c) => list.some((e) => e.target === c));
    const head = cols.map((c) => `<th scope="col" class="whitespace-nowrap bg-accent-50 px-4 py-3 text-left font-bold text-accent-800">${esc(c)}<span class="block text-xs font-normal text-stone-500">に対して</span></th>`).join('');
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
                  `<span class="block font-medium text-stone-900">${esc(h.callName)}</span>${
                    h.note ? `<span class="block text-xs text-stone-500">${esc(h.note)}</span>` : ''
                  }`,
              )
              .join('')}</td>`;
          })
          .join('');
        return `<tr class="border-t border-stone-200"><th scope="row" class="sticky left-0 whitespace-nowrap bg-accent-50 px-4 py-3 text-left font-bold text-accent-800">${esc(row)}${
          firstPersons.length ? `<span class="block text-xs font-normal text-stone-500">一人称: ${esc(firstPersons.join(' / '))}</span>` : ''
        }</th>${cells}</tr>`;
      })
      .join('');
    return `<table class="min-w-full text-sm"><caption class="sr-only">縦軸が呼ぶキャラ、横軸が呼ばれるキャラの呼称マトリクス</caption><thead><tr><th scope="col" class="sticky left-0 bg-accent-100 px-4 py-3 text-left text-xs font-medium text-stone-600">呼ぶ側 ＼ 呼ばれる側</th>${head}</tr></thead><tbody>${body}</tbody></table>`;
  }

  function renderList(list: CallEntry[]): string {
    return `<ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">${list
      .map(
        (e) => `<li class="card p-4">
  <p class="text-sm text-stone-600"><span class="font-bold text-accent-800">${esc(e.caller)}</span> → <span class="font-bold text-accent-800">${esc(e.target)}</span></p>
  <p class="mt-1 text-lg font-bold text-stone-900">${esc(e.callName)}</p>
  ${e.firstPerson ? `<p class="mt-1 text-xs text-stone-600">一人称: ${esc(e.firstPerson)}</p>` : ''}
  ${e.note ? `<p class="mt-1 text-xs text-stone-500">${esc(e.note)}</p>` : ''}
</li>`,
      )
      .join('')}</ul>`;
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
    matrixEl.innerHTML = isMatrix && list.length ? renderMatrix(list) : '';
    listEl.innerHTML = !isMatrix && list.length ? renderList(list) : '';
    writeUrl();
  }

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
  matrixBtn.addEventListener('click', () => {
    state.view = 'matrix';
    render();
  });
  listBtn.addEventListener('click', () => {
    state.view = 'list';
    render();
  });
  resetEl.addEventListener('click', () => {
    state.caller = state.target = state.q = '';
    callerEl.value = targetEl.value = searchEl.value = '';
    render();
  });

  render();
}
