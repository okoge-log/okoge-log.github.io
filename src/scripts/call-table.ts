import { siteConfig } from '../config/site';
import sampleCallTable from '../data/call-table.sample.json';
import { groupCallEntries, hasNameWithPatterns, matchCallNames } from '../lib/call-table-group';
import { splitLinks } from '../lib/linkify';
import { callSortKey, compareCallSortKey, type CallSortKey } from '../lib/call-table-sort';
import { formatCallAgeDiff, normalizeCallTableDataset } from '../lib/normalize';
import { thumbnailByName } from '../lib/thumbnail';
import type { CallEntry, CallTableCharacter, CallTableDataset } from '../lib/types';
import { createListPage } from './list-page';
import { $, esc } from './list-ui';

const GROUP_PREFIX = 'group:';
const SAFE_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const MEMBER_ICON_LIMIT = 4;
const ALL_BRANDS = 'all';
const SORT_NO_FALLBACK_BASE = 1_000_000;

/** Notion の複数選択は "a,b" の形で渡ってくるため、カンマ区切りを個別の値に分けて扱う */
const splitPatterns = (v: string | undefined): string[] => [
  ...new Set((v ?? '').split(/[,、，]/).map((t) => t.trim()).filter(Boolean)),
];

const defaultBrandId = (brands: { id: string; name: string; shortName?: string }[]): string =>
  brands.find((b) => /side-?m/i.test(`${b.name} ${b.shortName ?? ''}`))?.id ?? '';

/** 同じ (呼ぶ側 → 呼ばれる側) の組に属する1つの呼称 */
interface PreparedName {
  entry: CallEntry;
  callPatterns: string[];
  honorificPatterns: string[];
  haystack: string;
}

/** 1枚のカード = 同じ (呼ぶ側 → 呼ばれる側 / グループ) の組。呼称は優先度の高い順 */
interface PreparedCall {
  /** 組の代表 (優先度が最も高い呼称)。呼ぶ側・呼ばれる側の情報はここから読む */
  entry: CallEntry;
  names: PreparedName[];
  index: number;
  sortKey: CallSortKey;
  isGroup: boolean;
  brandIds: string[];
  callerUnitIds: string[];
  targetUnitIds: string[];
  reverse: { name: string; calls: string[] }[];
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
  const unitRoleEl = $<HTMLSelectElement>('ct-unit-role');
  const toggleCopyEl = $<HTMLInputElement>('ct-toggle-copy');
  const callPatternEl = $<HTMLSelectElement>('ct-call-pattern');
  const honorificEl = $<HTMLSelectElement>('ct-honorific-pattern');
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

  // 逆方向の呼称 (個別キャラ → 個別キャラ。一人称レコードは除く): "呼ぶ側|呼ばれる側" → 呼び方一覧
  const callsByPair = new Map<string, string[]>();
  for (const e of entries) {
    if (e.targetGroup || e.isSelf || !e.target) continue;
    const key = `${e.caller}|${e.target}`;
    const list = callsByPair.get(key) ?? [];
    if (!list.includes(e.callName)) list.push(e.callName);
    callsByPair.set(key, list);
  }

  // 旧URL (?target=グループ名) との互換
  const legacyTarget = new URLSearchParams(location.search).get('target') ?? '';
  if (legacyTarget && !targetChars.includes(legacyTarget) && targetGroups.includes(legacyTarget)) {
    const q = new URLSearchParams(location.search);
    q.set('target', `${GROUP_PREFIX}${legacyTarget}`);
    history.replaceState(null, '', `${location.pathname}?${q.toString()}`);
  }

  // 並び順用: マスタに No が無いキャラは、データ内の出現順を No の後ろに続ける
  const resolveSortChar = (id?: string, name?: string): { no: number | null } | undefined => {
    const c = resolveChar(id, name);
    if (c?.no !== null && c?.no !== undefined) return { no: c.no };
    return name && charOrder.has(name) ? { no: SORT_NO_FALLBACK_BASE + (charOrder.get(name) as number) } : undefined;
  };

  const thumbOf = (name: string): string => thumbnailByName(name, charByName.get(name)?.thumb);

  const pairs = groupCallEntries(entries);

