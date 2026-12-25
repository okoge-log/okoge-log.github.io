import { siteConfig } from '../config/site';
import callTable from '../data/call-table.json';
import {
  ALL_BRANDS,
  brandIdsOf,
  effectiveUnitBrandIds,
  groupUnitsByBrand,
  matchBrand,
  migrateCallTableQuery,
  sideSearchText,
  targetSideChars,
  unitIdsOf,
  visibleByBrand,
} from '../lib/call-table-filter';
import { groupCallEntries, hasNameWithPatterns, matchCallNames } from '../lib/call-table-group';
import { decodeCallNameInfo, encodeCallNameInfo, isFirstPersonName, splitPatterns } from '../lib/call-table-patterns';
import { callNameDetailRows, characterProfileRows, profileIndex, profileKey, type DetailRow } from '../lib/call-table-profile';
import {
  DETAIL_PARAMS,
  QUICK_PARAMS,
  clearedQuick,
  detailDefaults,
  isQuickActive,
  matchQuick,
  quickToDetail,
  quickUnitIds,
  CALL_TABLE_PARAM_ORDER,
  type QuickCondition,
} from '../lib/call-table-quick';
import { CHAR_ROLE_LABELS, CHAR_ROLES, DEFAULT_CHAR_ROLE, charChoices, isCharRole, orderAllMode, type CharRole } from '../lib/call-table-role';
import { splitLinks } from '../lib/linkify';
import {
  CALL_TABLE_PRODUCER_NAME,
  CALL_TABLE_BRAND_SORT_IDS,
  callTableCharacterSortMeta,
  callTableCharacterSortOrdinal,
  compareCallTableCharacters,
  isCallTablePrimaryType,
  isCallTableProducer,
  sortCallTableBrands,
} from '../lib/call-table-character-sort';
import { callSortKey, compareCallSortKey, type CallSortKey } from '../lib/call-table-sort';
import { entryIconHtml } from '../lib/entry-icon';
import { formatCallAgeDiff, normalizeCallTableDataset } from '../lib/normalize';
import { personalColor } from '../lib/palette';
import { CHARACTER_CHIP_CLASS, UNIT_CHIP_CLASS, characterSearchLabel, unitSearchLabel } from '../lib/search-chip';
import { thumbnailByName } from '../lib/thumbnail';
import type { CallEntry, CallTableCharacter, CallTableDataset, CharacterEntry } from '../lib/types';
import { withBase } from '../lib/url';
import { createListPage, type StateApi } from './list-page';
import { $, chip, esc, progressiveOptions } from './list-ui';
import { createNotionSortPopup } from './notion-sort-popup';

const GROUP_PREFIX = 'group:';
const MEMBER_ICON_LIMIT = 4;
const STUB_CELL = 'min-w-0 border-b border-stone-200 bg-stone-100 px-1.5 py-1 align-middle text-left';
const DATA_CELL = 'min-w-0 border-b border-stone-200 px-1.5 py-1 align-top text-left';
const CALL_LINK =
  'cursor-help rounded-sm text-stone-900 underline decoration-stone-300 decoration-dotted underline-offset-[3px] hover:decoration-stone-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-500';
const SORT_NO_FALLBACK_BASE = (CALL_TABLE_BRAND_SORT_IDS.length + 1) * 1_000_000;
const SORT_BRAND_FALLBACK = CALL_TABLE_BRAND_SORT_IDS.length;

const srgb = (hex: string, i: number): number => {
  const raw = hex.trim().replace('#', '');
  const full = raw.length === 3 ? [...raw].map((c) => c + c).join('') : raw;
  const n = Number.parseInt(full.slice(i * 2, i * 2 + 2), 16);
  const s = (Number.isFinite(n) ? n : 255) / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string): number => 0.2126 * srgb(hex, 0) + 0.7152 * srgb(hex, 1) + 0.0722 * srgb(hex, 2);
/** 背景が黒寄りで人形アイコンが沈むときは、白に替える */
const inkOn = (bg: string, ink: string): string => {
  const bgL = luminance(bg);
  const inkL = luminance(ink);
  const ratio = (Math.max(bgL, inkL) + 0.05) / (Math.min(bgL, inkL) + 0.05);
  if (ratio >= 4.5) return ink;
  return bgL < inkL ? '#000000' : '#ffffff';
};

const defaultBrandId = (brands: { id: string; name: string; shortName?: string }[]): string =>
  brands.find((b) => /side-?m/i.test(`${b.name} ${b.shortName ?? ''}`))?.id ?? '';

/** 同じ (呼ぶ側 → 呼ばれる側) の組に属する1つの呼称 */
interface PreparedName {
  entry: CallEntry;
  callPatterns: string[];
  honorificPatterns: string[];
  firstPersonPatterns: string[];
  /** 一人称の呼称 (ポップアップには一人称パターンだけを出す) */
  isFirstPerson: boolean;
  haystack: string;
}

/** 逆方向の1つの呼称。呼び方と同じホバー内容を出す */
interface ReverseName {
  callName: string;
  callPatterns: string[];
  honorificPatterns: string[];
  firstPersonPatterns: string[];
  isFirstPerson: boolean;
  note: string;
}

/** 1行 = 同じ (呼ぶ側 → 呼ばれる側 / グループ) の組。呼称は優先度の高い順 */
interface PreparedCall {
  /** 組の代表 (優先度が最も高い呼称)。呼ぶ側・呼ばれる側の情報はここから読む */
  entry: CallEntry;
  names: PreparedName[];
  index: number;
  sortKey: CallSortKey;
  isGroup: boolean;
  callerBrandIds: string[];
  targetBrandIds: string[];
  callerUnitIds: string[];
  targetUnitIds: string[];
  reverse: { name: string; calls: ReverseName[] }[];
  ageDiff: string;
  /** 呼ぶ側・呼ばれる側のキーワード検索の対象 (キャラ名・読み・ユニット名・ブランド名など) */
  callerText: string;
  targetText: string;
  /** 呼称キーワードの対象 (呼び方・一人称・備考) */
  haystack: string;
}

