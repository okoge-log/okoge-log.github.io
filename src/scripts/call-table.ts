import { siteConfig } from '../config/site';
import sampleCallTable from '../data/call-table.sample.json';
import { formatCallAgeDiff, normalizeCallTableDataset } from '../lib/normalize';
import { thumbnailByName } from '../lib/thumbnail';
import type { CallEntry, CallTableCharacter, CallTableDataset } from '../lib/types';
import { createListPage } from './list-page';
import { $, esc } from './list-ui';

const GROUP_PREFIX = 'group:';
const SAFE_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const MEMBER_ICON_LIMIT = 4;

interface PreparedCall {
  entry: CallEntry;
  index: number;
  callerOrder: number;
  targetOrder: number;
  isGroup: boolean;
  brandIds: string[];
  unitIds: string[];
  targetKey: string;
  firstPerson: string;
  ageDiff: string;
  haystack: string;
}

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
  const brandWrapEl = $('ct-brand-wrap');
  const unitsWrapEl = $('ct-units-wrap');
  const brandEl = $<HTMLSelectElement>('ct-brand');
  const callerEl = $<HTMLSelectElement>('ct-caller');
  const targetEl = $<HTMLSelectElement>('ct-target');
  const toggleCopyEl = $<HTMLInputElement>('ct-toggle-copy');
  const errorEl = $('ct-error');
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
  const charOrder = new Map(characters.map((n, i) => [n, i]));
  const byCharOrder = (a: string, b: string) => (charOrder.get(a) ?? 0) - (charOrder.get(b) ?? 0);

  const callers = [...new Set(entries.map((e) => e.caller).filter(Boolean))].sort(byCharOrder);
  const targetChars = [...new Set(entries.map((e) => e.target).filter(Boolean))].sort(byCharOrder);
  const targetGroups = [...new Set(entries.map((e) => e.targetGroup).filter((v): v is string => !!v))];

  // 旧URL (?target=グループ名) との互換
  const legacyTarget = new URLSearchParams(location.search).get('target') ?? '';
  if (legacyTarget && !targetChars.includes(legacyTarget) && targetGroups.includes(legacyTarget)) {
    const q = new URLSearchParams(location.search);
    q.set('target', `${GROUP_PREFIX}${legacyTarget}`);
    history.replaceState(null, '', `${location.pathname}?${q.toString()}`);
  }

  const thumbOf = (name: string): string => thumbnailByName(name, charByName.get(name)?.thumb);

  const prepared: PreparedCall[] = entries.map((e, index) => {
    const callerMeta = resolveChar(e.callerId, e.caller);
    const targetMeta = e.targetGroup ? undefined : resolveChar(e.targetId, e.target);
    const memberMetas = e.targetGroup
      ? [
          ...(e.targetIds ?? []).map((id) => charById.get(id)),
          ...(e.targetMembers ?? []).map((n) => charByName.get(n)),
        ].filter((c): c is CallTableCharacter => Boolean(c))
      : [];
    const related = [callerMeta, targetMeta, ...memberMetas].filter((c): c is CallTableCharacter => Boolean(c));
    const firstPerson = e.firstPerson || (firstPersonsByCaller.get(e.caller) ?? []).join(' / ');
    const ageDiff = formatCallAgeDiff(callerMeta?.age, targetMeta?.age, {
      isGroup: Boolean(e.targetGroup),
      isSelf: Boolean(e.isSelf || (!e.targetGroup && e.caller === e.target)),
    });
    return {
      entry: e,
      index,
      callerOrder: charOrder.get(e.caller) ?? 0,
      targetOrder: e.targetGroup ? 0 : (charOrder.get(e.target) ?? 0),
      isGroup: Boolean(e.targetGroup),
      brandIds: [...new Set(related.flatMap((c) => c.brandIds))],
      unitIds: [...new Set(related.flatMap((c) => c.unitIds))],
      targetKey: e.targetGroup ? `${GROUP_PREFIX}${e.targetGroup}` : e.target,
      firstPerson,
      ageDiff,
      haystack: [e.caller, e.target, e.targetGroup ?? '', ...(e.targetMembers ?? []), e.callName, e.firstPerson ?? '', e.note ?? ''].join(' '),
    };
  });

  const faceHtml = (name: string, size: 'h-8 w-8' | 'h-5 w-5', extra = ''): string => {
    const src = thumbOf(name);
    const dim = size === 'h-8 w-8' ? 32 : 20;
    return src
      ? `<img src="${esc(src)}" alt="" width="${dim}" height="${dim}" loading="lazy" class="${size} shrink-0 rounded-full bg-white object-cover ${extra}" />`
      : `<span class="${size} shrink-0 rounded-full bg-stone-200 ${extra}" aria-hidden="true"></span>`;
  };

  let toastTimer: number | null = null;
  const showToast = (msg: string): void => {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.add('hidden');
      toastTimer = null;
    }, 2200);
  };

  const fallbackCopy = (text: string): void => {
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
  };

  const copyCallName = (text: string, btnEl: HTMLButtonElement): void => {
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
  };

  const itemHtml = (p: PreparedCall): string => {
    const e = p.entry;
    const targetHtml = e.targetGroup
      ? `<span class="inline-flex items-center rounded bg-accent-100 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-accent-800">グループ</span><span class="font-medium text-stone-900">${esc(e.targetGroup)}</span>`
      : `${faceHtml(e.target, 'h-5 w-5')}<span class="font-medium text-stone-900">${esc(e.target)}</span>`;
    const members = e.targetGroup ? (e.targetMembers ?? []) : [];
    const memberHtml = members.length
      ? `<span class="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-[11px] text-stone-600"><span class="flex shrink-0 -space-x-1.5" aria-hidden="true">${members
          .slice(0, MEMBER_ICON_LIMIT)
          .map((n) => faceHtml(n, 'h-5 w-5', 'ring-1 ring-white'))
          .join('')}</span><span class="min-w-0">対象: ${esc(members.join('・'))}</span></span>`
      : '';
    const copyBtn = toggleCopyEl.checked
      ? `<button type="button" data-copy-text="${esc(e.callName)}" class="ml-1.5 rounded border border-stone-300 bg-white px-1.5 py-0.5 align-middle text-[10px] font-medium text-stone-600 hover:border-accent-500 hover:text-accent-800" aria-label="${esc(e.callName)} をコピー">コピー</button>`
      : '';
    const meta = [
      p.firstPerson && !e.isSelf ? `一人称: ${esc(p.firstPerson)}` : '',
      p.ageDiff !== '—' ? `<span data-age-diff="1">年齢差: ${esc(p.ageDiff)}</span>` : '',
    ].filter(Boolean);
    return `<li>
  <div class="card flex h-full items-start gap-2.5 px-3 py-2.5">
    ${faceHtml(e.caller, 'h-8 w-8', 'mt-0.5')}
    <div class="min-w-0 flex-1">
      <p class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-stone-600"><span class="font-medium text-stone-900">${esc(e.caller)}</span><span aria-hidden="true">→</span><span class="sr-only">が呼ぶ相手:</span>${targetHtml}</p>
      ${memberHtml}
      <p class="mt-1 text-base font-bold leading-snug text-accent-800">${esc(e.callName)}${copyBtn}</p>
      ${meta.length ? `<p class="mt-0.5 text-[11px] text-stone-500">${meta.join(' ・ ')}</p>` : ''}
      ${e.note ? `<p class="mt-1 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-stone-600">備考: ${esc(e.note)}</p>` : ''}
    </div>
  </div>
</li>`;
  };

  if (brands.length > 0) brandWrapEl.classList.remove('hidden');
  if (units.length > 0) unitsWrapEl.classList.remove('hidden');
  const unitById = new Map(units.map((u) => [u.id, u]));

  const { render } = createListPage<PreparedCall>({
    items: prepared,
    pageSize: Number($('ct-config').dataset.pageSize) || siteConfig.callTablePageSize,
    haystack: (p) => p.haystack,
    renderItem: itemHtml,
    searchEl: $<HTMLInputElement>('ct-search'),
    sorts: [
      {
        value: 'caller',
        compare: (a, b) =>
          a.callerOrder - b.callerOrder || Number(a.isGroup) - Number(b.isGroup) || a.targetOrder - b.targetOrder || a.index - b.index,
      },
    ],
    selects: [
      { param: 'brand', el: brandEl, options: brands.map((b) => ({ value: b.id, label: b.name })), test: (p, v) => p.brandIds.includes(v) },
      { param: 'caller', el: callerEl, options: callers.map((n) => ({ value: n, label: n })), test: (p, v) => p.entry.caller === v },
      {
        param: 'target',
        el: targetEl,
        options: [...targetChars.map((n) => ({ value: n, label: n })), ...targetGroups.map((g) => ({ value: `${GROUP_PREFIX}${g}`, label: g }))],
        test: (p, v) => {
          const e = p.entry;
          if (v.startsWith(GROUP_PREFIX)) return e.targetGroup === v.slice(GROUP_PREFIX.length);
          // 個別キャラ選択時: 個別行に加えて、そのキャラをメンバーに含むグループ呼称もヒットさせる
          if (e.target === v) return true;
          if (!e.targetGroup) return false;
          const id = charByName.get(v)?.id;
          return (e.targetMembers?.includes(v) ?? false) || (Boolean(id) && (e.targetIds?.includes(id as string) ?? false));
        },
      },
    ],
    facets: [
      {
        param: 'units',
        el: $('ct-units'),
        values: units.map((u) => u.id),
        get: (p) => p.unitIds,
        title: 'ユニット',
        label: (id) => {
          const u = unitById.get(id);
          const color = u && SAFE_COLOR_RE.test(u.color) ? ` style="background:${esc(u.color)}"` : '';
          return `<span class="mr-1.5 h-2 w-2 shrink-0 rounded-full bg-stone-400"${color} aria-hidden="true"></span>${esc(u?.name ?? id)}`;
        },
      },
    ],
    countEl: $('ct-count'),
    countLabel: (m, t, info) => (m === t ? `全 ${t.toLocaleString()} 件${info}` : `${m.toLocaleString()} 件ヒット(全 ${t.toLocaleString()} 件)${info}`),
    gridEl: $('ct-grid'),
    emptyEl: $('ct-empty'),
    pagerEl: $('ct-pagination'),
    copyEl: $<HTMLButtonElement>('ct-copy-url'),
    resetEl: $('ct-reset'),
  });

  // 呼ばれる側のセレクトを「キャラクター / グループ」の optgroup に分ける (選択状態は保たれる)
  if (targetGroups.length > 0) {
    const options = [...targetEl.querySelectorAll<HTMLOptionElement>('option')].filter((o) => o.value);
    const charGroup = document.createElement('optgroup');
    charGroup.label = 'キャラクター';
    const groupGroup = document.createElement('optgroup');
    groupGroup.label = 'グループ';
    for (const o of options) (o.value.startsWith(GROUP_PREFIX) ? groupGroup : charGroup).appendChild(o);
    targetEl.append(charGroup, groupGroup);
  }

  toggleCopyEl.checked = false;
  toggleCopyEl.addEventListener('change', () => render());
  $('ct-grid').addEventListener('click', (ev) => {
    const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-copy-text]');
    if (btn) copyCallName(btn.dataset.copyText ?? '', btn);
  });
}