  const prepared: PreparedCall[] = pairs.map((members, order) => {
    const e = members[0].entry;
    const callerMeta = resolveChar(e.callerId, e.caller);
    const targetMeta = e.targetGroup ? undefined : resolveChar(e.targetId, e.target);
    const memberMetas = e.targetGroup
      ? [
          ...(e.targetIds ?? []).map((id) => charById.get(id)),
          ...(e.targetMembers ?? []).map((n) => charByName.get(n)),
        ].filter((c): c is CallTableCharacter => Boolean(c))
      : [];
    const brandIds = [...new Set([callerMeta, targetMeta, ...memberMetas].flatMap((c) => c?.brandIds ?? []))];
    const isSelf = Boolean(e.isSelf || (!e.targetGroup && e.caller === e.target));
    const ageDiff = formatCallAgeDiff(callerMeta?.age, targetMeta?.age, { isGroup: Boolean(e.targetGroup), isSelf });
    const reverseSpeakers = e.targetGroup ? (e.targetMembers ?? []) : isSelf ? [] : [e.target];
    const reverse = reverseSpeakers
      .map((name) => ({ name, calls: callsByPair.get(`${name}|${e.caller}`) ?? [] }))
      .filter((r) => r.calls.length > 0);
    const names: PreparedName[] = members.map(({ entry: m }) => ({
      entry: m,
      callPatterns: splitPatterns(m.callPattern || callerMeta?.callPattern),
      honorificPatterns: splitPatterns(m.honorificPattern || callerMeta?.honorificPattern),
      haystack: [m.callName, m.firstPerson ?? '', m.note ?? ''].join(' '),
    }));
    // 並び順は組の中で最も前に来る呼称のキーを使う (絞り込みで変わらない)
    const sortKey = members
      .map(({ entry: m }) => callSortKey(m, resolveSortChar))
      .reduce((best, k) => (compareCallSortKey(k, best) < 0 ? k : best));
    return {
      entry: e,
      names,
      index: order,
      sortKey,
      isGroup: Boolean(e.targetGroup),
      brandIds,
      callerUnitIds: callerMeta?.unitIds ?? [],
      targetUnitIds: [...new Set([targetMeta, ...memberMetas].flatMap((c) => c?.unitIds ?? []))],
      reverse,
      ageDiff,
      haystack: [e.caller, e.target, e.targetGroup ?? '', ...(e.targetMembers ?? []), ...names.map((n) => n.haystack)].join(' '),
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

  const iconOf = (id: string): string => document.getElementById(id)?.innerHTML ?? '';
  const copyIconHtml = iconOf('ct-icon-copy');
  const checkIconHtml = iconOf('ct-icon-check');
  const COPY_LABEL = 'コピー';
  const COPIED_LABEL = 'コピーしました';

  const setCopyState = (btnEl: HTMLButtonElement, copied: boolean): void => {
    const text = btnEl.dataset.copyText ?? '';
    const label = copied ? COPIED_LABEL : COPY_LABEL;
    btnEl.dataset.copied = copied ? '1' : '0';
    btnEl.setAttribute('aria-label', `${text} を${label}`);
    const icon = btnEl.querySelector('[data-copy-icon]');
    if (icon) icon.innerHTML = copied ? checkIconHtml : copyIconHtml;
    const tip = btnEl.querySelector('[data-copy-tip]');
    if (tip) tip.textContent = label;
  };

  const copyTimers = new WeakMap<HTMLButtonElement, number>();
  const copyCallName = (text: string, btnEl: HTMLButtonElement): void => {
    const onDone = () => {
      showToast(`コピーしました: ${text}`);
      setCopyState(btnEl, true);
      const prev = copyTimers.get(btnEl);
      if (prev !== undefined) window.clearTimeout(prev);
      copyTimers.set(
        btnEl,
        window.setTimeout(() => {
          if (btnEl.isConnected) setCopyState(btnEl, false);
        }, 1800),
      );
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

  const copyButtonHtml = (text: string): string =>
    `<span class="group/copy relative inline-flex align-middle"><button type="button" data-copy-text="${esc(text)}" data-copied="0" class="inline-flex h-7 w-7 select-none items-center justify-center rounded border border-transparent text-stone-500 [-webkit-touch-callout:none] hover:border-accent-500 hover:text-accent-800 focus-visible:border-accent-500 focus-visible:text-accent-800 data-[copied=1]:border-accent-500 data-[copied=1]:bg-accent-50 data-[copied=1]:text-accent-700 sm:h-6 sm:w-6" aria-label="${esc(text)} を${COPY_LABEL}"><span data-copy-icon class="inline-flex">${copyIconHtml}</span><span data-copy-tip role="tooltip" class="pointer-events-none absolute bottom-full left-0 z-30 mb-1 hidden whitespace-nowrap rounded bg-stone-900 px-2 py-1 text-[11px] font-medium leading-none text-white shadow group-hover/copy:block group-focus-within/copy:block group-data-[tip=1]/copy:block">${COPY_LABEL}</span></button></span>`;

  /** いま有効な呼称単位の条件 (呼称パターン・敬称パターン・キーワード) に合う呼称を、組ごとに求める */
  const matchedNames = (p: PreparedCall): Set<PreparedName> | null =>
    matchCallNames(p.names, {
      callPattern: callPatternEl.value,
      honorificPattern: honorificEl.value,
      query: $<HTMLInputElement>('ct-search').value,
      cardText: [p.entry.caller, p.entry.target, p.entry.targetGroup ?? '', ...(p.entry.targetMembers ?? [])].join(' '),
    });

  const itemHtml = (p: PreparedCall): string => {
    const e = p.entry;
    const isSelf = Boolean(e.isSelf || (!e.targetGroup && e.caller === e.target));
    const targetHtml = isSelf
      ? '<span class="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-900">一人称</span><span class="text-stone-500">(自分自身の呼び方)</span>'
      : e.targetGroup
        ? `<span class="inline-flex items-center rounded bg-accent-100 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-accent-800">グループ</span><span class="font-medium text-stone-900">${esc(e.targetGroup)}</span>`
        : `${faceHtml(e.target, 'h-5 w-5')}<span class="font-medium text-stone-900">${esc(e.target)}</span>`;
    const members = e.targetGroup ? (e.targetMembers ?? []) : [];
    const memberHtml = members.length
      ? `<span class="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-[11px] text-stone-600"><span class="flex shrink-0 -space-x-1.5" aria-hidden="true">${members
          .slice(0, MEMBER_ICON_LIMIT)
          .map((n) => faceHtml(n, 'h-5 w-5', 'ring-1 ring-white'))
          .join('')}</span><span class="min-w-0">対象: ${esc(members.join('・'))}</span></span>`
      : '';
    const reverseHtml = p.reverse.length
      ? `<p class="mt-0.5 text-[11px] leading-snug text-stone-600"><span class="font-medium text-stone-700">対象からの呼ばれ方</span> ${p.reverse
          .map((r) => `<span class="mr-1.5 inline-block">${esc(r.name)}：<span class="font-medium text-stone-900">${esc(r.calls.join('、'))}</span></span>`)
          .join('')}</p>`
      : '';
    const matched = matchedNames(p);
    const showCopy = toggleCopyEl.checked;
    const namesHtml = p.names
      .map((n, i) => {
        const isHit = matched?.has(n) ?? false;
        const stateCls = matched ? (isHit ? ' rounded bg-accent-50 px-1 ring-1 ring-accent-200' : ' opacity-55') : '';
        const hitMark = isHit ? '<span class="sr-only">(条件に一致)</span>' : '';
        const name = n.entry.callName;
        const note = n.entry.note?.trim() ?? '';
        const hasDetail = n.callPatterns.length > 0 || n.honorificPatterns.length > 0 || n.entry.priority !== undefined || note !== '';
        const nameHtml = hasDetail
          ? `<span data-note-trigger="1" data-note-title="${esc(name)}" data-note-call="${esc(n.callPatterns.join(' / '))}" data-note-honorific="${esc(n.honorificPatterns.join(' / '))}" data-note-priority="${n.entry.priority !== undefined ? esc(String(n.entry.priority)) : ''}" data-note-body="${esc(note)}" tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="ct-note-pop" class="cursor-help rounded-sm underline decoration-accent-600 decoration-dotted decoration-2 underline-offset-4 hover:text-accent-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-500">${esc(name)}<span class="sr-only">(詳細あり)</span></span>`
          : esc(name);
        const sep = i < p.names.length - 1 ? `<span class="${showCopy ? 'ml-0.5' : ''} mr-1 text-stone-500" aria-hidden="true">、</span>` : '';
        return `<li class="inline-flex items-center${stateCls}"${isHit ? ' data-hit="1"' : ''}><span class="text-sm font-bold leading-6 text-accent-800" data-call-name="1">${nameHtml}${hitMark}</span>${showCopy ? copyButtonHtml(name) : ''}${sep}</li>`;
      })
      .join('');
    const ageHtml = p.ageDiff !== '—' ? `<span class="ml-auto shrink-0 pl-2 text-[11px] leading-5 text-stone-500" data-age-diff="1">年齢差: ${esc(p.ageDiff)}</span>` : '';
    return `<li>
  <div class="card flex h-full items-start gap-2 px-2.5 py-1.5">
    ${faceHtml(e.caller, 'h-8 w-8', 'mt-0.5')}
    <div class="min-w-0 flex-1">
      <p class="flex flex-wrap items-center gap-x-1.5 gap-y-0 text-xs leading-5 text-stone-600"><span class="font-medium text-stone-900">${esc(e.caller)}</span><span aria-hidden="true">→</span><span class="sr-only">が呼ぶ相手:</span>${targetHtml}</p>
      ${memberHtml}
      <div class="flex flex-wrap items-center"><ul class="flex min-w-0 flex-wrap items-center" aria-label="呼び方(優先度順)">${namesHtml}</ul>${ageHtml}</div>
      ${reverseHtml}
    </div>
  </div>
</li>`;
  };

  if (brands.length > 0) brandWrapEl.classList.remove('hidden');
  if (units.length > 0) unitsWrapEl.classList.remove('hidden');
  const patternValues = (pick: (n: PreparedName) => string[]): string[] =>
    [...new Set(prepared.flatMap((p) => p.names.flatMap(pick)))].sort((a, b) => a.localeCompare(b, 'ja'));
  const callPatterns = patternValues((n) => n.callPatterns);
  const honorificPatterns = patternValues((n) => n.honorificPatterns);
  if (callPatterns.length > 0) $('ct-call-pattern-wrap').classList.remove('hidden');
  if (honorificPatterns.length > 0) $('ct-honorific-pattern-wrap').classList.remove('hidden');
  if (callPatterns.length > 0 || honorificPatterns.length > 0) $('ct-patterns-wrap').classList.remove('hidden');
  const patternLabel = (v: string): string => {
    const line = v.split('\n').map((l) => l.trim()).filter(Boolean).join(' / ');
    return line.length > 48 ? `${line.slice(0, 47)}…` : line;
  };
  const defaultBrand = defaultBrandId(brands);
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
        compare: (a, b) => compareCallSortKey(a.sortKey, b.sortKey) || a.index - b.index,
      },
    ],
    selects: [
      {
        param: 'brand',
        el: brandEl,
        options: [{ value: ALL_BRANDS, label: 'すべて' }, ...brands.map((b) => ({ value: b.id, label: b.name }))],
        defaultValue: defaultBrand || ALL_BRANDS,
        test: (p, v) => v === ALL_BRANDS || p.brandIds.includes(v),
      },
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
      {
        param: 'callPattern',
        el: callPatternEl,
        options: callPatterns.map((v) => ({ value: v, label: patternLabel(v) })),
        test: (p, v) => hasNameWithPatterns(p.names, v, honorificEl.value),
      },
      {
        param: 'honorificPattern',
        el: honorificEl,
        options: honorificPatterns.map((v) => ({ value: v, label: patternLabel(v) })),
        test: (p, v) => hasNameWithPatterns(p.names, callPatternEl.value, v),
      },
      {
        param: 'unitRole',
        el: unitRoleEl,
        options: [
          { value: 'caller', label: '呼ぶ側のユニット' },
          { value: 'target', label: '呼ばれる側のユニット' },
        ],
        test: () => true,
      },
    ],
    facets: [
      {
        param: 'units',
        el: $('ct-units'),
        values: units.map((u) => u.id),
        get: (p) => (unitRoleEl.value === 'caller' ? p.callerUnitIds : unitRoleEl.value === 'target' ? p.targetUnitIds : [...new Set([...p.callerUnitIds, ...p.targetUnitIds])]),
        title: 'ユニット',
        label: (id) => {
          const u = unitById.get(id);
          const color = u && SAFE_COLOR_RE.test(u.color) ? ` style="background:${esc(u.color)}"` : '';
          return `<span class="mr-1.5 h-2 w-2 shrink-0 rounded-full bg-stone-400"${color} aria-hidden="true"></span>${esc(u?.name ?? id)}`;
        },
      },
    ],
    summaryEl: $('ct-summary'),
    countEl: $('ct-count'),
    countLabel: (m, t) => (m === t ? `全 ${t.toLocaleString()} 組` : `${m.toLocaleString()} 組ヒット(全 ${t.toLocaleString()} 組)`),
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
  // --- 備考ポップアップ: マウスはホバーで表示(ポップアップ上に移動しても消えない)、クリック/タップ/Enterで固定。
  //     Esc・外側クリック・×で閉じる。本文は textContent / createElement のみで組み立て、リンクは http(s) に限る ---
  const notePopEl = document.getElementById('ct-note-pop');
  const notePopTitleEl = document.getElementById('ct-note-pop-title');
  const notePopBodyEl = document.getElementById('ct-note-pop-body');
  const notePopCloseEl = document.getElementById('ct-note-pop-close');
  const HOVER_OPEN_MS = 120;
  const HOVER_CLOSE_MS = 260;
  let noteTrigger: HTMLElement | null = null;
  let notePinned = false;
  let noteTimer: number | null = null;

  const clearNoteTimer = (): void => {
    if (noteTimer !== null) window.clearTimeout(noteTimer);
    noteTimer = null;
  };

  const placeNotePop = (): void => {
    if (!notePopEl || !noteTrigger) return;
    const rect = noteTrigger.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      closeNotePop();
      return;
    }
    const popW = notePopEl.offsetWidth;
    const popH = notePopEl.offsetHeight;
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - popW - 8));
    let top = rect.bottom + 4;
    if (top + popH > window.innerHeight - 8) top = Math.max(8, rect.top - popH - 4);
    notePopEl.style.left = `${left}px`;
    notePopEl.style.top = `${top}px`;
  };

