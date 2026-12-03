import { siteConfig } from '../config/site';
import sampleCallTable from '../data/call-table.sample.json';
import { normalizeCallTableDataset } from '../lib/normalize';
import type { CallEntry, CallTableCharacter, CallTableDataset } from '../lib/types';

type View = 'matrix' | 'list';

interface MatrixColumn {
  key: string;
  label: string;
  isGroup: boolean;
  members?: string[];
}

const GROUP_PREFIX = 'group:';

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} が見つかりません`);
  return el as T;
};

async function loadDataset(): Promise<{ dataset: CallTableDataset; error?: string }> {
  if (!siteConfig.callTableApiUrl) return { dataset: normalizeCallTableDataset(sampleCallTable) };
  try {
    const res = await fetch(siteConfig.callTableApiUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { dataset: normalizeCallTableDataset(await res.json()) };
  } catch (e) {
    console.error(e);
    return {
      dataset: normalizeCallTableDataset(sampleCallTable),
      error: 'データの取得に失敗したため、サンプルデータを表示しています。時間をおいて再読み込みしてください。',
    };
  }
}

export async function initCallTable(): Promise<void> {
  const brandWrapEl = document.getElementById('ct-brand-wrap');
  const brandEl = document.getElementById('ct-brand') as HTMLSelectElement | null;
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

  const { dataset, error } = await loadDataset();
  const { entries, brands, characters: charMaster } = dataset;
  if (error) {
    errorEl.textContent = error;
    errorEl.classList.remove('hidden');
  }

  const charById = new Map<string, CallTableCharacter>(charMaster.map((c) => [c.id, c]));
  const charByName = new Map<string, CallTableCharacter>();
  for (const c of charMaster) {
    if (!charByName.has(c.name)) charByName.set(c.name, c);
  }

  // 一人称マップ (A → A のレコードや firstPerson 列から補完)
  const firstPersonsByCaller = new Map<string, string[]>();
  const addFirstPerson = (caller: string, fp?: string) => {
    if (!caller || !fp) return;
    const list = firstPersonsByCaller.get(caller) ?? [];
    if (!list.includes(fp)) list.push(fp);
    firstPersonsByCaller.set(caller, list);
  };
  for (const e of entries) {
    if (e.firstPerson) addFirstPerson(e.caller, e.firstPerson);
    if (e.isSelf) addFirstPerson(e.caller, e.callName);
  }

  // キャラクター順: マスタがあれば No順、無ければデータ内の初出順
  const characters: string[] = [];
  for (const c of charMaster) {
    if (!characters.includes(c.name)) characters.push(c.name);
  }
  for (const e of entries) {
    for (const name of [e.caller, e.target]) {
      if (name && !characters.includes(name)) characters.push(name);
    }
  }

  const callers = [...new Set(entries.map((e) => e.caller).filter(Boolean))].sort(
    (a, b) => characters.indexOf(a) - characters.indexOf(b),
  );
  const targetChars = [...new Set(entries.map((e) => e.target).filter(Boolean))].sort(
    (a, b) => characters.indexOf(a) - characters.indexOf(b),
  );
  const targetGroups = [...new Set(entries.map((e) => e.targetGroup).filter((v): v is string => !!v))];

  const groupMembersMap = new Map<string, string[]>();
  for (const e of entries) {
    if (!e.targetGroup || !e.targetMembers?.length) continue;
    const prev = groupMembersMap.get(e.targetGroup) ?? [];
    groupMembersMap.set(e.targetGroup, [...new Set([...prev, ...e.targetMembers])]);
  }

  const optionHtml = (names: string[], prefix = '') =>
    names.map((n) => `<option value="${esc(`${prefix}${n}`)}">${esc(n)}</option>`).join('');

  if (brands.length > 0 && brandEl && brandWrapEl) {
    brandEl.insertAdjacentHTML(
      'beforeend',
      brands.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join(''),
    );
    brandWrapEl.classList.remove('hidden');
  }

  callerEl.insertAdjacentHTML('beforeend', optionHtml(callers));
  if (targetGroups.length > 0) {
    targetEl.insertAdjacentHTML(
      'beforeend',
      `<optgroup label="キャラクター">${optionHtml(targetChars)}</optgroup><optgroup label="グループ">${optionHtml(targetGroups, GROUP_PREFIX)}</optgroup>`,
    );
  } else {
    targetEl.insertAdjacentHTML('beforeend', optionHtml(targetChars));
  }

  const validBrandIds = new Set(brands.map((b) => b.id));
  const validTargets = new Set<string>([...targetChars, ...targetGroups.map((g) => `${GROUP_PREFIX}${g}`)]);
  const state = { brand: '', caller: '', target: '', q: '', view: 'matrix' as View };

  const p = new URLSearchParams(location.search);
  state.brand = validBrandIds.has(p.get('brand') ?? '') ? (p.get('brand') as string) : '';
  state.caller = callers.includes(p.get('caller') ?? '') ? (p.get('caller') as string) : '';
  const rawTarget = p.get('target') ?? '';
  if (validTargets.has(rawTarget)) {
    state.target = rawTarget;
  } else if (rawTarget && targetGroups.includes(rawTarget)) {
    state.target = `${GROUP_PREFIX}${rawTarget}`;
  }
  state.q = p.get('q') ?? '';
  state.view = p.get('view') === 'list' ? 'list' : 'matrix';
  if (brandEl) brandEl.value = state.brand;
  callerEl.value = state.caller;
  targetEl.value = state.target;
  searchEl.value = state.q;

  function writeUrl(): void {
    const params = new URLSearchParams();
    if (state.brand) params.set('brand', state.brand);
    if (state.caller) params.set('caller', state.caller);
    if (state.target) params.set('target', state.target);
    if (state.q) params.set('q', state.q);
    if (state.view === 'list') params.set('view', 'list');
    const qs = params.toString();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
  }

  function matchesBrand(e: CallEntry, brandId: string): boolean {
    const callerMeta = (e.callerId && charById.get(e.callerId)) || charByName.get(e.caller);
    if (callerMeta?.brandIds.includes(brandId)) return true;
    const targetMeta = (e.targetId && charById.get(e.targetId)) || charByName.get(e.target);
    if (targetMeta?.brandIds.includes(brandId)) return true;
    if (e.targetIds?.some((cid) => charById.get(cid)?.brandIds.includes(brandId))) return true;
    return false;
  }

  function filtered(): CallEntry[] {
    const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    const isGroupTarget = state.target.startsWith(GROUP_PREFIX);
    const groupTargetName = isGroupTarget ? state.target.slice(GROUP_PREFIX.length) : '';
    const selectedTargetCharId = !isGroupTarget && state.target ? charByName.get(state.target)?.id : '';

    return entries.filter((e) => {
      if (state.brand && !matchesBrand(e, state.brand)) return false;
      if (state.caller && e.caller !== state.caller) return false;
      if (state.target) {
        if (isGroupTarget) {
          if (e.targetGroup !== groupTargetName) return false;
        } else {
          // 個別キャラ選択時: 個別行に加えて、そのキャラをメンバーに含むグループ呼称もヒットさせる (HANDOFF.md 4.3準拠)
          const directHit = e.target === state.target;
          const memberHit =
            Boolean(e.targetGroup) &&
            ((e.targetMembers?.includes(state.target) ?? false) ||
              (Boolean(selectedTargetCharId) && (e.targetIds?.includes(selectedTargetCharId) ?? false)));
          if (!directHit && !memberHit) return false;
        }
      }
      if (words.length) {
        const hay = [
          e.caller,
          e.target,
          e.targetGroup ?? '',
          ...(e.targetMembers ?? []),
          e.callName,
          e.firstPerson ?? '',
          e.note ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return true;
    });
  }

  function columnKeyOf(e: CallEntry): string {
    return e.targetGroup ? `${GROUP_PREFIX}${e.targetGroup}` : e.target;
  }

  function renderMatrix(list: CallEntry[]): string {
    const rows = characters.filter((c) => list.some((e) => e.caller === c));
    const charCols: MatrixColumn[] = characters
      .filter((c) => list.some((e) => !e.targetGroup && e.target === c))
      .map((c) => ({ key: c, label: c, isGroup: false }));
    const groupCols: MatrixColumn[] = targetGroups
      .filter((g) => list.some((e) => e.targetGroup === g))
      .map((g) => ({ key: `${GROUP_PREFIX}${g}`, label: g, isGroup: true, members: groupMembersMap.get(g) }));
    const cols = [...charCols, ...groupCols];

    const head = cols
      .map((c) =>
        c.isGroup
          ? `<th scope="col" class="whitespace-nowrap bg-stone-100 px-4 py-3 text-left font-bold text-stone-800"><span class="inline-flex items-center gap-1.5"><span class="rounded bg-accent-100 px-1.5 py-0.5 text-[10px] font-semibold text-accent-800">グループ</span>${esc(c.label)}</span>${
              c.members?.length
                ? `<span class="mt-0.5 block max-w-52 truncate text-[11px] font-normal text-stone-500" title="${esc(c.members.join('・'))}">${esc(c.members.join('・'))}</span>`
                : '<span class="block text-xs font-normal text-stone-500">に対して</span>'
            }</th>`
          : `<th scope="col" class="whitespace-nowrap bg-accent-50 px-4 py-3 text-left font-bold text-accent-800">${esc(c.label)}<span class="block text-xs font-normal text-stone-500">に対して</span></th>`,
      )
      .join('');

    const body = rows
      .map((row) => {
        const mine = list.filter((e) => e.caller === row);
        const fps = firstPersonsByCaller.get(row) ?? [];
        const cells = cols
          .map((col) => {
            const hits = mine.filter((e) => columnKeyOf(e) === col.key);
            if (hits.length === 0) return '<td class="px-4 py-3 text-stone-300">—</td>';
            return `<td class="px-4 py-3 align-top"><div class="space-y-2">${hits
              .map(
                (h) =>
                  `<div><span class="block font-medium text-stone-900">${esc(h.callName)}</span>${
                    h.note ? `<span class="block text-xs text-stone-500">${esc(h.note)}</span>` : ''
                  }</div>`,
              )
              .join('')}</div></td>`;
          })
          .join('');
        return `<tr class="border-t border-stone-200"><th scope="row" class="sticky left-0 whitespace-nowrap bg-accent-50 px-4 py-3 text-left font-bold text-accent-800">${esc(row)}${
          fps.length ? `<span class="block text-xs font-normal text-stone-500">一人称: ${esc(fps.join(' / '))}</span>` : ''
        }</th>${cells}</tr>`;
      })
      .join('');

    return `<table class="min-w-full text-sm"><caption class="sr-only">縦軸が呼ぶキャラ、横軸が呼ばれるキャラまたはグループの呼称マトリクス</caption><thead><tr><th scope="col" class="sticky left-0 bg-accent-100 px-4 py-3 text-left text-xs font-medium text-stone-600">呼ぶ側 ＼ 呼ばれる側</th>${head}</tr></thead><tbody>${body}</tbody></table>`;
  }

  function renderList(list: CallEntry[]): string {
    // 並び順: 個別キャラの行 → グループの行 (HANDOFF.md 4.3準拠)
    const ordered = [
      ...list.filter((e) => !e.targetGroup),
      ...list.filter((e) => Boolean(e.targetGroup)),
    ];
    return `<ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">${ordered
      .map((e) => {
        const targetHtml = e.targetGroup
          ? `<span class="inline-block rounded bg-accent-100 px-1.5 py-0.5 text-[11px] font-semibold text-accent-800">グループ</span> <span class="font-bold text-accent-800">${esc(e.targetGroup)}</span>`
          : `<span class="font-bold text-accent-800">${esc(e.target)}</span>`;
        const fps = e.firstPerson || (firstPersonsByCaller.get(e.caller) ?? []).join(' / ');
        return `<li class="card p-4">
  <p class="flex flex-wrap items-center gap-1.5 text-sm text-stone-600"><span class="font-bold text-accent-800">${esc(e.caller)}</span><span aria-hidden="true">→</span>${targetHtml}</p>
  <p class="mt-1 text-lg font-bold text-stone-900">${esc(e.callName)}</p>
  ${e.targetGroup && e.targetMembers?.length ? `<p class="mt-1 text-xs text-stone-600">対象メンバー: ${esc(e.targetMembers.join('・'))}</p>` : ''}
  ${fps && !e.isSelf ? `<p class="mt-1 text-xs text-stone-600">一人称: ${esc(fps)}</p>` : ''}
  ${e.note ? `<p class="mt-1 text-xs text-stone-500">${esc(e.note)}</p>` : ''}
</li>`;
      })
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

  brandEl?.addEventListener('change', () => {
    state.brand = brandEl.value;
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
  matrixBtn.addEventListener('click', () => {
    state.view = 'matrix';
    render();
  });
  listBtn.addEventListener('click', () => {
    state.view = 'list';
    render();
  });
  resetEl.addEventListener('click', () => {
    state.brand = state.caller = state.target = state.q = '';
    if (brandEl) brandEl.value = '';
    callerEl.value = targetEl.value = searchEl.value = '';
    render();
  });

  render();
}
