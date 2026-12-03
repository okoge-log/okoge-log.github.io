import { siteConfig } from '../config/site';
import sampleCallTable from '../data/call-table.sample.json';
import { formatCallAgeDiff, normalizeCallTableDataset } from '../lib/normalize';
import type { CallEntry, CallTableCharacter, CallTableDataset, CallTableUnit } from '../lib/types';

type View = 'matrix' | 'list';

interface MatrixColumn {
  key: string;
  label: string;
  isGroup: boolean;
  members?: string[];
  ageHint?: string;
}

const GROUP_PREFIX = 'group:';
const SAFE_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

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
  const unitsWrapEl = document.getElementById('ct-units-wrap');
  const unitsEl = document.getElementById('ct-units');
  const unitsCountEl = document.getElementById('ct-units-count');
  const unitsClearEl = document.getElementById('ct-units-clear');
  const callerEl = $<HTMLSelectElement>('ct-caller');
  const targetEl = $<HTMLSelectElement>('ct-target');
  const searchEl = $<HTMLInputElement>('ct-search');
  const toggleCopyEl = document.getElementById('ct-toggle-copy') as HTMLInputElement | null;
  const countEl = $('ct-count');
  const matrixBtn = $('ct-view-matrix');
  const listBtn = $('ct-view-list');
  const resetEl = $('ct-reset');
  const matrixEl = $('ct-matrix');
  const listEl = $('ct-list');
  const emptyEl = $('ct-empty');
  const errorEl = $('ct-error');
  const notePopEl = document.getElementById('ct-note-pop');
  const notePopTitleEl = document.getElementById('ct-note-pop-title');
  const notePopBodyEl = document.getElementById('ct-note-pop-body');
  const notePopCloseEl = document.getElementById('ct-note-pop-close');
  const toastEl = document.getElementById('ct-toast');

  const { dataset, error } = await loadDataset();
  const { entries, brands, units, characters: charMaster } = dataset;
  if (error) {
    errorEl.textContent = error;
    errorEl.classList.remove('hidden');
  }

  const charById = new Map<string, CallTableCharacter>(charMaster.map((c) => [c.id, c]));
  const charByName = new Map<string, CallTableCharacter>();
  for (const c of charMaster) {
    if (!charByName.has(c.name)) charByName.set(c.name, c);
  }

  const resolveChar = (id?: string, name?: string): CallTableCharacter | undefined => {
    if (id && charById.has(id)) return charById.get(id);
    if (name && charByName.has(name)) return charByName.get(name);
    return undefined;
  };

  const charAgeHint = (name: string): string => {
    const c = charByName.get(name);
    if (!c) return '';
    if (c.age !== null && c.age !== undefined) return `${c.age}歳`;
    if (c.ageLabel) return c.ageLabel;
    return '';
  };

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
  const validUnitIds = new Set(units.map((u) => u.id));
  const validTargets = new Set<string>([...targetChars, ...targetGroups.map((g) => `${GROUP_PREFIX}${g}`)]);
  const state = {
    brand: '',
    units: [] as string[],
    caller: '',
    target: '',
    q: '',
    view: 'matrix' as View,
    showCopy: false, // HANDOFF.md 4.3 準拠: 初期 OFF
  };

  const p = new URLSearchParams(location.search);
  state.brand = validBrandIds.has(p.get('brand') ?? '') ? (p.get('brand') as string) : '';
  state.units = (p.get('units') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((id) => validUnitIds.has(id));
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
  if (toggleCopyEl) toggleCopyEl.checked = state.showCopy;

  // --- トースト通知 & クリップボードコピー ---
  let toastTimer: number | null = null;
  function showToast(msg: string): void {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.add('hidden');
      toastTimer = null;
    }, 2200);
  }

  function fallbackCopy(text: string): void {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch {
      /* noop */
    }
    ta.remove();
  }

  function copyCallName(text: string, btnEl: HTMLButtonElement): void {
    const onDone = () => {
      showToast(`コピーしました: ${text}`);
      const prev = btnEl.nextElementSibling;
      if (prev && prev.getAttribute('data-copy-feedback') === '1') prev.remove();
      const badge = document.createElement('span');
      badge.setAttribute('data-copy-feedback', '1');
      badge.className = 'ml-1 text-[11px] font-semibold text-accent-700';
      badge.textContent = 'コピー済';
      btnEl.insertAdjacentElement('afterend', badge);
      window.setTimeout(() => badge.remove(), 1800);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(onDone, () => {
        fallbackCopy(text);
        onDone();
      });
    } else {
      fallbackCopy(text);
      onDone();
    }
  }

  // --- 備考ポップアップ (デスクトップ: ホバー表示＆マウス外しても閉じない / モバイル: タップ開閉 / Esc・外側クリックで閉じる) ---
  let activeNoteTrigger: HTMLElement | null = null;

  function closeNotePop(): void {
    if (!notePopEl) return;
    notePopEl.classList.add('hidden');
    if (activeNoteTrigger) {
      activeNoteTrigger.setAttribute('aria-expanded', 'false');
      activeNoteTrigger = null;
    }
  }

  function openNotePop(trigger: HTMLElement, title: string, body: string): void {
    if (!notePopEl || !notePopTitleEl || !notePopBodyEl) return;
    if (activeNoteTrigger && activeNoteTrigger !== trigger) {
      activeNoteTrigger.setAttribute('aria-expanded', 'false');
    }
    activeNoteTrigger = trigger;
    trigger.setAttribute('aria-expanded', 'true');
    notePopTitleEl.textContent = title ? `備考・ソース（${title}）` : '備考・ソース';
    notePopBodyEl.textContent = body;
    notePopEl.classList.remove('hidden');

    const rect = trigger.getBoundingClientRect();
    const popW = notePopEl.offsetWidth || 280;
    const popH = notePopEl.offsetHeight || 88;
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - popW - 8));
    let top = rect.bottom + 6;
    if (top + popH > window.innerHeight - 8) {
      top = Math.max(8, rect.top - popH - 6);
    }
    notePopEl.style.left = `${left}px`;
    notePopEl.style.top = `${top}px`;
  }

  notePopCloseEl?.addEventListener('click', closeNotePop);
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') closeNotePop();
  });
  document.addEventListener('click', (ev) => {
    if (!notePopEl || notePopEl.classList.contains('hidden')) return;
    const target = ev.target as HTMLElement | null;
    if (target && (notePopEl.contains(target) || target.closest('[data-note-trigger="1"]'))) return;
    closeNotePop();
  });

  function writeUrl(): void {
    const params = new URLSearchParams();
    if (state.brand) params.set('brand', state.brand);
    if (state.units.length > 0) params.set('units', state.units.join(','));
    if (state.caller) params.set('caller', state.caller);
    if (state.target) params.set('target', state.target);
    if (state.q) params.set('q', state.q);
    if (state.view === 'list') params.set('view', 'list');
    const qs = params.toString();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
  }

  function visibleUnits(): CallTableUnit[] {
    if (!state.brand) return units;
    return units.filter((u) => u.brandIds.includes(state.brand));
  }

  function renderUnitFilter(): void {
    if (!unitsWrapEl || !unitsEl) return;
    const list = visibleUnits();
    if (list.length === 0) {
      unitsWrapEl.classList.add('hidden');
      return;
    }
    unitsWrapEl.classList.remove('hidden');

    const visibleIds = new Set(list.map((u) => u.id));
    state.units = state.units.filter((id) => visibleIds.has(id));

    unitsEl.innerHTML = list
      .map((u) => {
        const active = state.units.includes(u.id);
        const dotStyle = SAFE_COLOR_RE.test(u.color) ? ` style="background:${esc(u.color)}"` : '';
        return `<button type="button" data-unit-id="${esc(u.id)}" aria-pressed="${active ? 'true' : 'false'}" class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
          active
            ? 'border-accent-600 bg-accent-50 text-accent-800'
            : 'border-stone-300 bg-white text-stone-700 hover:border-accent-400'
        }"><span class="h-2 w-2 rounded-full bg-stone-400"${dotStyle} aria-hidden="true"></span>${esc(u.name)}</button>`;
      })
      .join('');

    if (unitsCountEl) {
      unitsCountEl.textContent = state.units.length > 0 ? `(${state.units.length} 件選択中)` : '';
    }
    unitsClearEl?.classList.toggle('hidden', state.units.length === 0);
  }

  function matchesBrand(e: CallEntry, brandId: string): boolean {
    const callerMeta = resolveChar(e.callerId, e.caller);
    if (callerMeta?.brandIds.includes(brandId)) return true;
    const targetMeta = resolveChar(e.targetId, e.target);
    if (targetMeta?.brandIds.includes(brandId)) return true;
    if (e.targetIds?.some((cid) => charById.get(cid)?.brandIds.includes(brandId))) return true;
    return false;
  }

  function matchesUnits(e: CallEntry, unitIds: string[]): boolean {
    if (unitIds.length === 0) return true;
    const hasAny = (c?: CallTableCharacter) => Boolean(c && c.unitIds.some((uid) => unitIds.includes(uid)));
    if (hasAny(resolveChar(e.callerId, e.caller))) return true;
    if (!e.targetGroup && hasAny(resolveChar(e.targetId, e.target))) return true;
    if (e.targetGroup) {
      if (e.targetIds?.some((cid) => hasAny(charById.get(cid)))) return true;
      if (e.targetMembers?.some((name) => hasAny(charByName.get(name)))) return true;
    }
    return false;
  }

  function filtered(): CallEntry[] {
    const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    const isGroupTarget = state.target.startsWith(GROUP_PREFIX);
    const groupTargetName = isGroupTarget ? state.target.slice(GROUP_PREFIX.length) : '';
    const selectedTargetCharId = !isGroupTarget && state.target ? charByName.get(state.target)?.id : '';

    return entries.filter((e) => {
      if (state.brand && !matchesBrand(e, state.brand)) return false;
      if (state.units.length > 0 && !matchesUnits(e, state.units)) return false;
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

  function entryAgeDiff(e: CallEntry): string {
    const callerMeta = resolveChar(e.callerId, e.caller);
    const targetMeta = e.targetGroup ? undefined : resolveChar(e.targetId, e.target);
    return formatCallAgeDiff(callerMeta?.age, targetMeta?.age, {
      isGroup: Boolean(e.targetGroup),
      isSelf: Boolean(e.isSelf || (!e.targetGroup && e.caller === e.target)),
    });
  }

  function renderCallTokenHtml(h: CallEntry): string {
    const hasNote = Boolean(h.note);
    const noteAttrs = hasNote
      ? ` data-note-trigger="1" data-note-title="${esc(h.callName)}" data-note-body="${esc(h.note ?? '')}" tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false"`
      : '';
    const textCls = hasNote
      ? 'font-medium text-stone-900 border-b border-dotted border-accent-600 cursor-pointer hover:text-accent-800 focus:outline-none focus:ring-2 focus:ring-accent-500 rounded-sm'
      : 'font-medium text-stone-900';

    const noteBtn = hasNote
      ? `<button type="button" class="rounded border border-stone-300 bg-stone-50 px-1.5 py-0.5 text-[10px] font-medium text-stone-600 hover:border-accent-500 hover:text-accent-800"${noteAttrs}>備考</button>`
      : '';

    const copyBtn = state.showCopy
      ? `<button type="button" data-copy-text="${esc(h.callName)}" class="rounded border border-stone-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-stone-600 hover:border-accent-500 hover:text-accent-800" aria-label="${esc(h.callName)} をコピー">コピー</button>`
      : '';

    return `<span class="inline-flex flex-wrap items-center gap-1"><span class="${textCls}"${noteAttrs}>${esc(h.callName)}</span>${noteBtn}${copyBtn}</span>`;
  }

  function columnKeyOf(e: CallEntry): string {
    return e.targetGroup ? `${GROUP_PREFIX}${e.targetGroup}` : e.target;
  }

  function renderMatrix(list: CallEntry[]): string {
    const rows = characters.filter((c) => list.some((e) => e.caller === c));
    const charCols: MatrixColumn[] = characters
      .filter((c) => list.some((e) => !e.targetGroup && e.target === c))
      .map((c) => ({ key: c, label: c, isGroup: false, ageHint: charAgeHint(c) }));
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
          : `<th scope="col" class="whitespace-nowrap bg-accent-50 px-4 py-3 text-left font-bold text-accent-800"${
              c.ageHint ? ` title="${esc(`${c.label} (${c.ageHint})`)}"` : ''
            }>${esc(c.label)}<span class="block text-xs font-normal text-stone-500">に対して${c.ageHint ? ` (${esc(c.ageHint)})` : ''}</span></th>`,
      )
      .join('');

    const body = rows
      .map((row) => {
        const mine = list.filter((e) => e.caller === row);
        const fps = firstPersonsByCaller.get(row) ?? [];
        const rowAgeHint = charAgeHint(row);
        const cells = cols
          .map((col) => {
            const hits = mine.filter((e) => columnKeyOf(e) === col.key);
            if (hits.length === 0) return '<td class="px-4 py-3 text-stone-300">—</td>';
            const ageDiff = entryAgeDiff(hits[0]);
            return `<td class="px-4 py-3 align-top"><div class="space-y-1.5">${hits
              .map((h) => `<div>${renderCallTokenHtml(h)}</div>`)
              .join('')}${
              ageDiff !== '—'
                ? `<div class="pt-0.5 text-[11px] text-stone-500" data-age-diff="1">${esc(ageDiff)}</div>`
                : ''
            }</div></td>`;
          })
          .join('');
        return `<tr class="border-t border-stone-200"><th scope="row" class="sticky left-0 whitespace-nowrap bg-accent-50 px-4 py-3 text-left font-bold text-accent-800"${
          rowAgeHint ? ` title="${esc(`${row} (${rowAgeHint})`)}"` : ''
        }>${esc(row)}${rowAgeHint ? `<span class="ml-1 text-xs font-normal text-stone-500">(${esc(rowAgeHint)})</span>` : ''}${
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
        const ageDiff = entryAgeDiff(e);
        return `<li class="card p-4">
  <p class="flex flex-wrap items-center gap-1.5 text-sm text-stone-600"><span class="font-bold text-accent-800">${esc(e.caller)}</span><span aria-hidden="true">→</span>${targetHtml}</p>
  <p class="mt-1.5 text-lg">${renderCallTokenHtml(e)}</p>
  ${e.targetGroup && e.targetMembers?.length ? `<p class="mt-1.5 text-xs text-stone-600">対象メンバー: ${esc(e.targetMembers.join('・'))}</p>` : ''}
  ${fps && !e.isSelf ? `<p class="mt-1 text-xs text-stone-600">一人称: ${esc(fps)}</p>` : ''}
  <p class="mt-1 text-xs text-stone-500" data-age-diff="1">年齢差: ${esc(ageDiff)}</p>
</li>`;
      })
      .join('')}</ul>`;
  }

  function bindResultDelegation(container: HTMLElement): void {
    // デスクトップホバー: マウスオーバーで備考ポップアップを開き、マウスを外しても閉じない
    container.addEventListener('mouseover', (ev) => {
      if (window.matchMedia && !window.matchMedia('(hover: hover)').matches) return;
      const target = (ev.target as HTMLElement | null)?.closest('[data-note-trigger="1"]') as HTMLElement | null;
      if (!target || target === activeNoteTrigger) return;
      openNotePop(target, target.dataset.noteTitle ?? '', target.dataset.noteBody ?? '');
    });

    container.addEventListener('click', (ev) => {
      const copyBtn = (ev.target as HTMLElement | null)?.closest('[data-copy-text]') as HTMLButtonElement | null;
      if (copyBtn) {
        copyCallName(copyBtn.dataset.copyText ?? '', copyBtn);
        return;
      }
      const noteTrigger = (ev.target as HTMLElement | null)?.closest('[data-note-trigger="1"]') as HTMLElement | null;
      if (noteTrigger) {
        if (activeNoteTrigger === noteTrigger && notePopEl && !notePopEl.classList.contains('hidden')) {
          closeNotePop();
        } else {
          openNotePop(noteTrigger, noteTrigger.dataset.noteTitle ?? '', noteTrigger.dataset.noteBody ?? '');
        }
      }
    });

    container.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const noteTrigger = (ev.target as HTMLElement | null)?.closest('[data-note-trigger="1"]') as HTMLElement | null;
      if (!noteTrigger || noteTrigger.tagName === 'BUTTON') return;
      ev.preventDefault();
      if (activeNoteTrigger === noteTrigger && notePopEl && !notePopEl.classList.contains('hidden')) {
        closeNotePop();
      } else {
        openNotePop(noteTrigger, noteTrigger.dataset.noteTitle ?? '', noteTrigger.dataset.noteBody ?? '');
      }
    });
  }

  bindResultDelegation(matrixEl);
  bindResultDelegation(listEl);

  function render(): void {
    closeNotePop();
    renderUnitFilter();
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
  unitsEl?.addEventListener('click', (ev) => {
    const btn = (ev.target as HTMLElement | null)?.closest('[data-unit-id]') as HTMLButtonElement | null;
    if (!btn) return;
    const uid = btn.dataset.unitId ?? '';
    if (!uid) return;
    if (state.units.includes(uid)) {
      state.units = state.units.filter((x) => x !== uid);
    } else {
      state.units = [...state.units, uid];
    }
    render();
  });
  unitsClearEl?.addEventListener('click', () => {
    state.units = [];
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
  toggleCopyEl?.addEventListener('change', () => {
    state.showCopy = toggleCopyEl.checked;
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
    state.units = [];
    if (brandEl) brandEl.value = '';
    callerEl.value = targetEl.value = searchEl.value = '';
    render();
  });

  render();
}