  function closeNotePop(returnFocus = false): void {
    clearNoteTimer();
    if (!notePopEl || !noteTrigger) return;
    const trigger = noteTrigger;
    notePopEl.classList.add('hidden');
    trigger.setAttribute('aria-expanded', 'false');
    noteTrigger = null;
    notePinned = false;
    if (returnFocus && trigger.isConnected) trigger.focus();
  }

  const appendLinkedText = (parent: HTMLElement, text: string): void => {
    for (const part of splitLinks(text)) {
      if (part.type === 'text') {
        parent.append(document.createTextNode(part.text));
        continue;
      }
      const a = document.createElement('a');
      a.href = part.href;
      a.textContent = part.text;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'break-all text-accent-300 underline underline-offset-2 hover:text-white';
      parent.append(a);
    }
  };

  const renderNoteBody = (t: HTMLElement): void => {
    if (!notePopBodyEl) return;
    notePopBodyEl.textContent = '';
    const rows: [string, string][] = [
      ['呼称パターン', t.dataset.noteCall ?? ''],
      ['敬称パターン', t.dataset.noteHonorific ?? ''],
      ['優先度', t.dataset.notePriority ?? ''],
      ['備考', t.dataset.noteBody ?? ''],
    ];
    for (const [label, value] of rows) {
      if (!value) continue;
      const row = document.createElement('div');
      row.className = 'mt-1 first:mt-0';
      const dt = document.createElement('div');
      dt.className = 'text-[10px] font-medium text-stone-400';
      dt.textContent = label;
      const dd = document.createElement('div');
      dd.className = 'whitespace-pre-wrap break-words leading-relaxed text-stone-100';
      appendLinkedText(dd, value);
      row.append(dt, dd);
      notePopBodyEl.append(row);
    }
  };