async function loadDataset(): Promise<{ dataset: CallTableDataset; error?: string }> {
  try {
    const res = await fetch(withBase('/data/call-table.json'), { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { dataset: normalizeCallTableDataset(await res.json()) };
  } catch {
    return { dataset: normalizeCallTableDataset(callTable) };
  }
}

/** 絞り込み + 列見出しバーを、サイトヘッダー直下にまとめて固定する */
export function initCallTableStickyStack(): void {
  const stack = document.getElementById('ct-sticky-stack');
  const filter = document.getElementById('ct-filter');
  const siteHeader = document.querySelector<HTMLElement>('body > header');
  if (!stack || !siteHeader) return;
  const sync = (): void => {
    const headerH = siteHeader.getBoundingClientRect().height;
    stack.style.setProperty('--s-sticky-top', `${headerH}px`);
    filter?.style.setProperty('--s-sticky-top', `${headerH}px`);
  };
  sync();
  new ResizeObserver(sync).observe(siteHeader);
}

export async function initCallTable(): Promise<void> {
  const callerBrandEl = $<HTMLSelectElement>('ct-caller-brand');
  const targetBrandEl = $<HTMLSelectElement>('ct-target-brand');
  const callerEl = $<HTMLSelectElement>('ct-caller');
  const targetEl = $<HTMLSelectElement>('ct-target');
  const charEl = $<HTMLSelectElement>('ct-char');
  const charBrandEl = $<HTMLSelectElement>('ct-char-brand');
  const charRoleEl = $<HTMLSelectElement>('ct-char-role');
  const charRoleChipsEl = $('ct-char-role-chips');
  const toggleCopyEl = $<HTMLInputElement>('ct-toggle-copy');
  const callPatternEl = $<HTMLSelectElement>('ct-call-pattern');
  const honorificEl = $<HTMLSelectElement>('ct-honorific-pattern');
  const errorEl = $('ct-error');
  const toastEl = document.getElementById('ct-toast');

  const { dataset, error } = await loadDataset();
  const { entries, units, characters: rawCharacters } = dataset;
  const brands = sortCallTableBrands(dataset.brands);
  if (error) {
    errorEl.textContent = error;
    errorEl.classList.remove('hidden');
  }

  const charById = new Map<string, CallTableCharacter>(rawCharacters.map((c) => [c.id, c]));
  const charMaster = [...rawCharacters].sort((a, b) => compareCallTableCharacters(a, b, charById));
  const charByName = new Map<string, CallTableCharacter>();
  for (const c of charMaster) {
    if (!charByName.has(c.name)) charByName.set(c.name, c);
  }
  const resolveChar = (id?: string, name?: string): CallTableCharacter | undefined => {
    if (id && charById.has(id)) return charById.get(id);
    if (name && charByName.has(name)) return charByName.get(name);
    return undefined;
  };

  const allBrandIds = brands.map((b) => b.id);
  const compareCharName = (a: string, b: string): number => {
    const ca = charByName.get(a);
    const cb = charByName.get(b);
    if (ca && cb) return compareCallTableCharacters(ca, cb, charById);
    if (ca) return -1;
    if (cb) return 1;
    return a.localeCompare(b, 'ja');
  };

  // キャラクター順: Notion と同じブランド順 → No（その他は関連キャラ参照）
  const characterNames = new Set<string>();
  for (const c of charMaster) characterNames.add(c.name);
  for (const e of entries) {
    for (const name of [e.caller, e.target]) {
      if (name) characterNames.add(name);
    }
    for (const name of e.targetMembers ?? []) {
      if (name) characterNames.add(name);
    }
  }
  const characters = [...characterNames].sort(compareCharName);
  const charOrder = new Map(characters.map((n, i) => [n, i]));
  const byCharOrder = (a: string, b: string) => (charOrder.get(a) ?? 999_999) - (charOrder.get(b) ?? 999_999) || compareCharName(a, b);

  const callers = [...new Set(entries.map((e) => e.caller).filter(Boolean))].sort(byCharOrder);
  const targetChars = [...new Set(entries.map((e) => e.target).filter(Boolean))].sort(byCharOrder);
  const targetGroups = [...new Set(entries.map((e) => e.targetGroup).filter((v): v is string => !!v))];
  // 呼ばれる側のキャラの選択肢: 個別宛てのキャラに加えて、グループ宛てのメンバー (クイック検索で選べるため)
  const targetSelectChars = [
    ...new Set([...targetChars, ...entries.flatMap((e) => (e.targetGroup ? (e.targetMembers ?? []) : []))]),
  ].sort(byCharOrder);

  // 逆方向の呼称 (個別キャラ → 個別キャラ。一人称レコードは除く): "呼ぶ側|呼ばれる側" → 呼称
  const callsByPair = new Map<string, ReverseName[]>();
  for (const e of entries) {
    if (e.targetGroup || e.isSelf || !e.target || !e.callName) continue;
    const key = `${e.caller}|${e.target}`;
    const list = callsByPair.get(key) ?? [];
    if (list.some((n) => n.callName === e.callName)) continue;
    const callerMeta = resolveChar(e.callerId, e.caller);
    const callPatterns = splitPatterns(e.callPattern || callerMeta?.callPattern);
    list.push({
      callName: e.callName,
      callPatterns,
      honorificPatterns: splitPatterns(e.honorificPattern || callerMeta?.honorificPattern),
      firstPersonPatterns: splitPatterns(e.firstPersonPattern),
      isFirstPerson: isFirstPersonName({ isSelf: e.isSelf, callPatterns }),
      note: e.note?.trim() ?? '',
    });
    callsByPair.set(key, list);
  }

  // 旧URL (?target=グループ名) との互換
  const migratedQuery = migrateCallTableQuery(location.search);
  if (migratedQuery !== null) history.replaceState(null, '', `${location.pathname}${migratedQuery ? `?${migratedQuery}` : ''}`);
  const legacyTarget = new URLSearchParams(location.search).get('target') ?? '';
  if (legacyTarget && !targetChars.includes(legacyTarget) && targetGroups.includes(legacyTarget)) {
    const q = new URLSearchParams(location.search);
    q.set('target', `${GROUP_PREFIX}${legacyTarget}`);
    history.replaceState(null, '', `${location.pathname}?${q.toString()}`);
  }

  // 並び順用: 呼ぶ側のブランドを先に見る。マスタに無いキャラは、既知ブランドの後ろへ出現順で続ける
  const resolveSortChar = (id?: string, name?: string): { no: number | null; brandRank: number } | undefined => {
    const c = resolveChar(id, name);
    if (c) {
      const brandRank = isCallTableProducer(c) ? -1 : callTableCharacterSortMeta(c, charById).brandRank;
      return {
        brandRank: Number.isFinite(brandRank) ? brandRank : SORT_BRAND_FALLBACK,
        no: callTableCharacterSortOrdinal(c, charById, SORT_NO_FALLBACK_BASE),
      };
    }
    return name && charOrder.has(name)
      ? { brandRank: SORT_BRAND_FALLBACK, no: SORT_NO_FALLBACK_BASE + (charOrder.get(name) as number) }
      : undefined;
  };

  const callThumbFallback = (raw: string | undefined): string => {
    const value = raw?.trim() ?? '';
    if (!/^[a-z0-9][a-z0-9-]*\/[1-9]\d*\.webp$/.test(value)) return value;
    if (import.meta.env.DEV) return `/api/manual-image?thumb=${encodeURIComponent(value)}`;
    const base = siteConfig.thumbBaseUrl.replace(/\/+$/, '');
    return base ? `${base}/${value}` : '';
  };
  const thumbOf = (name: string): string => thumbnailByName(name, callThumbFallback(charByName.get(name)?.thumb));

  const unitById = new Map(units.map((u) => [u.id, u]));
  const brandById = new Map(brands.map((b) => [b.id, b]));
  const namesOf = (ids: string[], map: Map<string, { name: string }>): string[] => ids.map((id) => map.get(id)?.name ?? '').filter(Boolean);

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
    const isSelf = Boolean(e.isSelf || (!e.targetGroup && e.caller === e.target));
    const targetSide = targetSideChars({
      isSelf,
      isGroup: Boolean(e.targetGroup),
      callerChar: callerMeta,
      targetChar: targetMeta,
      memberChars: memberMetas,
    });
    const ageDiff = formatCallAgeDiff(callerMeta?.age, targetMeta?.age, { isGroup: Boolean(e.targetGroup), isSelf });
    const reverseSpeakers = e.targetGroup ? (e.targetMembers ?? []) : isSelf ? [] : [e.target];
    const reverse = reverseSpeakers
      .map((name) => ({ name, calls: callsByPair.get(`${name}|${e.caller}`) ?? [] }))
      .filter((r) => r.calls.length > 0);
    const callerChars = callerMeta ? [callerMeta] : [];
    const callerUnitIds = unitIdsOf(callerChars);
    const targetUnitIds = unitIdsOf(targetSide);
    const targetNames = e.targetGroup ? (e.targetMembers ?? []) : isSelf ? [e.caller] : [e.target];
    const names: PreparedName[] = members.map(({ entry: m }) => {
      const callPatterns = splitPatterns(m.callPattern || callerMeta?.callPattern);
      return {
        entry: m,
        callPatterns,
        honorificPatterns: splitPatterns(m.honorificPattern || callerMeta?.honorificPattern),
        firstPersonPatterns: splitPatterns(m.firstPersonPattern),
        isFirstPerson: isFirstPersonName({ isSelf: m.isSelf, callPatterns }),
        haystack: [m.callName, m.firstPerson ?? '', m.note ?? ''].join(' '),
      };
    });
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
      callerBrandIds: brandIdsOf(callerChars),
      targetBrandIds: brandIdsOf(targetSide),
      callerUnitIds,
      targetUnitIds,
      reverse,
      ageDiff,
      callerText: sideSearchText({
        chars: [{ name: e.caller, reading: callerMeta?.reading }],
        unitNames: namesOf(callerUnitIds, unitById),
        brandNames: namesOf(brandIdsOf(callerChars), brandById),
      }),
      targetText: sideSearchText({
        chars: [...targetNames.map((n) => ({ name: n })), ...targetSide],
        unitNames: namesOf(targetUnitIds, unitById),
        brandNames: namesOf(brandIdsOf(targetSide), brandById),
        extra: [e.targetGroup],
      }),
      haystack: names.map((n) => n.haystack).join(' '),
    };
  });

  const brandColorOf = (name: string): string => {
    const ids = charByName.get(name)?.brandIds ?? [];
    const hit = ids
      .map((id) => brandById.get(id))
      .filter((b): b is NonNullable<typeof b> => Boolean(b))
      .sort((a, b) => (a.no ?? 99) - (b.no ?? 99))[0];
    return hit?.color || '#e7e5e4';
  };

  const faceHtml = (name: string, size: string, extra = ''): string => {
    const src = thumbOf(name);
    const dim = size.includes('h-6') ? 24 : size.includes('h-5') ? 20 : 28;
    const shape = `${size} shrink-0 overflow-hidden rounded-full ${extra}`;
    if (src) {
      return `<img src="${esc(src)}" alt="" width="${dim}" height="${dim}" loading="lazy" class="${shape} bg-white object-cover" />`;
    }
    const bg = brandColorOf(name);
    const glyph = entryIconHtml(withBase('/icons/character.svg'), inkOn(bg, personalColor(name) || '#000000'), size.includes('h-5') ? 'h-3 w-3' : 'h-3.5 w-3.5');
    return `<span class="${shape} inline-flex items-center justify-center" style="background-color:${esc(bg)}" aria-hidden="true">${glyph}</span>`;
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
      cardText: '',
    });

  const charTriggerHtml = (name: string, id: string | undefined, cls: string): string =>
    `<span data-note-trigger="1" data-pop-kind="char" data-char-name="${esc(name)}" data-char-id="${esc(id ?? '')}" tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="ct-note-pop" class="cursor-help rounded-sm underline decoration-stone-400 decoration-dotted underline-offset-4 hover:text-accent-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-500 ${cls}">${esc(name)}<span class="sr-only">(プロフィール)</span></span>`;

  const firstPersonMark = '<span class="font-normal text-stone-400">（一人称）</span>';

  /** 呼称を「、」区切りの1行にし、列幅を超えるときは呼称ごとに改行する。1語が列より長いときはその語の中でも折り返す */
  const callLine = (parts: string[]): string =>
    parts
      .map((part, i) => {
        const comma = i < parts.length - 1 ? '<span class="text-stone-400" aria-hidden="true">、</span>' : '';
        return `<span class="inline-block max-w-full align-top [overflow-wrap:anywhere]">${part}${comma}</span>`;
      })
      .join('');

  const callTriggerHtml = (
    name: string,
    info: { isFirstPerson: boolean; callPatterns: string[]; honorificPatterns: string[]; firstPersonPatterns: string[]; note: string },
    stateCls = '',
    hit = false,
    route?: { from: string; to: string },
  ): string =>
    `<span data-note-trigger="1" data-pop-kind="call" data-note-title="${esc(name)}" data-note-from="${esc(route?.from ?? '')}" data-note-to="${esc(route?.to ?? '')}" data-note-info="${esc(encodeCallNameInfo({ firstPerson: info.isFirstPerson, call: info.callPatterns, honorific: info.honorificPatterns, firstPersonPatterns: info.firstPersonPatterns }))}" data-note-body="${esc(info.note)}" tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="ct-note-pop" class="${CALL_LINK}${stateCls}"${hit ? ' data-hit="1"' : ''}>${esc(name)}<span class="sr-only">(詳細)</span></span>`;

  const sideHtml = (icon: string, nameHtml: string): string =>
    `<span class="flex min-w-0 items-center gap-1.5"><span class="shrink-0">${icon}</span><span class="min-w-0">${nameHtml}</span></span>`;

  const itemHtml = (p: PreparedCall): string => {
    const e = p.entry;
    const isSelf = Boolean(e.isSelf || (!e.targetGroup && e.caller === e.target));
    const members = e.targetGroup ? (e.targetMembers ?? []) : [];
    const targetIcon = e.targetGroup
      ? members.length
        ? `<span class="inline-flex flex-wrap gap-0.5" aria-hidden="true">${members
            .slice(0, MEMBER_ICON_LIMIT)
            .map((n) => faceHtml(n, 'h-5 w-5'))
            .join('')}</span>`
        : '<span class="inline-block h-6 w-6 rounded-full bg-stone-200" aria-hidden="true"></span>'
      : faceHtml(isSelf ? e.caller : e.target, 'h-6 w-6');
    const targetName = e.targetGroup
      ? `<span class="sr-only">グループ</span><span class="font-medium text-stone-900">${esc(e.targetGroup)}</span>`
      : charTriggerHtml(isSelf ? e.caller : e.target, isSelf ? e.callerId : e.targetId, 'font-medium text-stone-900');
    const matched = matchedNames(p);
    const showCopy = toggleCopyEl.checked;
    const rowIsFirstPerson = isSelf || (p.names.length > 0 && p.names.every((n) => n.isFirstPerson));
    const nameParts = p.names.map((n, i) => {
      const isHit = matched?.has(n) ?? false;
      const stateCls = matched ? (isHit ? ' rounded bg-accent-50 px-0.5 ring-1 ring-accent-200' : ' opacity-55') : '';
      const hitMark = isHit ? '<span class="sr-only">(条件に一致)</span>' : '';
      const name = n.entry.callName;
      const mark = rowIsFirstPerson ? (i === p.names.length - 1 ? firstPersonMark : '') : n.isFirstPerson ? firstPersonMark : '';
      return `<span data-call-name="1">${callTriggerHtml(name, { isFirstPerson: n.isFirstPerson, callPatterns: n.callPatterns, honorificPatterns: n.honorificPatterns, firstPersonPatterns: n.firstPersonPatterns, note: n.entry.note?.trim() ?? '' }, stateCls, isHit, { from: e.caller, to: e.targetGroup || e.target })}${hitMark}</span>${mark}${showCopy ? copyButtonHtml(name) : ''}`;
    });
    // 話者が1人ならキャラ名は呼ばれる側の列にあるので省く。グループ宛てで話者が複数のときだけ、誰の呼び方かを残す
    const reverseParts = p.reverse.flatMap((r) =>
      r.calls.map((call, i) => {
        const prefix = p.reverse.length > 1 && i === 0 ? `<span class="text-stone-500">${esc(r.name)}：</span>` : '';
        const mark = call.isFirstPerson ? firstPersonMark : '';
        return `${prefix}<span data-call-name="1">${callTriggerHtml(call.callName, call, '', false, { from: r.name, to: e.caller })}</span>${mark}${showCopy ? copyButtonHtml(call.callName) : ''}`;
      }),
    );
    const ageHtml = p.ageDiff === '—' ? '<span class="text-stone-400">—</span>' : esc(p.ageDiff);
    return `<tr>
  <td class="${STUB_CELL}">${sideHtml(faceHtml(e.caller, 'h-6 w-6'), charTriggerHtml(e.caller, e.callerId, 'font-medium text-stone-900'))}</td>
  <td class="${STUB_CELL}">${sideHtml(targetIcon, targetName)}</td>
  <td class="${DATA_CELL} border-l border-stone-200"><div aria-label="呼び方(優先度順)">${callLine(nameParts)}</div></td>
  <td class="${DATA_CELL}">${reverseParts.length ? `<div aria-label="呼ばれ方">${callLine(reverseParts)}</div>` : ''}</td>
  <td class="${DATA_CELL} whitespace-nowrap text-stone-600" data-age-diff="1">${ageHtml}</td>
</tr>`;
  };

  if (brands.length > 0) for (const el of document.querySelectorAll('[data-ct-brand-field]')) el.classList.remove('hidden');
  if (units.length > 0) for (const el of document.querySelectorAll('[data-ct-unit-field]')) el.classList.remove('hidden');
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

  const groupGroupBrands = (map: Map<string, string[]>, group: string, ids: string[]): void => {
    map.set(group, [...new Set([...(map.get(group) ?? []), ...ids])]);
  };
  const brandOptions = [{ value: ALL_BRANDS, label: 'すべて' }, ...brands.map((b) => ({ value: b.id, label: b.name }))];
  const unitFacet = {
    values: units.map((u) => u.id),
    summaryText: (id: string): string => unitById.get(id)?.name ?? id,
    chipClass: UNIT_CHIP_CLASS,
    label: (id: string): string => unitSearchLabel(unitById.get(id)?.name ?? id),
  };

  const brandsOfName = (name: string): string[] => {
    const c = charByName.get(name);
    if (!c) return [];
    if (isCallTableProducer(c)) return allBrandIds;
    return c.brandIds ?? [];
  };
  const groupBrandIds = new Map<string, string[]>();
  for (const e of entries) {
    if (!e.targetGroup) continue;
    const metas = [...(e.targetIds ?? []).map((id) => charById.get(id)), ...(e.targetMembers ?? []).map((n) => charByName.get(n))].filter(
      (c): c is CallTableCharacter => Boolean(c),
    );
    groupGroupBrands(groupBrandIds, e.targetGroup, brandIdsOf(metas));
  }
  const optionHtml = (value: string, label: string): string => `<option value="${esc(value)}">${esc(label)}</option>`;
  const callerVisible = () => visibleByBrand(callers, brandsOfName, callerBrandEl.value);
  const targetVisible = () => {
    const brand = targetBrandEl.value;
    const vis = visibleByBrand(
      [...targetSelectChars, ...targetGroups.map((g) => `${GROUP_PREFIX}${g}`)],
      (v) => (v.startsWith(GROUP_PREFIX) ? (groupBrandIds.get(v.slice(GROUP_PREFIX.length)) ?? []) : brandsOfName(v)),
      brand,
    );
    return vis;
  };

  // キャラ指定: 呼ぶ側に現れるキャラ / 呼ばれる側に現れるキャラ (グループ宛てのメンバーを含む)
  const callerNameSet = new Set(callers);
  const targetNameSet = new Set([...targetChars, ...entries.flatMap((e) => (e.targetGroup ? (e.targetMembers ?? []) : []))]);
  const charAll = characters.filter((n) => callerNameSet.has(n) || targetNameSet.has(n));
  const currentRole = (): CharRole => (isCharRole(charRoleEl.value) ? charRoleEl.value : DEFAULT_CHAR_ROLE);
  const charVisible = (): Set<string> =>
    charChoices(currentRole(), {
      callers: [...callerNameSet],
      targets: [...targetNameSet],
      brandsOf: brandsOfName,
      brand: charBrandEl.value || ALL_BRANDS,
    });
  const quickOf = (api: StateApi): QuickCondition => {
    const role = api.select('charRole');
    return {
      char: api.select('char'),
      role: isCharRole(role) ? role : DEFAULT_CHAR_ROLE,
      brand: api.select('charBrand') || ALL_BRANDS,
      units: api.facet('charUnits'),
    };
  };
  const quickActive = (api: StateApi): boolean => isQuickActive(quickOf(api));
  const quickUnitsSelected = (): boolean => Boolean($('ct-char-units').querySelector('[data-facet="charUnits"][aria-pressed="true"]'));
  /** クイック検索中、または呼ばれる側のブランドが未指定なら、呼ばれる側も呼ぶ側のブランドを先に並べる */
  const preferCallerBrandOnTarget = (): boolean =>
    isQuickActive({
      char: charEl.value,
      role: currentRole(),
      brand: charBrandEl.value || ALL_BRANDS,
      units: quickUnitsSelected() ? ['x'] : [],
    }) ||
    !targetBrandEl.value ||
    targetBrandEl.value === ALL_BRANDS;
  const comparePrepared = (a: PreparedCall, b: PreparedCall): number =>
    compareCallSortKey(a.sortKey, b.sortKey, preferCallerBrandOnTarget()) || a.index - b.index;
  const detailBase = detailDefaults(defaultBrand || ALL_BRANDS);
  let prevQuickActive = false;
  const unitsWithBrand = units.map((u) => ({ id: u.id, brandIds: effectiveUnitBrandIds(u, charMaster) }));

  const cfg = $('ct-config').dataset;
  const progressive = progressiveOptions('ct', Number(cfg.pageSize) || siteConfig.callTablePageSize, { narrow: Number(cfg.mobilePageSize) || siteConfig.callTableMobilePageSize });

  const CALL_SORT_KEYS = [{ id: 'caller', label: '呼ぶ側の並び', type: 'text' as const }];
  const CALL_DEFAULT_SORT = [{ key: 'caller', dir: 'asc' as const }];

  const { render, setState, setSort } = createListPage<PreparedCall>({
    items: prepared,
    haystack: (p) => p.haystack,
    renderItem: itemHtml,
    searchEl: $<HTMLInputElement>('ct-search'),
    searchLabel: '呼称キーワード',
    texts: [
      { param: 'callerQ', el: $<HTMLInputElement>('ct-caller-q'), haystack: (p) => p.callerText },
      { param: 'targetQ', el: $<HTMLInputElement>('ct-target-q'), haystack: (p) => p.targetText },
    ],
    sorts: [
      {
        value: 'caller',
        compare: comparePrepared,
      },
    ],
    selects: [
      {
        param: 'char',
        el: charEl,
        options: charAll.map((n) => ({ value: n, label: n })),
        dynamic: {
          visible: charVisible,
          render: (vis) => optionHtml('', '指定しない') + charAll.filter((n) => !vis || vis.has(n)).map((n) => optionHtml(n, n)).join(''),
        },
        // 絞り込みは、詳細検索の該当する側の欄 (sync で写す) が行う
        test: () => true,
        summaryLabel: 'キャラクター',
      },
      {
        param: 'charRole',
        el: charRoleEl,
        options: CHAR_ROLES.map((r) => ({ value: r, label: CHAR_ROLE_LABELS[r] })),
        defaultValue: DEFAULT_CHAR_ROLE,
        inactive: (api) => !quickActive(api),
        // 全て は呼ぶ側・呼ばれる側の AND では表せないので、ここでどちらかに一致するカードだけ残す
        test: (p, v) => {
          if (v !== 'all') return true;
          const name = charEl.value;
          return matchQuick(p, { char: name, role: 'all', brand: charBrandEl.value || ALL_BRANDS, units: [] }, name ? charByName.get(name)?.id : undefined);
        },
        summaryLabel: '絞り込みタイプ',
      },
      {
        param: 'charBrand',
        el: charBrandEl,
        options: brandOptions,
        defaultValue: defaultBrand || ALL_BRANDS,
        test: () => true,
        summaryLabel: 'ブランド',
      },
      {
        param: 'callerBrand',
        inactive: quickActive,
        el: callerBrandEl,
        options: brandOptions,
        defaultValue: defaultBrand || ALL_BRANDS,
        test: (p, v) => matchBrand(p.callerBrandIds, v),
      },
      {
        param: 'targetBrand',
        inactive: quickActive,
        el: targetBrandEl,
        options: brandOptions,
        defaultValue: defaultBrand || ALL_BRANDS,
        test: (p, v) => matchBrand(p.targetBrandIds, v),
      },
      {
        param: 'caller',
        inactive: quickActive,
        el: callerEl,
        options: callers.map((n) => ({ value: n, label: n })),
        dynamic: {
          visible: callerVisible,
          render: (vis) => optionHtml('', 'すべて') + callers.filter((n) => !vis || vis.has(n)).map((n) => optionHtml(n, n)).join(''),
        },
        test: (p, v) => p.entry.caller === v,
      },
      {
        param: 'target',
        inactive: quickActive,
        el: targetEl,
        options: [...targetSelectChars.map((n) => ({ value: n, label: n })), ...targetGroups.map((g) => ({ value: `${GROUP_PREFIX}${g}`, label: g }))],
        dynamic: {
          visible: targetVisible,
          render: (vis) => {
            const chars = targetSelectChars.filter((n) => !vis || vis.has(n)).map((n) => optionHtml(n, n)).join('');
            const groups = targetGroups.filter((g) => !vis || vis.has(`${GROUP_PREFIX}${g}`)).map((g) => optionHtml(`${GROUP_PREFIX}${g}`, g)).join('');
            if (!groups) return optionHtml('', 'すべて') + chars;
            return `${optionHtml('', 'すべて')}<optgroup label="キャラクター">${chars}</optgroup><optgroup label="グループ">${groups}</optgroup>`;
          },
        },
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
    ],
    facets: [
      {
        ...unitFacet,
        param: 'callerUnits',
        el: $('ct-caller-units'),
        get: (p) => p.callerUnitIds,
        groups: () => groupUnitsByBrand(brands, unitsWithBrand, callerBrandEl.value),
        title: '呼ぶ側のユニット',
        inactive: quickActive,
        linked: ['charUnits'],
      },
      {
        ...unitFacet,
        param: 'targetUnits',
        el: $('ct-target-units'),
        get: (p) => p.targetUnitIds,
        groups: () => groupUnitsByBrand(brands, unitsWithBrand, targetBrandEl.value),
        title: '呼ばれる側のユニット',
        inactive: quickActive,
        linked: ['charUnits'],
      },
      {
        ...unitFacet,
        param: 'charUnits',
        el: $('ct-char-units'),
        get: (p) =>
          quickUnitIds(p, { char: charEl.value, role: currentRole(), brand: charBrandEl.value || ALL_BRANDS }, charByName.get(charEl.value)?.id),
        groups: () => {
          const grouped = groupUnitsByBrand(brands, unitsWithBrand, charBrandEl.value || ALL_BRANDS);
          const name = charEl.value;
          if (!name) return grouped;
          const allowed = new Set(charByName.get(name)?.unitIds ?? []);
          return grouped.map((g) => ({ ...g, values: g.values.filter((id) => allowed.has(id)) })).filter((g) => g.values.length > 0);
        },
        title: 'ユニット',
        linked: ['callerUnits', 'targetUnits'],
      },
    ],
    // 旧URL (?units=… で呼ぶ側/呼ばれる側の指定なし) は「どちらか」の意味のまま絞り込み、解除できるバナーで示す
    hidden: [
      {
        param: 'units',
        test: (p, v) => v.split(',').some((id) => p.callerUnitIds.includes(id) || p.targetUnitIds.includes(id)),
        describe: (v) => `ユニット(呼ぶ側・呼ばれる側どちらか): ${v.split(',').filter(Boolean).map((id) => esc(unitById.get(id)?.name ?? id)).join('、')}`,
      },
    ],
    paramOrder: CALL_TABLE_PARAM_ORDER,
    bannerEl: $('ct-banner'),
    summaryEl: $('ct-summary'),
    gridEl: $('ct-grid'),
    emptyEl: $('ct-empty'),
    progressive,
    arrange: (items) =>
      currentRole() === 'all'
        ? orderAllMode(
            items,
            (p) => p.entry,
            charEl.value,
            charEl.value ? charByName.get(charEl.value)?.id : undefined,
            charAll,
            comparePrepared,
          )
        : items,
    copyEl: $<HTMLButtonElement>('ct-copy-url'),
    resetEl: $('ct-reset'),
    sync: (changed, api) => {
      const q = quickOf(api);
      if (changed === null) {
        if (isQuickActive(q)) api.set(quickToDetail(q));
      } else if ((QUICK_PARAMS as readonly string[]).includes(changed)) {
        if (isQuickActive(q) || q.brand === ALL_BRANDS) api.set(quickToDetail(q));
        else if (prevQuickActive) api.set(detailBase);
      } else if (DETAIL_PARAMS.includes(changed) && isQuickActive(q)) {
        // 詳細側を編集したら、クイックの指定は解除する (写しだった値は詳細の条件としてそのまま残る)
        api.set(clearedQuick());
      }
      prevQuickActive = quickActive(api);
    },
    afterRender: (api) => {
      renderBrandIcons();
      renderCharIcons();
      renderRoleChips();
      renderModeNotes(api);
    },
  });

  createNotionSortPopup({
    button: $<HTMLButtonElement>('ct-sort-btn'),
    anchor: $('ct-sort-wrap'),
    keys: CALL_SORT_KEYS,
    defaultRules: CALL_DEFAULT_SORT,
    allowAdd: false,
    onChange: () => setSort('caller'),
  });

  toggleCopyEl.checked = false;
  toggleCopyEl.addEventListener('change', () => render());

  // --- クイック検索 / 詳細検索の切り替えと、クイックの役割 (呼ぶ側 / 呼ばれる側) ---
  function renderBrandIcons(): void {
    const brandIconsEl = $('ct-char-brand-icons');
    const cur = charBrandEl.value || defaultBrand || ALL_BRANDS;
    const items = [{ id: ALL_BRANDS, name: 'すべて', color: '' }, ...brands.map((b) => ({ id: b.id, name: b.shortName || b.name, color: b.color }))];
    brandIconsEl.innerHTML = items
      .map((b) => {
        const mark = b.color
          ? `<span aria-hidden="true" class="inline-block h-4 w-4 rounded-full border border-black/15" style="background-color:${esc(b.color)}"></span>`
          : '';
        return chip(`data-brand="${esc(b.id)}"`, `${mark}${esc(b.name)}`, b.id === cur, '!gap-1 !px-2 !py-1');
      })
      .join('');
  }
  function renderCharIcons(): void {
    const charIconsEl = $('ct-char-icons');
    const vis = charVisible();
    const names = charAll.filter((n) => !vis || vis.has(n));
    const cur = charEl.value;
    const none = chip('data-char=""', '指定しない', cur === '');
    const faceChip = (n: string): string =>
      chip(`data-char="${esc(n)}"`, characterSearchLabel(n, callThumbFallback(charByName.get(n)?.thumb)), n === cur, CHARACTER_CHIP_CLASS);

    const producers = names.filter((n) => n === CALL_TABLE_PRODUCER_NAME);
    const rest = names.filter((n) => n !== CALL_TABLE_PRODUCER_NAME);
    const primary = rest.filter((n) => isCallTablePrimaryType(charByName.get(n)?.type));
    const secondary = rest.filter((n) => !isCallTablePrimaryType(charByName.get(n)?.type));

    const primaryHtml = [...producers, ...primary].map(faceChip).join('');
    const secondaryHtml =
      secondary.length > 0
        ? `<details class="w-full min-w-0 rounded-lg border border-stone-200 bg-stone-50/80 p-2 open:pb-2"><summary class="cursor-pointer select-none text-xs font-medium text-stone-600">その他のキャラクター（${secondary.length}）</summary><div class="mt-2 flex w-full flex-wrap gap-1.5" role="presentation">${secondary.map(faceChip).join('')}</div></details>`
        : '';

    charIconsEl.innerHTML = none + primaryHtml + secondaryHtml;
  }
  $('ct-char-brand-icons').addEventListener('click', (ev) => {
    const id = (ev.target as HTMLElement).closest<HTMLElement>('[data-brand]')?.dataset.brand;
    if (id === undefined || id === charBrandEl.value) return;
    charBrandEl.value = id;
    charBrandEl.dispatchEvent(new Event('change'));
  });
  $('ct-char-icons').addEventListener('click', (ev) => {
    const btn = (ev.target as HTMLElement).closest<HTMLElement>('[data-char]');
    if (!btn || (btn.dataset.char ?? '') === charEl.value) return;
    charEl.value = btn.dataset.char ?? '';
    charEl.dispatchEvent(new Event('change'));
  });

  function renderRoleChips(): void {
    const cur = currentRole();
    charRoleChipsEl.innerHTML = CHAR_ROLES.map((r) => chip(`data-role="${r}"`, esc(CHAR_ROLE_LABELS[r]), r === cur)).join('');
  }
  charRoleChipsEl.addEventListener('click', (ev) => {
    const role = (ev.target as HTMLElement).closest<HTMLElement>('[data-role]')?.dataset.role ?? '';
    if (!isCharRole(role) || role === currentRole()) return;
    charRoleEl.value = role;
    charRoleEl.dispatchEvent(new Event('change'));
  });

  /** 詳細検索の 呼ぶ側/呼ばれる側 のブランド・ユニット・キャラが、既定のまま (絞り込みなし相当) か */
  function detailIsDefault(api: StateApi): boolean {
    return (
      Object.entries(detailBase.selects).every(([param, v]) => api.select(param) === v) &&
      Object.keys(detailBase.facets).every((param) => api.facet(param).length === 0)
    );
  }

  function renderModeNotes(api: StateApi): void {
    const active = quickActive(api);
    const detailNote = document.getElementById('ct-detail-note');
    const quickNote = document.getElementById('ct-quick-note');
    if (detailNote) {
      detailNote.textContent = 'クイック検索の指定を、呼ぶ側/呼ばれる側の該当する欄に反映しています。ここを編集するとクイック検索の指定は解除され、この内容が詳細検索の条件になります。';
      detailNote.classList.toggle('hidden', !active);
    }
    if (quickNote) {
      const text = active
        ? ''
        : !detailIsDefault(api)
          ? '詳細検索の条件で絞り込み中です(詳細検索タブで確認できます)。ここで条件を指定すると、詳細検索の呼ぶ側/呼ばれる側の指定はクイックの内容に置き換わります。'
          : defaultBrand
            ? 'ブランドを選ぶと、そのブランドのキャラクターとユニットだけを表示します。'
            : '';
      quickNote.textContent = text;
      quickNote.classList.toggle('hidden', !text);
    }
  }

  const modeTabs = { quick: $('ct-mode-quick'), detail: $('ct-mode-detail') };
  const modePanes = { quick: $('ct-pane-quick'), detail: $('ct-pane-detail') };
  const setMode = (mode: 'quick' | 'detail', focus = false): void => {
    for (const m of ['quick', 'detail'] as const) {
      const on = m === mode;
      modeTabs[m].setAttribute('aria-selected', String(on));
      modeTabs[m].tabIndex = on ? 0 : -1;
      modeTabs[m].className = `rounded-md px-4 py-1 text-xs font-bold ${on ? 'bg-white text-accent-800 shadow-sm' : 'text-stone-600 hover:text-stone-900'}`;
      modePanes[m].hidden = !on;
    }
    if (focus) modeTabs[mode].focus();
  };
  for (const m of ['quick', 'detail'] as const) {
    modeTabs[m].addEventListener('click', () => setMode(m));
    modeTabs[m].addEventListener('keydown', (ev) => {
      if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight' && ev.key !== 'Home' && ev.key !== 'End') return;
      ev.preventDefault();
      setMode(ev.key === 'ArrowLeft' || ev.key === 'Home' ? 'quick' : 'detail', true);
    });
  }
  // 詳細検索の条件が URL にあるときは詳細検索タブから開く (クイックの指定、または条件なしならクイック)
  const detailInUrl = DETAIL_PARAMS.some((k) => new URLSearchParams(location.search).has(k));
  setMode(detailInUrl ? 'detail' : 'quick');

  /** 指定キャラを、その役割で探す。クイック検索へ入力した形にして、詳細検索の該当する側へ写す。ブランド・ユニットは外す (他ブランドのキャラでも 0 件にしない) */
  const searchCharAs = (name: string, role: CharRole): void => {
    const q: QuickCondition = { char: name, role, brand: ALL_BRANDS, units: [] };
    const d = quickToDetail(q);
    setState({
      selects: { char: name, charRole: role, charBrand: ALL_BRANDS, ...d.selects },
      facets: { charUnits: [], ...d.facets },
    });
    setMode('quick');
  };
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
  let refocusing = false;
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
    if (returnFocus && trigger.isConnected) {
      // フォーカスを戻したときに focusin でポップアップが開き直さないようにする
      refocusing = true;
      trigger.focus();
      refocusing = false;
    }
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

  const notePopActionsEl = document.getElementById('ct-note-pop-actions');

  /** 暗い詳細カード上のパターンチップ。参考レイアウトに合わせ、塗りは濃く文字は明るくする */
  const DARK_CHIP: Record<string, string> = {
    gray: 'border-stone-500 bg-transparent text-stone-200',
    brown: 'border-amber-700 bg-amber-900 text-amber-100',
    orange: 'border-orange-700 bg-orange-900 text-orange-100',
    yellow: 'border-yellow-700 bg-yellow-900 text-yellow-100',
    green: 'border-green-700 bg-green-800 text-green-100',
    blue: 'border-sky-700 bg-sky-900 text-sky-100',
    purple: 'border-purple-700 bg-purple-900 text-purple-100',
    pink: 'border-pink-700 bg-pink-900 text-pink-100',
    red: 'border-red-700 bg-red-900 text-red-100',
  };
  const darkChipClass = (color: string | undefined): string => DARK_CHIP[color ?? 'gray'] ?? DARK_CHIP.gray;

  const appendRows = (rows: DetailRow[], emptyText: string): void => {
    if (!notePopBodyEl) return;
    if (rows.length === 0) {
      const p = document.createElement('p');
      p.className = 'text-stone-400';
      p.textContent = emptyText;
      notePopBodyEl.append(p);
      return;
    }
    for (const r of rows) {
      const row = document.createElement('div');
      row.className = 'mt-2 grid grid-cols-[5.25rem_minmax(0,1fr)] items-start gap-x-2 first:mt-0';
      const dt = document.createElement('div');
      dt.className = 'pt-0.5 text-[11px] text-stone-400';
      dt.textContent = r.label;
      const dd = document.createElement('div');
      dd.className = 'whitespace-pre-wrap break-words leading-relaxed text-stone-100';
      if (r.chips) {
        dd.className = 'flex flex-wrap gap-1';
        dd.setAttribute('role', 'list');
        dd.setAttribute('aria-label', r.label);
        for (const chip of r.chips) {
          const span = document.createElement('span');
          span.setAttribute('role', 'listitem');
          span.className = `inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] leading-none ${darkChipClass(chip.color)}`;
          span.textContent = chip.text;
          dd.append(span);
        }
      } else if (r.linked) appendLinkedText(dd, r.value);
      else dd.textContent = r.value;
      row.append(dt, dd);
      notePopBodyEl.append(row);
    }
  };

  // キャラクターDB (詳細ページと同じデータ) は初回に遅延読み込みし、呼称表マスタに無いプロフィール項目 (誕生日・身長・出身など) を補う
  let profiles: Map<string, CharacterEntry> | null = null;
  let profilesPromise: Promise<void> | null = null;
  const ensureProfiles = (): Promise<void> => {
    profilesPromise ??= import('../lib/characters')
      .then((m) => m.loadCharactersClient())
      .then((r) => {
        profiles = profileIndex(r.characters);
      })
      .catch((e) => {
        console.warn('[okoge-log] プロフィールの取得に失敗しました', e);
        profiles = new Map();
      });
    return profilesPromise;
  };

  const profileOf = (t: HTMLElement): { meta?: CallTableCharacter; entry?: CharacterEntry } => {
    const name = t.dataset.charName ?? '';
    const meta = resolveChar(t.dataset.charId || undefined, name);
    return { meta, entry: profiles?.get(profileKey(meta?.name ?? name)) };
  };

  const renderCharBody = (t: HTMLElement): void => {
    if (!notePopBodyEl) return;
    const { meta, entry } = profileOf(t);
    appendRows(
      characterProfileRows({
        meta,
        brandNames: namesOf(meta?.brandIds ?? [], brandById),
        unitNames: namesOf(meta?.unitIds ?? [], unitById),
        profile: entry,
      }),
      profiles ? 'プロフィール情報は登録されていません。' : 'プロフィールを読み込み中…',
    );
    if (!profiles) {
      void ensureProfiles().then(() => {
        if (noteTrigger === t) renderNoteBody(t);
      });
    }
    if (entry) {
      const a = document.createElement('a');
      a.href = withBase(`/characters/${entry.id}/`);
      a.textContent = 'キャラクター詳細ページへ';
      a.className = 'mt-2 inline-block text-accent-300 underline underline-offset-2 hover:text-white';
      notePopBodyEl.append(a);
    }
  };

  const renderNoteActions = (t: HTMLElement): void => {
    if (!notePopActionsEl) return;
    notePopActionsEl.textContent = '';
    if (t.dataset.popKind === 'call') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.callCopy = '1';
      btn.dataset.copyText = t.dataset.noteTitle ?? '';
      btn.className = 'rounded-full border border-stone-500 px-3 py-1 text-[11px] font-medium text-stone-100 hover:border-stone-300 hover:text-white focus-visible:outline-2 focus-visible:outline-accent-300';
      btn.textContent = '呼称をコピー';
      notePopActionsEl.append(btn);
      notePopActionsEl.classList.remove('hidden');
      notePopActionsEl.classList.add('flex');
      return;
    }
    const name = t.dataset.popKind === 'char' ? (t.dataset.charName ?? '') : '';
    const roles: CharRole[] = !name ? [] : [...(callerNameSet.has(name) ? (['caller'] as const) : []), ...(targetNameSet.has(name) ? (['target'] as const) : [])];
    for (const role of roles) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.searchRole = role;
      btn.dataset.searchChar = name;
      btn.className =
        'rounded-full border border-stone-500 px-2.5 py-1 text-[11px] font-medium text-stone-100 hover:border-accent-300 hover:text-accent-300 focus-visible:outline-2 focus-visible:outline-accent-300';
      btn.textContent = role === 'caller' ? '呼ぶ側で探す' : '呼ばれる側で探す';
      notePopActionsEl.append(btn);
    }
    notePopActionsEl.classList.toggle('hidden', roles.length === 0);
    notePopActionsEl.classList.toggle('flex', roles.length > 0);
  };

  function renderNoteBody(t: HTMLElement): void {
    if (!notePopBodyEl || !notePopTitleEl) return;
    notePopBodyEl.textContent = '';
    if (t.dataset.popKind === 'char') {
      notePopTitleEl.textContent = t.dataset.charName ?? '';
      renderCharBody(t);
    } else {
      notePopTitleEl.textContent = t.dataset.noteTitle ?? '';
      const from = t.dataset.noteFrom ?? '';
      const to = t.dataset.noteTo ?? '';
      if (from && to) {
        const route = document.createElement('p');
        route.className = 'mb-2 text-[11px] text-stone-400';
        route.textContent = `${from} → ${to}`;
        notePopBodyEl.append(route);
      }
      const info = decodeCallNameInfo(t.dataset.noteInfo);
      appendRows(
        callNameDetailRows({
          callPatterns: info.call,
          honorificPatterns: info.honorific,
          firstPerson: info.firstPerson,
          firstPersonPatterns: info.firstPersonPatterns,
          note: t.dataset.noteBody,
        }),
        info.firstPerson ? '一人称パターンは登録されていません。' : '呼称パターン・敬称パターン・備考は登録されていません。',
      );
    }
    renderNoteActions(t);
    placeNotePop();
  }

  const openNotePop = (trigger: HTMLElement, pin: boolean): void => {
    if (!notePopEl || !notePopTitleEl) return;
    clearNoteTimer();
    if (noteTrigger && noteTrigger !== trigger) noteTrigger.setAttribute('aria-expanded', 'false');
    if (noteTrigger !== trigger) {
      noteTrigger = trigger;
      notePinned = false;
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
    if (t && !refocusing) openNotePop(t, false);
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
  notePopActionsEl?.addEventListener('click', (ev) => {
    const copyBtn = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-call-copy]');
    if (copyBtn) {
      const text = copyBtn.dataset.copyText ?? '';
      const done = (): void => {
        copyBtn.textContent = 'コピーしました';
        window.setTimeout(() => {
          if (copyBtn.isConnected) copyBtn.textContent = '呼称をコピー';
        }, 1600);
      };
      if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(text).then(done, () => { fallbackCopy(text); done(); });
      else {
        fallbackCopy(text);
        done();
      }
      return;
    }
    const btn = (ev.target as HTMLElement).closest<HTMLElement>('[data-search-role]');
    const role = btn?.dataset.searchRole ?? '';
    if (!btn || !isCharRole(role)) return;
    const name = btn.dataset.searchChar ?? '';
    closeNotePop();
    searchCharAs(name, role);
  });
  window.setTimeout(() => void ensureProfiles(), 1200);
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
