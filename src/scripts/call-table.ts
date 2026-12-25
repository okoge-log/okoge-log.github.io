import { siteConfig } from '../config/site';
import callTable from '../data/call-table.json';
import {
  ALL_BRANDS,
  brandIdsOf,
  effectiveUnitBrandIds,
  groupUnitsByBrand,
  matchBrand,
  matchCallerFilter,
  migrateCallTableQuery,
  sideSearchText,
  targetSideChars,
  unitIdsOf,
  visibleByBrand,
} from '../lib/call-table-filter';
import { groupCallEntries, hasNameWithPatterns, matchCallNames, withReverseOnlyPairs, type CallNameMatchInput } from '../lib/call-table-group';
import { decodeCallNameInfo, encodeCallNameInfo, isFirstPersonName, sortPatterns, splitPatterns } from '../lib/call-table-patterns';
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
import { charChoices, focusGroupName, orderAllMode, orderByCallFocus, type CallFocus, type CharRole } from '../lib/call-table-role';
import { normalizeText } from '../lib/kana';
import { splitLinks } from '../lib/linkify';
import {
  CALL_TABLE_PRODUCER_NAME,
  CALL_TABLE_BRAND_SORT_IDS,
  brandIdsForCallTableCharacter,
  callTableCharacterSortMeta,
  callTableCharacterSortOrdinal,
  callTableProducerBrandIds,
  compareCallTableCharacters,
  isCallTablePrimaryType,
  isCallTableProducer,
  sortCallTableBrands,
} from '../lib/call-table-character-sort';
import { callSortKey, compareCallSortKey, selectedCallerBrandRank, type CallSortKey } from '../lib/call-table-sort';
import { entryIconHtml } from '../lib/entry-icon';
import { formatCallAgeDiff, normalizeCallTableDataset } from '../lib/normalize';
import { personalColor } from '../lib/palette';
import { CHARACTER_CHIP_CLASS, UNIT_CHIP_CLASS, characterSearchLabel, unitSearchLabel } from '../lib/search-chip';
import { thumbnailByName } from '../lib/thumbnail';
import type { CallEntry, CallTableCharacter, CallTableDataset, CharacterEntry } from '../lib/types';
import { withBase } from '../lib/url';
import { encodeSortParam, parseSortToken, rulesFromSortParam, type SortRule } from '../lib/notion-sort';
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
  const charEl = $<HTMLSelectElement>('ct-char');
  const charBrandEl = $<HTMLSelectElement>('ct-char-brand');
  const callerIconQueryEl = $<HTMLInputElement>('ct-caller-icon-q');
  const targetIconQueryEl = $<HTMLInputElement>('ct-target-icon-q');
  const callPatternEl = $<HTMLSelectElement>('ct-call-pattern');
  const honorificEl = $<HTMLSelectElement>('ct-honorific-pattern');
  const errorEl = $('ct-error');

  const { dataset, error } = await loadDataset();
  const { entries, units, characters: rawCharacters } = dataset;
  const brands = sortCallTableBrands(dataset.brands);
  if (error) {
    errorEl.textContent = error;
    errorEl.classList.remove('hidden');
  }

  const producerBrandIds = callTableProducerBrandIds(brands);
  for (const c of rawCharacters) {
    if (isCallTableProducer(c)) c.brandIds = brandIdsForCallTableCharacter(c, producerBrandIds);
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

  const pairs = withReverseOnlyPairs(groupCallEntries(entries));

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
    const names: PreparedName[] = members.filter(({ entry: m }) => m.callName).map(({ entry: m }) => {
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
      haystack: names.length
        ? names.map((n) => n.haystack).join(' ')
        : reverse.flatMap((r) => r.calls.map((call) => [call.callName, call.note].join(' '))).join(' '),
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

  /** いま有効な呼称単位の条件 (呼称パターン・敬称パターン・キーワード) に合う呼称を、組ごとに求める */
  const matchedNames = (p: PreparedCall): Set<PreparedName> | null =>
    matchCallNames(p.names, {
      callPattern: callPatternEl.value,
      honorificPattern: honorificEl.value,
      query: $<HTMLInputElement>('ct-search').value,
      cardText: '',
    });

  /** 呼び方が無い組は、呼ばれ方のパターンで絞り込む */
  const patternNames = (p: PreparedCall): CallNameMatchInput[] =>
    p.names.length
      ? p.names
      : p.reverse.flatMap((r) =>
          r.calls.map((call) => ({
            callPatterns: call.callPatterns,
            honorificPatterns: call.honorificPatterns,
            haystack: call.callName,
          })),
        );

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
    const rowIsFirstPerson = isSelf || (p.names.length > 0 && p.names.every((n) => n.isFirstPerson));
    const nameParts = p.names.map((n, i) => {
      const isHit = matched?.has(n) ?? false;
      const stateCls = matched ? (isHit ? ' rounded bg-accent-50 px-0.5 ring-1 ring-accent-200' : ' opacity-55') : '';
      const hitMark = isHit ? '<span class="sr-only">(条件に一致)</span>' : '';
      const name = n.entry.callName;
      const mark = rowIsFirstPerson ? (i === p.names.length - 1 ? firstPersonMark : '') : n.isFirstPerson ? firstPersonMark : '';
      return `<span data-call-name="1">${callTriggerHtml(name, { isFirstPerson: n.isFirstPerson, callPatterns: n.callPatterns, honorificPatterns: n.honorificPatterns, firstPersonPatterns: n.firstPersonPatterns, note: n.entry.note?.trim() ?? '' }, stateCls, isHit, { from: e.caller, to: e.targetGroup || e.target })}${hitMark}</span>${mark}`;
    });
    // 話者が1人ならキャラ名は呼ばれる側の列にあるので省く。グループ宛てで話者が複数のときだけ、誰の呼び方かを残す
    const reverseParts = p.reverse.flatMap((r) =>
      r.calls.map((call, i) => {
        const prefix = p.reverse.length > 1 && i === 0 ? `<span class="text-stone-500">${esc(r.name)}：</span>` : '';
        const mark = call.isFirstPerson ? firstPersonMark : '';
        return `${prefix}<span data-call-name="1">${callTriggerHtml(call.callName, call, '', false, { from: r.name, to: e.caller })}</span>${mark}`;
      }),
    );
    const ageHtml = p.ageDiff === '—' ? '<span class="text-stone-400">—</span>' : esc(p.ageDiff);
    return `<tr>
  <td class="${STUB_CELL}">${sideHtml(faceHtml(e.caller, 'h-6 w-6'), charTriggerHtml(e.caller, e.callerId, 'font-medium text-stone-900'))}</td>
  <td class="${STUB_CELL} border-l border-stone-200">${sideHtml(targetIcon, targetName)}</td>
  <td class="${DATA_CELL} border-l border-stone-200"><div aria-label="呼び方(優先度順)">${callLine(nameParts)}</div></td>
  <td class="${DATA_CELL} border-l border-stone-200">${reverseParts.length ? `<div aria-label="呼ばれ方">${callLine(reverseParts)}</div>` : ''}</td>
  <td class="${DATA_CELL} border-l border-stone-200 whitespace-nowrap text-stone-600" data-age-diff="1">${ageHtml}</td>
</tr>`;
  };

  if (brands.length > 0) for (const el of document.querySelectorAll('[data-ct-brand-field]')) el.classList.remove('hidden');
  if (units.length > 0) for (const el of document.querySelectorAll('[data-ct-unit-field]')) el.classList.remove('hidden');
  const patternValues = (kind: 'call' | 'honorific', pick: (n: PreparedName) => string[]): string[] =>
    sortPatterns(kind, [...new Set(prepared.flatMap((p) => p.names.flatMap(pick)))]);
  const callPatterns = patternValues('call', (n) => n.callPatterns);
  const honorificPatterns = patternValues('honorific', (n) => n.honorificPatterns);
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
  const currentRole = (): CharRole => 'all';
  const brandChosen = (value: string): boolean => Boolean(value) && value !== ALL_BRANDS;
  const iconQuery = (el: HTMLInputElement): string => normalizeText(el.value.trim());
  const iconMatches = (query: string, ...parts: string[]): boolean =>
    !query || normalizeText(parts.filter(Boolean).join('\n')).includes(query);
  const charVisible = (): Set<string> =>
    charChoices(currentRole(), {
      callers: [...callerNameSet],
      targets: [...targetNameSet],
      brandsOf: brandsOfName,
      brand: charBrandEl.value || ALL_BRANDS,
    });
  const quickOf = (api: StateApi): QuickCondition => ({
    char: api.select('char'),
    role: 'all',
    brand: api.select('charBrand') || ALL_BRANDS,
    units: api.facet('charUnits'),
  });
  const quickActive = (api: StateApi): boolean => isQuickActive(quickOf(api), defaultBrand || ALL_BRANDS);
  const quickUnitsSelected = (): boolean => Boolean($('ct-char-units').querySelector('[data-facet="charUnits"][aria-pressed="true"]'));
  /** クイック検索中、または呼ばれる側のブランドが未指定なら、呼ばれる側も呼ぶ側のブランドを先に並べる */
  const preferCallerBrandOnTarget = (): boolean =>
    isQuickActive({
      char: charEl.value,
      role: currentRole(),
      brand: charBrandEl.value || ALL_BRANDS,
      units: quickUnitsSelected() ? ['x'] : [],
    }, defaultBrand || ALL_BRANDS) ||
    !targetBrandEl.value ||
    targetBrandEl.value === ALL_BRANDS;
  const isIdol = (id: string | undefined, name: string | undefined): boolean => resolveChar(id, name)?.type === 'アイドル';
  const selectedBrandTargetOrder = (p: PreparedCall, brand: string): number => {
    const names = p.entry.targetGroup ? (p.entry.targetMembers ?? []) : [p.entry.target];
    const ids = p.entry.targetGroup ? (p.entry.targetIds ?? []) : [p.entry.targetId];
    let best = Number.POSITIVE_INFINITY;
    names.forEach((name, i) => {
      const c = resolveChar(ids[i], name);
      if (!(c?.brandIds ?? []).includes(brand)) return;
      best = Math.min(best, charOrder.get(c.name) ?? Number.POSITIVE_INFINITY);
    });
    return best;
  };
  const brandRankOfCall = (p: PreparedCall, brand: string): number =>
    selectedCallerBrandRank({
      brand,
      callerBrandIds: p.callerBrandIds,
      targetBrandIds: p.targetBrandIds,
      callerIdol: isIdol(p.entry.callerId, p.entry.caller),
      targetIdol: p.entry.targetGroup
        ? (p.entry.targetMembers ?? []).some((name, i) => {
            const c = resolveChar(p.entry.targetIds?.[i], name);
            return c?.type === 'アイドル' && (c.brandIds ?? []).includes(brand);
          })
        : isIdol(p.entry.targetId, p.entry.target) && p.targetBrandIds.includes(brand),
    });
  const callerCharOrder = (p: PreparedCall): number => charOrder.get(p.entry.caller) ?? Number.POSITIVE_INFINITY;
  const CALL_SORT_KEYS = [{ id: 'caller', label: '呼ぶ側の並び', type: 'text' as const }];
  const CALL_DEFAULT_SORT: SortRule[] = [{ key: 'caller', dir: 'asc' }];
  const initialCallSort = rulesFromSortParam(new URLSearchParams(location.search).get('sort'), CALL_SORT_KEYS, CALL_DEFAULT_SORT);
  let callSortRules: SortRule[] = initialCallSort.map((rule) => ({ ...rule }));
  const callSortDesc = (): boolean => callSortRules[0]?.key === 'caller' && callSortRules[0]?.dir === 'desc';
  const comparePreparedAsc = (a: PreparedCall, b: PreparedCall): number => {
    const brand = callerBrandEl.value;
    if (brand && brand !== ALL_BRANDS) {
      const rankA = brandRankOfCall(a, brand);
      const rank = rankA - brandRankOfCall(b, brand);
      if (rank) return rank;
      const charDiff =
        rankA >= 2 ? selectedBrandTargetOrder(a, brand) - selectedBrandTargetOrder(b, brand) : callerCharOrder(a) - callerCharOrder(b);
      if (charDiff) return charDiff;
    } else {
      const brandDiff = a.sortKey.callerBrandRank - b.sortKey.callerBrandRank;
      if (brandDiff) return brandDiff;
      const charDiff = callerCharOrder(a) - callerCharOrder(b);
      if (charDiff) return charDiff;
    }
    return compareCallSortKey(a.sortKey, b.sortKey, preferCallerBrandOnTarget()) || a.index - b.index;
  };
  const comparePrepared = (a: PreparedCall, b: PreparedCall): number => {
    const cmp = comparePreparedAsc(a, b);
    return callSortDesc() ? -cmp : cmp;
  };
  const detailBase = detailDefaults(defaultBrand || ALL_BRANDS);
  let prevQuickActive = false;
  const unitsWithBrand = units.map((u) => ({ id: u.id, brandIds: effectiveUnitBrandIds(u, charMaster) }));
  /** ユニットボタンの上にブランド名は出さない。複数ブランドのユニットは1回だけ出す */
  const unitChoices = (brandValue: string, allow?: Set<string>): { values: string[] }[] => {
    const seen = new Set<string>();
    const values: string[] = [];
    for (const group of groupUnitsByBrand(brands, unitsWithBrand, brandValue)) {
      for (const id of group.values) {
        if (seen.has(id) || (allow && !allow.has(id))) continue;
        seen.add(id);
        values.push(id);
      }
    }
    return values.length ? [{ values }] : [];
  };

  const cfg = $('ct-config').dataset;
  const progressive = progressiveOptions('ct', Number(cfg.pageSize) || siteConfig.callTablePageSize, { narrow: Number(cfg.mobilePageSize) || siteConfig.callTableMobilePageSize });

  let listApi: StateApi | null = null;
  const picked = (param: 'caller' | 'target' | 'callerUnits' | 'targetUnits'): string[] => listApi?.facet(param) ?? [];
  const focusId = (name: string): string | undefined => charByName.get(name)?.id;
  /** キャラ指定があるときだけ、キャラごとの表示に切り替える */
  const targetSpecified = (): boolean =>
    brandChosen(targetBrandEl.value) || picked('target').length > 0 || picked('targetUnits').length > 0;
  const targetNamesOf = (p: PreparedCall): string[] => {
    const e = p.entry;
    const values = new Set<string>();
    if (e.caller) values.add(e.caller);
    if (e.target) values.add(e.target);
    if (e.targetGroup) {
      values.add(`${GROUP_PREFIX}${e.targetGroup}`);
      for (const n of e.targetMembers ?? []) values.add(n);
      for (const id of e.targetIds ?? []) {
        const name = charById.get(id)?.name;
        if (name) values.add(name);
      }
    }
    return [...values];
  };
  const callFocuses = (): CallFocus[] => {
    const quick = charEl.value;
    if (quick) return [{ name: quick, id: focusId(quick), side: 'both' }];
    const byCallerSort = (a: string, b: string): number => {
      const order = byCharOrder(a, b);
      return callSortDesc() ? -order : order;
    };
    const callers = [...picked('caller')].sort(byCallerSort);
    if (callers.length) {
      const side = targetSpecified() ? ('caller' as const) : ('both' as const);
      return callers.map((name) => ({ name, id: focusId(name), side }));
    }
    const targets = picked('target').filter((value) => !value.startsWith(GROUP_PREFIX)).sort(byCallerSort);
    return targets.map((name) => ({ name, id: focusId(name), side: 'target' as const }));
  };

  $('ct-reset').addEventListener('click', () => {
    callSortRules = CALL_DEFAULT_SORT.map((rule) => ({ ...rule }));
  });

  const { render, setState, setSort } = createListPage<PreparedCall>({
    items: prepared,
    haystack: (p) => p.haystack,
    renderItem: itemHtml,
    groupOf: (p) => {
      const focuses = callFocuses();
      if (!focuses.length) return undefined;
      if (p.entry.targetGroup) return p.entry.targetGroup;
      return focusGroupName(p.entry, focuses);
    },
    groupHeading: (group) =>
      `<tr data-char-group="${esc(group)}"><td colspan="5" class="border-b-2 border-stone-300 bg-stone-100 px-1.5 py-1 text-xs font-bold text-stone-700">${esc(group)}</td></tr>`,
    searchEl: $<HTMLInputElement>('ct-search'),
    searchLabel: '呼称キーワード',
    sorts: [
      {
        value: 'caller',
        compare: comparePrepared,
      },
    ],
    customSort: {
      parse: (value) => {
        if (value === 'caller') {
          callSortRules = CALL_DEFAULT_SORT.map((rule) => ({ ...rule }));
          return comparePrepared;
        }
        const rules = parseSortToken(value, CALL_SORT_KEYS);
        if (!rules) return null;
        callSortRules = rules.map((rule) => ({ ...rule }));
        return comparePrepared;
      },
    },
    selects: [
      {
        param: 'char',
        el: charEl,
        options: charAll.map((n) => ({ value: n, label: n })),
        dynamic: {
          visible: charVisible,
          render: (vis) => optionHtml('', '指定しない') + charAll.filter((n) => !vis || vis.has(n)).map((n) => optionHtml(n, n)).join(''),
        },
        // クイックは呼ぶ側・呼ばれる側の両方を残す。ブランドとキャラの一致もここで見る
        test: (p) => {
          const name = charEl.value;
          return matchQuick(
            p,
            { char: name, role: 'all', brand: charBrandEl.value || ALL_BRANDS, units: [] },
            name ? charByName.get(name)?.id : undefined,
          );
        },
        summaryLabel: 'キャラクター',
      },
      {
        param: 'charBrand',
        el: charBrandEl,
        options: brandOptions,
        defaultValue: ALL_BRANDS,
        test: () => true,
        summaryLabel: 'ブランド',
      },
      {
        param: 'callerBrand',
        inactive: quickActive,
        el: callerBrandEl,
        options: brandOptions,
        defaultValue: defaultBrand || ALL_BRANDS,
        test: (p, v) => matchCallerFilter(p.callerBrandIds, p.targetBrandIds, v, targetSpecified()),
      },
      {
        param: 'targetBrand',
        inactive: quickActive,
        el: targetBrandEl,
        options: brandOptions,
        defaultValue: ALL_BRANDS,
        test: (p, v) => matchBrand(p.targetBrandIds, v),
      },
      {
        param: 'callPattern',
        el: callPatternEl,
        options: callPatterns.map((v) => ({ value: v, label: patternLabel(v) })),
        test: (p, v) => hasNameWithPatterns(patternNames(p), v, honorificEl.value),
      },
      {
        param: 'honorificPattern',
        el: honorificEl,
        options: honorificPatterns.map((v) => ({ value: v, label: patternLabel(v) })),
        test: (p, v) => hasNameWithPatterns(patternNames(p), callPatternEl.value, v),
      },
    ],
    facets: [
      {
        param: 'caller',
        el: $('ct-caller-icons'),
        values: callers,
        get: (p) => (targetSpecified() ? (p.entry.caller ? [p.entry.caller] : []) : targetNamesOf(p)),
        title: '呼ぶ側のキャラクター',
        inactive: quickActive,
        groups: () => {
          const vis = callerVisible();
          return [{ values: vis ? [...vis] : callers }];
        },
      },
      {
        param: 'target',
        el: $('ct-target-icons'),
        values: [...targetSelectChars, ...targetGroups.map((g) => `${GROUP_PREFIX}${g}`)],
        get: (p) => {
          const e = p.entry;
          const values = new Set<string>();
          if (e.target) values.add(e.target);
          if (e.targetGroup) {
            values.add(`${GROUP_PREFIX}${e.targetGroup}`);
            for (const n of e.targetMembers ?? []) values.add(n);
            for (const id of e.targetIds ?? []) {
              const name = charById.get(id)?.name;
              if (name) values.add(name);
            }
          }
          return [...values];
        },
        title: '呼ばれる側のキャラクター',
        summaryText: (v) => (v.startsWith(GROUP_PREFIX) ? v.slice(GROUP_PREFIX.length) : v),
        inactive: quickActive,
        groups: () => {
          const vis = targetVisible();
          const all = [...targetSelectChars, ...targetGroups.map((g) => `${GROUP_PREFIX}${g}`)];
          return [{ values: vis ? [...vis] : all }];
        },
      },
      {
        ...unitFacet,
        param: 'callerUnits',
        el: $('ct-caller-units'),
        get: (p) => (targetSpecified() ? p.callerUnitIds : [...new Set([...p.callerUnitIds, ...p.targetUnitIds])]),
        groups: () => unitChoices(callerBrandEl.value),
        title: '呼ぶ側のユニット',
        inactive: quickActive,
        linked: ['charUnits'],
      },
      {
        ...unitFacet,
        param: 'targetUnits',
        el: $('ct-target-units'),
        get: (p) => p.targetUnitIds,
        groups: () => unitChoices(targetBrandEl.value),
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
          const name = charEl.value;
          const allowed = name ? new Set(charByName.get(name)?.unitIds ?? []) : undefined;
          return unitChoices(charBrandEl.value || ALL_BRANDS, allowed);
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
    arrange: (items) => {
      const focuses = callFocuses();
      if (focuses.length) return orderByCallFocus(items, (p) => p.entry, focuses, comparePrepared);
      return currentRole() === 'all'
        ? orderAllMode(
            items,
            (p) => p.entry,
            charEl.value,
            charEl.value ? charByName.get(charEl.value)?.id : undefined,
            charAll,
            comparePrepared,
          )
        : items;
    },
    copyEl: $<HTMLButtonElement>('ct-copy-url'),
    resetEl: $('ct-reset'),
    sync: (changed, api) => {
      listApi = api;
      const q = quickOf(api);
      if (changed === null) {
        if (isQuickActive(q, defaultBrand || ALL_BRANDS)) api.set(quickToDetail(q));
      } else if ((QUICK_PARAMS as readonly string[]).includes(changed)) {
        if (isQuickActive(q, defaultBrand || ALL_BRANDS) || q.brand === ALL_BRANDS) api.set(quickToDetail(q));
        else if (prevQuickActive) api.set(detailBase);
      } else if (DETAIL_PARAMS.includes(changed) && isQuickActive(q, defaultBrand || ALL_BRANDS)) {
        // 詳細側を編集したら、クイックの指定は解除する (写しだった値は詳細の条件としてそのまま残る)
        api.set(clearedQuick());
      }
      prevQuickActive = quickActive(api);
    },
    afterRender: (api) => {
      listApi = api;
      renderDetailPicks();
      renderModeNotes(api);
      syncTableHead();
    },
  });

  const initialCallSortParam = encodeSortParam(initialCallSort, CALL_DEFAULT_SORT) || 'caller';
  const sortPopup = createNotionSortPopup({
    button: $<HTMLButtonElement>('ct-sort-btn'),
    anchor: $('ct-sort-wrap'),
    keys: CALL_SORT_KEYS,
    defaultRules: CALL_DEFAULT_SORT,
    initialRules: initialCallSort,
    allowAdd: false,
    onChange: (rules) => {
      callSortRules = rules.map((rule) => ({ ...rule }));
      setSort(encodeSortParam(rules, CALL_DEFAULT_SORT) || 'caller');
    },
  });
  if (initialCallSortParam !== 'caller') setSort(initialCallSortParam);
  $('ct-reset').addEventListener('click', () => sortPopup.setRules(CALL_DEFAULT_SORT.map((rule) => ({ ...rule }))));

  function faceChipHtml(n: string, selected: Set<string>, side: 'caller' | 'target'): string {
    return chip(
      `data-facet="${side}" data-value="${esc(n)}"`,
      characterSearchLabel(n, callThumbFallback(charByName.get(n)?.thumb)),
      selected.has(n),
      CHARACTER_CHIP_CLASS,
    );
  }

  function groupedCharHtml(names: string[], selected: Set<string>, side: 'caller' | 'target'): string {
    const faceChip = (n: string): string => faceChipHtml(n, selected, side);
    const producers = names.filter((n) => n === CALL_TABLE_PRODUCER_NAME);
    const rest = names.filter((n) => n !== CALL_TABLE_PRODUCER_NAME);
    const primary = rest.filter((n) => isCallTablePrimaryType(charByName.get(n)?.type));
    const secondary = rest.filter((n) => !isCallTablePrimaryType(charByName.get(n)?.type));
    const primaryHtml = [...producers, ...primary].map(faceChip).join('');
    const secondaryHtml =
      secondary.length > 0
        ? `<details class="w-full min-w-0 rounded-lg border border-stone-200 bg-stone-50/80 p-2 open:pb-2"><summary class="cursor-pointer select-none text-xs font-medium text-stone-600">その他のキャラクター（${secondary.length}）</summary><div class="mt-2 flex w-full flex-wrap gap-1.5" role="presentation">${secondary.map(faceChip).join('')}</div></details>`
        : '';
    return primaryHtml + secondaryHtml;
  }

  function selectedChipHtml(side: 'caller' | 'target', param: 'caller' | 'target' | 'callerUnits' | 'targetUnits', value: string, label: string): string {
    return `<button type="button" class="chip !py-0.5 text-xs" data-clear-pick="${side}" data-clear-param="${param}" data-clear-value="${esc(value)}" aria-label="${esc(label)}の指定を解除">${esc(label)}<span aria-hidden="true" class="ml-1 opacity-70">×</span></button>`;
  }

  function renderSelectedPicks(side: 'caller' | 'target'): void {
    const box = $(side === 'caller' ? 'ct-caller-selected' : 'ct-target-selected');
    const chars = picked(side);
    const unitParam = side === 'caller' ? 'callerUnits' : 'targetUnits';
    const unitsPicked = picked(unitParam);
    const html = [
      ...chars.map((v) => selectedChipHtml(side, side, v, v.startsWith(GROUP_PREFIX) ? v.slice(GROUP_PREFIX.length) : v)),
      ...unitsPicked.map((id) => selectedChipHtml(side, unitParam, id, unitById.get(id)?.name ?? id)),
    ].join('');
    box.innerHTML = html;
    box.classList.toggle('hidden', html === '');
  }

  function setPickVisible(side: 'caller' | 'target', on: boolean): void {
    const pick = document.querySelector<HTMLElement>(`[data-ct-${side}-pick]`);
    const unit = document.querySelector<HTMLElement>(`[data-ct-unit-field][data-ct-side="${side}"]`);
    const query = side === 'caller' ? callerIconQueryEl : targetIconQueryEl;
    const icons = $(side === 'caller' ? 'ct-caller-icons' : 'ct-target-icons');
    const note = $(side === 'caller' ? 'ct-caller-pick-note' : 'ct-target-pick-note');
    query.classList.toggle('hidden', !on);
    icons.classList.toggle('hidden', !on);
    note.classList.toggle('hidden', on);
    if (pick) pick.classList.toggle('hidden', false);
    if (unit && units.length > 0) unit.classList.toggle('hidden', !on);
  };

  function targetSelected(): boolean {
    return brandChosen(targetBrandEl.value) || picked('target').length > 0 || picked('targetUnits').length > 0;
  }

  function syncSideLayout(): void {
    const layout = $('ct-side-layout');
    const open = !$('ct-target-panel').hidden;
    layout.classList.toggle('sm:grid-cols-2', open);
  }

  /** 見出し帯の列幅と左端を、一覧の実寸に合わせる */
  function syncTableHead(): void {
    const head = document.getElementById('ct-table-head-bar');
    const wrap = document.getElementById('ct-table-wrap');
    const parent = head?.parentElement;
    if (!head || !wrap || !parent || getComputedStyle(head).display === 'none') return;
    const row = [...document.querySelectorAll<HTMLTableRowElement>('#ct-grid tr')].find((tr) => tr.cells.length === 5);
    if (!row) return;
    const wrapBox = wrap.getBoundingClientRect();
    const parentBox = parent.getBoundingClientRect();
    head.style.width = `${wrapBox.width}px`;
    head.style.marginLeft = `${wrapBox.left - parentBox.left}px`;
    head.style.marginRight = '0px';
    head.style.gridTemplateColumns = [...row.cells].map((cell) => `${cell.getBoundingClientRect().width}px`).join(' ');
  }

  function renderDetailPicks(): void {
    const callerOn = brandChosen(callerBrandEl.value) || picked('caller').length > 0 || picked('callerUnits').length > 0;
    const targetOn = targetSelected();
    setPickVisible('caller', callerOn);
    setPickVisible('target', targetOn);
    if (callerOn) renderSideIcons('caller');
    if (targetOn) renderSideIcons('target');
    renderSelectedPicks('caller');
    renderSelectedPicks('target');
    syncSideLayout();
  }

  function renderSideIcons(side: 'caller' | 'target'): void {
    const iconsEl = $(side === 'caller' ? 'ct-caller-icons' : 'ct-target-icons');
    const query = iconQuery(side === 'caller' ? callerIconQueryEl : targetIconQueryEl);
    const selected = new Set(picked(side));
    const visible = side === 'caller' ? callerVisible() : targetVisible();
    const none = chip(`data-clear-chars="${side}"`, '指定しない', selected.size === 0);
    if (side === 'caller') {
      const names = callers.filter((n) => (!visible || visible.has(n)) && (selected.has(n) || iconMatches(query, n, charByName.get(n)?.reading ?? '')));
      iconsEl.innerHTML = none + groupedCharHtml(names, selected, 'caller');
      return;
    }
    const names = targetSelectChars.filter(
      (n) => (!visible || visible.has(n)) && (selected.has(n) || iconMatches(query, n, charByName.get(n)?.reading ?? '')),
    );
    const groups = targetGroups.filter((g) => {
      const value = `${GROUP_PREFIX}${g}`;
      return (!visible || visible.has(value)) && (selected.has(value) || iconMatches(query, g));
    });
    const groupHtml = groups
      .map((g) => {
        const value = `${GROUP_PREFIX}${g}`;
        return chip(`data-facet="target" data-value="${esc(value)}"`, esc(g), selected.has(value));
      })
      .join('');
    iconsEl.innerHTML = none + groupedCharHtml(names, selected, 'target') + groupHtml;
  }
  const bindSideClears = (side: 'caller' | 'target'): void => {
    const icons = $(side === 'caller' ? 'ct-caller-icons' : 'ct-target-icons');
    icons.addEventListener('click', (ev) => {
      const btn = (ev.target as HTMLElement).closest<HTMLElement>('[data-clear-chars]');
      if (!btn || picked(side).length === 0) return;
      setState({ facets: { [side]: [] } });
    });
  };
  bindSideClears('caller');
  bindSideClears('target');
  const bindSelectedClears = (side: 'caller' | 'target'): void => {
    $(side === 'caller' ? 'ct-caller-selected' : 'ct-target-selected').addEventListener('click', (ev) => {
      const btn = (ev.target as HTMLElement).closest<HTMLElement>('[data-clear-param]');
      const param = btn?.dataset.clearParam;
      const value = btn?.dataset.clearValue;
      if (!param || value == null) return;
      setState({ facets: { [param]: picked(param as 'caller' | 'target' | 'callerUnits' | 'targetUnits').filter((v) => v !== value) } });
    });
  };
  bindSelectedClears('caller');
  bindSelectedClears('target');
  for (const input of [callerIconQueryEl, targetIconQueryEl]) {
    input.addEventListener('input', () => {
      renderDetailPicks();
    });
  }
  $('ct-reset').addEventListener('click', () => {
    callerIconQueryEl.value = '';
    targetIconQueryEl.value = '';
    renderDetailPicks();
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
    if (detailNote) {
      detailNote.textContent = 'キャラクター指定で、呼ぶ側と呼ばれる側の両方を表示しています。呼ぶ側か呼ばれる側を編集すると、この指定は解除されます。';
      detailNote.classList.toggle('hidden', !active);
    }
  }

  const targetPanel = $('ct-target-panel');
  const targetToggle = $<HTMLButtonElement>('ct-target-toggle');
  const setTargetOpen = (open: boolean): void => {
    targetPanel.hidden = !open;
    targetToggle.setAttribute('aria-expanded', String(open));
    targetToggle.classList.toggle('bg-accent-50', open);
    targetToggle.textContent = open ? '呼ばれる側の指定を解除' : '呼ばれる側を指定';
    syncSideLayout();
  };
  const clearTargetSpec = (): void => {
    targetIconQueryEl.value = '';
    setState({
      selects: { targetBrand: ALL_BRANDS },
      facets: { target: [], targetUnits: [] },
    });
  };
  targetToggle.addEventListener('click', () => {
    if (targetPanel.hidden) {
      setTargetOpen(true);
      return;
    }
    clearTargetSpec();
    setTargetOpen(false);
  });
  const targetParams = new URLSearchParams(location.search);
  const targetBrandParam = targetParams.get('targetBrand');
  if ((targetBrandParam && targetBrandParam !== ALL_BRANDS) || ['target', 'targetUnits'].some((key) => targetParams.has(key))) {
    setTargetOpen(true);
  }
  $('ct-reset').addEventListener('click', () => setTargetOpen(false));
  window.addEventListener('resize', syncTableHead);

  /** 指定キャラの呼称を探す。呼ぶ側の行と呼ばれる側の行をどちらも出す。ブランド・ユニットは外す */
  const searchCharAs = (name: string): void => {
    const q: QuickCondition = { char: name, role: 'all', brand: ALL_BRANDS, units: [] };
    const d = quickToDetail(q);
    setState({
      selects: { char: name, charBrand: ALL_BRANDS, ...d.selects },
      facets: { charUnits: [], ...d.facets },
    });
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
  let hoverLocked = false;
  let noteOpenTimer: number | null = null;
  let noteCloseTimer: number | null = null;

  const clearNoteOpenTimer = (): void => {
    if (noteOpenTimer !== null) window.clearTimeout(noteOpenTimer);
    noteOpenTimer = null;
  };
  const clearNoteCloseTimer = (): void => {
    if (noteCloseTimer !== null) window.clearTimeout(noteCloseTimer);
    noteCloseTimer = null;
  };
  const clearNoteTimer = (): void => {
    clearNoteOpenTimer();
    clearNoteCloseTimer();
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
    clearProfileCopyStatus();
    if (!notePopEl) return;
    const trigger = noteTrigger;
    notePopEl.classList.add('hidden');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    noteTrigger = null;
    notePinned = false;
    // 閉じた直後、下にあった名前へポインタが乗ってもホバーで開き直さない
    hoverLocked = true;
    if (returnFocus && trigger?.isConnected) {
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

  /** 暗い詳細カード上のパターンチップ。色味を抑えた無彩色 */
  const DARK_CHIP_CLASS = 'border-stone-500 bg-stone-800 text-stone-200';

  const PROFILE_COPY_LABEL = 'コピーしました';
  let profileCopyTimer: number | null = null;

  const markProfileCopy = (el: HTMLElement, text: string, label: string): void => {
    const value = text.trim();
    if (!value) return;
    el.dataset.copyProfile = '1';
    el.dataset.copyText = value;
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', `${label}をコピー`);
    el.classList.add('cursor-pointer', 'rounded-sm', 'hover:bg-stone-800');
  };

  const clearProfileCopyStatus = (): void => {
    if (profileCopyTimer !== null) window.clearTimeout(profileCopyTimer);
    profileCopyTimer = null;
    notePopEl?.querySelectorAll('[data-copy-status]').forEach((node) => node.remove());
  };

  const showProfileCopied = (host: HTMLElement): void => {
    clearProfileCopyStatus();
    const status = document.createElement('span');
    status.dataset.copyStatus = '1';
    status.className = 'ml-1 text-[11px] font-medium leading-none text-accent-300';
    status.textContent = PROFILE_COPY_LABEL;
    if (host.classList.contains('grid')) host.lastElementChild?.append(status);
    else if (host.closest('[role="list"]')) host.after(status);
    else host.append(status);
    profileCopyTimer = window.setTimeout(() => {
      status.remove();
      profileCopyTimer = null;
    }, 1600);
    placeNotePop();
  };

  const copyProfileValue = (host: HTMLElement): void => {
    const text = host.dataset.copyText ?? '';
    if (!text) return;
    const done = (): void => showProfileCopied(host);
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(done, () => {
        fallbackCopy(text);
        done();
      });
    } else {
      fallbackCopy(text);
      done();
    }
  };

  const fillDetailValue = (dd: HTMLElement, r: DetailRow): void => {
    dd.className = 'whitespace-pre-wrap break-words leading-relaxed text-stone-100';
    if (r.chips) {
      dd.className = 'flex flex-wrap gap-1';
      dd.setAttribute('role', 'list');
      dd.setAttribute('aria-label', r.label);
      for (const chip of r.chips) {
        const span = document.createElement('span');
        span.setAttribute('role', 'listitem');
        span.className = `inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] leading-none ${DARK_CHIP_CLASS}`;
        span.textContent = chip.text;
        if (r.plain) markProfileCopy(span, chip.text, r.label);
        dd.append(span);
      }
      return;
    }
    if (r.href) {
      const a = document.createElement('a');
      a.href = r.href;
      a.textContent = r.value;
      a.title = r.title || r.href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'text-accent-300 underline underline-offset-2 hover:text-white';
      dd.append(a);
      return;
    }
    if (r.linked) appendLinkedText(dd, r.value);
    else dd.textContent = r.value;
  };

  const detailRowEl = (r: DetailRow, className: string): HTMLElement => {
    const row = document.createElement('div');
    row.className = className;
    const dt = document.createElement('div');
    dt.className = 'pt-0.5 text-[11px] text-stone-400';
    dt.textContent = r.label;
    const dd = document.createElement('div');
    fillDetailValue(dd, r);
    row.append(dt, dd);
    return row;
  };

  const appendEmpty = (emptyText: string): void => {
    if (!notePopBodyEl) return;
    const p = document.createElement('p');
    p.className = 'text-stone-400';
    p.textContent = emptyText;
    notePopBodyEl.append(p);
  };

  const appendRows = (rows: DetailRow[], emptyText: string): void => {
    if (!notePopBodyEl) return;
    if (rows.length === 0) {
      appendEmpty(emptyText);
      return;
    }
    for (const r of rows) {
      notePopBodyEl.append(detailRowEl(r, 'mt-2 grid grid-cols-[5.25rem_minmax(0,1fr)] items-start gap-x-2 first:mt-0'));
    }
  };

  /** キャラ情報は幅があるとき2列。趣味など長い項目は横いっぱい。ブランドとタイプは罫線なしの1行 */
  const appendProfileRows = (rows: DetailRow[], emptyText: string): void => {
    if (!notePopBodyEl) return;
    if (rows.length === 0) {
      appendEmpty(emptyText);
      return;
    }
    const header = rows.filter((r) => r.plain);
    const rest = rows.filter((r) => !r.plain);
    if (header.length > 0) {
      const line = document.createElement('div');
      line.className = rest.length > 0 ? 'pt-1 mb-1.5 flex flex-wrap items-center gap-1' : 'pt-1 flex flex-wrap items-center gap-1';
      for (const r of header) {
        const group = document.createElement('div');
        fillDetailValue(group, r);
        line.append(group);
      }
      notePopBodyEl.append(line);
    }
    if (rest.length === 0) return;
    const grid = document.createElement('div');
    grid.className = 'grid grid-cols-1 border-t border-stone-600 sm:grid-cols-2';
    const wideLabels = new Set(['関連キャラクター', '趣味', '好きなもの', '苦手なもの', '備考', '公式紹介ページ']);
    let column = 0;
    for (let i = 0; i < rest.length; i++) {
      const r = rest[i];
      const wide = wideLabels.has(r.label) || r.value.length > 16;
      const next = rest[i + 1];
      const nextWide = Boolean(next && (wideLabels.has(next.label) || next.value.length > 16));
      const span = wide || (!wide && column === 0 && (!next || nextWide));
      const side = span ? ' sm:col-span-2' : column === 0 ? ' sm:border-r sm:border-stone-600 sm:pr-3' : ' sm:pl-3';
      const nowrap = r.label === '公式紹介ページ' ? ' whitespace-nowrap' : '';
      const row = detailRowEl(
        r,
        `grid grid-cols-[5.25rem_minmax(0,1fr)] items-start gap-x-2 border-b border-stone-600 py-1.5${side}${nowrap}`,
      );
      markProfileCopy(row, r.href || r.value, r.label);
      grid.append(row);
      column = span ? 0 : column === 0 ? 1 : 0;
    }
    notePopBodyEl.append(grid);
  };

  // キャラクターDB は詳細ページへのリンク判定だけに使う。プロフィールの値は呼称表マスタから出す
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
    appendProfileRows(
      characterProfileRows({
        meta,
        brandNames: namesOf(meta?.brandIds ?? [], brandById),
        unitNames: namesOf(meta?.unitIds ?? [], unitById),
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
      a.className = 'mt-6 inline-block text-accent-300 underline underline-offset-2 hover:text-white';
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
    } else {
      const name = t.dataset.popKind === 'char' ? (t.dataset.charName ?? '') : '';
      const canSearch = Boolean(name) && (callerNameSet.has(name) || targetNameSet.has(name));
      if (canSearch) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.searchChar = name;
        btn.className =
          'rounded-full border border-stone-500 px-2.5 py-1 text-[11px] font-medium text-stone-100 hover:border-accent-300 hover:text-accent-300 focus-visible:outline-2 focus-visible:outline-accent-300';
        btn.textContent = 'このキャラの呼称を探す';
        notePopActionsEl.append(btn);
      }
      notePopActionsEl.classList.toggle('hidden', !canSearch);
      notePopActionsEl.classList.toggle('flex', canSearch);
    }
    // キャラ情報の最終行が下線を持つので、操作欄の上線は重ねない
    const ruled = t.dataset.popKind === 'char' && Boolean(notePopBodyEl?.querySelector(':scope > .border-t'));
    notePopActionsEl.classList.toggle('border-t', !ruled);
    notePopActionsEl.classList.toggle('border-stone-700', !ruled);
    notePopActionsEl.classList.toggle('pt-2', !ruled);
  };

  function renderNoteBody(t: HTMLElement): void {
    if (!notePopBodyEl || !notePopTitleEl) return;
    notePopBodyEl.textContent = '';
    if (notePopEl) notePopEl.dataset.wide = t.dataset.popKind === 'char' ? '1' : '';
    if (t.dataset.popKind === 'char') {
      const name = t.dataset.charName ?? '';
      notePopTitleEl.textContent = name;
      markProfileCopy(notePopTitleEl, name, '名前');
      renderCharBody(t);
    } else {
      notePopTitleEl.textContent = t.dataset.noteTitle ?? '';
      delete notePopTitleEl.dataset.copyProfile;
      delete notePopTitleEl.dataset.copyText;
      notePopTitleEl.removeAttribute('role');
      notePopTitleEl.removeAttribute('aria-label');
      notePopTitleEl.removeAttribute('tabindex');
      notePopTitleEl.classList.remove('cursor-pointer', 'rounded-sm', 'hover:bg-stone-800');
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
    clearNoteOpenTimer();
    clearNoteCloseTimer();
    noteCloseTimer = window.setTimeout(() => closeNotePop(), HOVER_CLOSE_MS);
  };

  const noteTriggerOf = (ev: Event): HTMLElement | null =>
    (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-note-trigger]') ?? null;

  const gridEl = $('ct-grid');
  gridEl.addEventListener('pointerover', (ev) => {
    if ((ev as PointerEvent).pointerType !== 'mouse' || hoverLocked) return;
    const t = noteTriggerOf(ev);
    if (!t || t === noteTrigger) {
      if (t) clearNoteCloseTimer();
      return;
    }
    // 別の名前へ移っても、閉じる予約は残す。通り過ぎただけなら元の表示を閉じる
    clearNoteOpenTimer();
    noteOpenTimer = window.setTimeout(() => openNotePop(t, false), HOVER_OPEN_MS);
  });
  gridEl.addEventListener('pointerout', (ev) => {
    if ((ev as PointerEvent).pointerType !== 'mouse') return;
    const t = noteTriggerOf(ev);
    if (!t) return;
    const to = (ev as PointerEvent).relatedTarget as Node | null;
    if (to && (t.contains(to) || notePopEl?.contains(to))) return;
    clearNoteOpenTimer();
    if (noteTrigger) scheduleNoteClose();
  });
  window.addEventListener('pointermove', () => {
    hoverLocked = false;
  }, { passive: true });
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
  notePopEl?.addEventListener('pointerenter', clearNoteCloseTimer);
  notePopEl?.addEventListener('pointerleave', (ev) => {
    if (ev.pointerType === 'mouse') scheduleNoteClose();
  });
  notePopEl?.addEventListener('focusout', (ev) => {
    const to = ev.relatedTarget as Node | null;
    if (notePinned || (to && (notePopEl.contains(to) || noteTrigger?.contains(to)))) return;
    scheduleNoteClose();
  });
  notePopCloseEl?.addEventListener('click', () => closeNotePop(true));
  notePopEl?.addEventListener('click', (ev) => {
    const target = ev.target as HTMLElement | null;
    const host = target?.closest<HTMLElement>('[data-copy-profile]');
    if (!host || !notePopEl.contains(host)) return;
    const anchor = target?.closest('a');
    if (anchor && notePopEl.contains(anchor)) {
      const href = anchor.getAttribute('href') ?? '';
      if (href !== host.dataset.copyText) return;
    }
    notePinned = true;
    copyProfileValue(host);
  });
  notePopEl?.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const host = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-copy-profile]');
    if (!host || !notePopEl.contains(host) || ev.target !== host) return;
    ev.preventDefault();
    notePinned = true;
    copyProfileValue(host);
  });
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
    const btn = (ev.target as HTMLElement).closest<HTMLElement>('[data-search-char]');
    const name = btn?.dataset.searchChar ?? '';
    if (!btn || !name) return;
    closeNotePop();
    searchCharAs(name);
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

}