  const openNotePop = (trigger: HTMLElement, pin: boolean): void => {
    if (!notePopEl || !notePopTitleEl) return;
    clearNoteTimer();
    if (noteTrigger && noteTrigger !== trigger) noteTrigger.setAttribute('aria-expanded', 'false');
    if (noteTrigger !== trigger) {
      noteTrigger = trigger;
      notePopTitleEl.textContent = trigger.dataset.noteTitle ?? '';
      renderNoteBody(trigger);
    }
    notePinned = notePinned || pin;
    trigger.setAttribute('aria-expanded', 'true');
    notePopEl.classList.remove('hidden');
    placeNotePop();
  };

  const scheduleNoteClose = (): void => {
    if (notePinned) return;
    clearNoteTimer();
    noteTimer = window.setTimeout(() => closeNotePop(), HOVER_CLOSE_MS);
  };

  const noteTriggerOf = (ev: Event): HTMLElement | null =>
    (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-note-trigger]') ?? null;

  const gridEl = $('ct-grid');
  gridEl.addEventListener('pointerover', (ev) => {
    if ((ev as PointerEvent).pointerType !== 'mouse') return;
    const t = noteTriggerOf(ev);
    if (!t || t === noteTrigger) {
      if (t) clearNoteTimer();
      return;
    }
    clearNoteTimer();
    noteTimer = window.setTimeout(() => openNotePop(t, false), HOVER_OPEN_MS);
  });
  gridEl.addEventListener('pointerout', (ev) => {
    if ((ev as PointerEvent).pointerType !== 'mouse') return;
    const t = noteTriggerOf(ev);
    if (!t) return;
    const to = (ev as PointerEvent).relatedTarget as Node | null;
    if (to && (t.contains(to) || notePopEl?.contains(to))) return;
    if (noteTrigger === t) scheduleNoteClose();
    else clearNoteTimer();
  });
  gridEl.addEventListener('focusin', (ev) => {
    const t = noteTriggerOf(ev);
    if (t) openNotePop(t, false);
  });
  gridEl.addEventListener('focusout', (ev) => {
    const t = noteTriggerOf(ev);
    if (!t || notePinned) return;
    const to = (ev as FocusEvent).relatedTarget as Node | null;
    if (to && notePopEl?.contains(to)) return;
    scheduleNoteClose();
  });
  gridEl.addEventListener('click', (ev) => {
    const t = noteTriggerOf(ev);
    if (!t) return;
    if (noteTrigger === t && notePinned) {
      closeNotePop();
      return;
    }
    openNotePop(t, true);
  });
  gridEl.addEventListener('keydown', (ev) => {
    const t = noteTriggerOf(ev);
    if (!t || (ev.key !== 'Enter' && ev.key !== ' ')) return;
    ev.preventDefault();
    openNotePop(t, true);
    notePopEl?.focus();
  });
  notePopEl?.addEventListener('pointerenter', clearNoteTimer);
  notePopEl?.addEventListener('pointerleave', (ev) => {
    if (ev.pointerType === 'mouse') scheduleNoteClose();
  });
  notePopEl?.addEventListener('focusout', (ev) => {
    const to = ev.relatedTarget as Node | null;
    if (notePinned || (to && (notePopEl.contains(to) || noteTrigger?.contains(to)))) return;
    scheduleNoteClose();
  });
  notePopCloseEl?.addEventListener('click', () => closeNotePop(true));
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && noteTrigger) closeNotePop(true);
  });
  document.addEventListener('click', (ev) => {
    if (!noteTrigger) return;
    const target = ev.target as HTMLElement | null;
    if (target && (notePopEl?.contains(target) || target.closest('[data-note-trigger]'))) return;
    closeNotePop();
  });
  window.addEventListener('scroll', placeNotePop, { passive: true });
  window.addEventListener('resize', placeNotePop);
  new MutationObserver(() => {
    if (noteTrigger && !noteTrigger.isConnected) closeNotePop();
  }).observe(gridEl, { childList: true, subtree: true });

  const LONG_PRESS_MS = 450;
  const TIP_VISIBLE_MS = 1600;
  let pressTimer: number | null = null;
  const copyBtnOf = (ev: Event): HTMLButtonElement | null => (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-copy-text]') ?? null;
  const clearPress = (): void => {
    if (pressTimer !== null) window.clearTimeout(pressTimer);
    pressTimer = null;
  };
  // タッチ端末はホバーが無いので、長押しで「コピー」の説明を出す (そのときはコピーしない)
  $('ct-grid').addEventListener('pointerdown', (ev) => {
    const btn = copyBtnOf(ev);
    if (!btn || ev.pointerType !== 'touch') return;
    clearPress();
    delete btn.dataset.longpress;
    pressTimer = window.setTimeout(() => {
      pressTimer = null;
      const wrap = btn.parentElement;
      if (!wrap) return;
      btn.dataset.longpress = '1';
      wrap.dataset.tip = '1';
      window.setTimeout(() => delete wrap.dataset.tip, TIP_VISIBLE_MS);
    }, LONG_PRESS_MS);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'scroll']) {
    $('ct-grid').addEventListener(type, clearPress, { passive: true });
  }
  $('ct-grid').addEventListener('contextmenu', (ev) => {
    if (copyBtnOf(ev)) ev.preventDefault();
  });
  $('ct-grid').addEventListener('click', (ev) => {
    const btn = copyBtnOf(ev);
    if (!btn) return;
    if (btn.dataset.longpress === '1') {
      delete btn.dataset.longpress;
      return;
    }
    copyCallName(btn.dataset.copyText ?? '', btn);
  });
}
