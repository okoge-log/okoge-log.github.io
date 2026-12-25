import type {
  CallEntry,
  CallTableBrand,
  CallTableBundle,
  CallTableCharacter,
  CallTableDataset,
  CallTableUnit,
  DatabaseItem,
} from './types';

export const str = (v: unknown): string => (v === undefined || v === null ? '' : String(v).trim());

export function toTags(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(str).filter(Boolean);
  // スプレッドシート由来の "a, b、c" 形式にも対応
  return str(v)
    .split(/[,、，\n]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/** GAS が配列・{items:[]}・{data:[]} のいずれで返しても配列として取り出す */
export function toArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    for (const key of ['items', 'data', 'rows', 'records']) {
      if (Array.isArray(obj[key])) return obj[key] as unknown[];
    }
  }
  throw new Error('APIレスポンスの形式が不正です (配列が見つかりません)');
}

export function normalizeDatabase(raw: unknown): DatabaseItem[] {
  return toArray(raw)
    .map((r) => r as Record<string, unknown>)
    .filter((r) => r && str(r.id) && str(r.title))
    .map((r) => {
      const related = str(r.relatedBlogSlug);
      return {
        id: str(r.id),
        title: str(r.title),
        category: str(r.category) || '未分類',
        tags: toTags(r.tags),
        publicImageUrl: str(r.publicImageUrl),
        summary: str(r.summary),
        updatedAt: str(r.updatedAt),
        ...(related ? { relatedBlogSlug: related } : {}),
      };
    });
}

const pickField = (r: Record<string, unknown>, keys: string[]): unknown => {
  for (const k of keys) {
    if (r[k] !== undefined && r[k] !== null && String(r[k]).trim() !== '') return r[k];
  }
  return undefined;
};

const isExplicitlyHidden = (v: unknown): boolean => {
  if (v === false) return true;
  const s = str(v).toLowerCase();
  return s === 'false' || s === '0' || s === 'no' || s === '非公開' || s === '×';
};

/** 未指定は公開。published: false、または公開列が非公開の行は一覧・詳細に出さない */
export function isPublished(row: unknown): boolean {
  if (!row || typeof row !== 'object') return false;
  const r = row as Record<string, unknown>;
  if (r.published === false) return false;
  return !isExplicitlyHidden(pickField(r, ['public', '公開', '公開可否']));
}

const toFiniteNum = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const s = str(v);
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

const positiveNum_ = (v: unknown): number | null => {
  const n = toFiniteNum(v);
  return n !== null && n > 0 ? n : null;
};

const toPriority = (v: unknown): number | undefined => {
  const n = toFiniteNum(v);
  return n === null ? undefined : n;
};

const isTruthyFlag = (v: unknown): boolean => {
  if (v === true) return true;
  const s = str(v).toLowerCase();
  return s === 'true' || s === '1' || s === 'yes' || s === '○' || s === '✓' || s === 'はい';
};

/** 数値のリスト。配列・数値・"0,6,14" 形式のどれでも受け付け、数値でない要素は捨てる */
const toNumList = (v: unknown): number[] => {
  const parts = Array.isArray(v) ? v : typeof v === 'number' ? [v] : str(v).split(/[,、，\s]+/);
  return parts.map(toFiniteNum).filter((n): n is number => n !== null);
};

const toStringArray = (v: unknown): string[] => {
  if (Array.isArray(v)) return [...new Set(v.map(str).filter(Boolean))];
  return [...new Set(str(v).split(/[,、，\n]/).map((s) => s.trim()).filter(Boolean))];
};

/** 公開 API に含まれても安全なサムネイル URL のみ許可 (private/ や一時署名付きホストは破棄) */
const sanitizePublicThumbUrl = (v: unknown): string => {
  const s = str(v);
  if (!s) return '';
  if (s.startsWith('private/') || s.includes('/private/')) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    const parts = s.replace(/^\/+/, '').split('/');
    if (s.startsWith('/') || parts.length < 2 || parts.some((part) => !part || part === '.' || part === '..') || /[\\?#]/.test(s)) return '';
    return parts.join('/');
  }
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    const host = u.hostname.toLowerCase();
    if (
      host === 'notion.so' ||
      host.endsWith('.notion.so') ||
      host.endsWith('.notion-static.com') ||
      host.endsWith('.amazonaws.com')
    ) {
      return '';
    }
    return u.toString();
  } catch {
    return '';
  }
};

function normalizeBrands(raw: unknown): CallTableBrand[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((r) => r as Record<string, unknown>)
    .filter((r) => r && typeof r === 'object' && str(r.id) && str(r.name))
    .map((r) => ({
      id: str(r.id),
      name: str(r.name),
      ...(str(r.shortName) ? { shortName: str(r.shortName) } : {}),
      color: str(r.color),
      no: toFiniteNum(r.no),
    }))
    .sort((a, b) => (a.no ?? Number.POSITIVE_INFINITY) - (b.no ?? Number.POSITIVE_INFINITY) || a.name.localeCompare(b.name, 'ja'));
}

function normalizeUnits(raw: unknown, brands: CallTableBrand[]): CallTableUnit[] {
  if (!Array.isArray(raw)) return [];
  const brandOrder = new Map(brands.map((b, i) => [b.id, b.no ?? 1000 + i]));
  return raw
    .map((r) => r as Record<string, unknown>)
    .filter((r) => r && typeof r === 'object' && str(r.id) && str(r.name))
    .map((r) => ({
      id: str(r.id),
      name: str(r.name),
      color: str(r.color),
      no: toFiniteNum(r.no),
      brandIds: toStringArray(r.brandIds ?? r.brandId),
    }))
    .sort((a, b) => {
      const ba = a.brandIds.length ? (brandOrder.get(a.brandIds[0]) ?? Number.POSITIVE_INFINITY) : Number.POSITIVE_INFINITY;
      const bb = b.brandIds.length ? (brandOrder.get(b.brandIds[0]) ?? Number.POSITIVE_INFINITY) : Number.POSITIVE_INFINITY;
      if (ba !== bb) return ba - bb;
      const na = a.no ?? Number.POSITIVE_INFINITY;
      const nb = b.no ?? Number.POSITIVE_INFINITY;
      if (na !== nb) return na - nb;
      return a.name.localeCompare(b.name, 'ja');
    });
}

function normalizeCharacters(raw: unknown): CallTableCharacter[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((r) => r as Record<string, unknown>)
    .filter((r) => r && typeof r === 'object' && str(r.id) && str(r.name))
    .map((r) => {
      const thumb = sanitizePublicThumbUrl(r.thumb);
      const ageLabel = str(r.ageLabel);
      const type = str(r.type);
      const callPattern = str(pickField(r, ['callPattern', '呼称パターン']));
      const honorificPattern = str(pickField(r, ['honorificPattern', '敬称パターン']));
      const reading = str(pickField(r, ['reading', '読み', 'kana', 'yomi']));
      const note = str(pickField(r, ['note', '備考']));
      const romaji = str(pickField(r, ['romaji', 'ローマ字表記']));
      const cv = str(pickField(r, ['cv', 'CV']));
      const relatedIds = toStringArray(r.relatedIds);
      const attribute = str(pickField(r, ['attribute', '属性']));
      const bloodType = str(pickField(r, ['bloodType', '血液型']));
      const handedness = str(pickField(r, ['handedness', '利き手']));
      const birthplace = str(pickField(r, ['birthplace', '出身地']));
      const hobby = str(pickField(r, ['hobby', '趣味']));
      const skill = str(pickField(r, ['skill', '特技']));
      const likes = str(pickField(r, ['likes', '好きなもの']));
      const affiliation = str(pickField(r, ['affiliation', '所属']));
      const otherAffiliation = str(pickField(r, ['otherAffiliation', '所属（その他）']));
      const color = str(pickField(r, ['color', '個人カラーコード']));
      const officialUrl = str(pickField(r, ['officialUrl', '公式紹介ページ']));
      const weightLabel = str(pickField(r, ['weightLabel', '体重（特殊表記）', '体重(特殊表記）']));
      const bustLabel = str(pickField(r, ['bustLabel', 'スリーサイズ(B)(特殊表記）']));
      const waistLabel = str(pickField(r, ['waistLabel', 'スリーサイズ(W)(特殊表記）']));
      const hipLabel = str(pickField(r, ['hipLabel', 'スリーサイズ(H)(特殊表記）']));
      const zodiacLabel = str(pickField(r, ['zodiacLabel', '星座(特殊表記）']));
      const birthMonth = positiveNum_(pickField(r, ['birthMonth', '誕生日（月）']));
      const birthDay = positiveNum_(pickField(r, ['birthDay', '誕生日（日）']));
      const height = positiveNum_(pickField(r, ['height', '身長']));
      const weight = positiveNum_(pickField(r, ['weight', '体重']));
      const bust = positiveNum_(pickField(r, ['bust', 'スリーサイズ(B)']));
      const hip = positiveNum_(pickField(r, ['hip', 'スリーサイズ(H)']));
      const waist = positiveNum_(pickField(r, ['waist', 'スリーサイズ(W)']));
      const grade = positiveNum_(pickField(r, ['grade', '学年']));
      const rawAge = toFiniteNum(r.age);
      return {
        id: str(r.id),
        name: str(r.name),
        no: toFiniteNum(r.no),
        age: rawAge !== null && rawAge > 0 ? rawAge : null,
        ...(ageLabel ? { ageLabel } : {}),
        ...(type ? { type } : {}),
        ...(reading ? { reading } : {}),
        ...(note ? { note } : {}),
        ...(romaji ? { romaji } : {}),
        ...(cv ? { cv } : {}),
        ...(relatedIds.length ? { relatedIds } : {}),
        ...(attribute ? { attribute } : {}),
        ...(bloodType ? { bloodType } : {}),
        ...(handedness ? { handedness } : {}),
        ...(birthplace ? { birthplace } : {}),
        ...(hobby ? { hobby } : {}),
        ...(skill ? { skill } : {}),
        ...(likes ? { likes } : {}),
        ...(affiliation ? { affiliation } : {}),
        ...(otherAffiliation ? { otherAffiliation } : {}),
        ...(color ? { color } : {}),
        ...(officialUrl ? { officialUrl } : {}),
        ...(weightLabel ? { weightLabel } : {}),
        ...(bustLabel ? { bustLabel } : {}),
        ...(waistLabel ? { waistLabel } : {}),
        ...(hipLabel ? { hipLabel } : {}),
        ...(zodiacLabel ? { zodiacLabel } : {}),
        ...(birthMonth !== null ? { birthMonth } : {}),
        ...(birthDay !== null ? { birthDay } : {}),
        ...(height !== null ? { height } : {}),
        ...(weight !== null ? { weight } : {}),
        ...(bust !== null ? { bust } : {}),
        ...(hip !== null ? { hip } : {}),
        ...(waist !== null ? { waist } : {}),
        ...(grade !== null ? { grade } : {}),
        ...(thumb ? { thumb } : {}),
        ...(callPattern ? { callPattern } : {}),
        ...(honorificPattern ? { honorificPattern } : {}),
        brandIds: toStringArray(r.brandIds ?? r.brandId),
        unitIds: toStringArray(r.unitIds ?? r.unitId),
      };
    })
    .sort((a, b) => (a.no ?? Number.POSITIVE_INFINITY) - (b.no ?? Number.POSITIVE_INFINITY) || a.name.localeCompare(b.name, 'ja'));
}

/**
 * 呼称表の年齢差表記を生成する (HANDOFF.md 4.3 準拠)
 * かっこ内は呼ばれる側から見た関係。グループ行・一人称行・年齢未設定は '—'。
 */
export function formatCallAgeDiff(
  callerAge: number | null | undefined,
  targetAge: number | null | undefined,
  opts?: { isGroup?: boolean; isSelf?: boolean },
): string {
  if (opts?.isGroup || opts?.isSelf) return '—';
  if (callerAge === null || callerAge === undefined || targetAge === null || targetAge === undefined) return '—';
  if (!Number.isFinite(callerAge) || !Number.isFinite(targetAge) || callerAge <= 0 || targetAge <= 0) return '—';
  if (callerAge > targetAge) return `${callerAge}歳 > ${targetAge}歳（年下）`;
  if (callerAge < targetAge) return `${callerAge}歳 < ${targetAge}歳（年上）`;
  return `${callerAge}歳 = ${targetAge}歳（同年齢）`;
}

export function normalizeCallTable(raw: unknown, charById?: Map<string, CallTableCharacter>): CallEntry[] {
  const mapped = toArray(raw)
    .map((r, index) => ({ r: r as Record<string, unknown>, index }))
    .filter(({ r }) => r && typeof r === 'object' && !isExplicitlyHidden(pickField(r, ['public', '公開', '公開可否'])))
    .map(({ r, index }) => {
      const id = str(pickField(r, ['id', 'ID']));
      const callerId = str(pickField(r, ['callerId', 'メインキャラID']));
      const rawCaller = str(pickField(r, ['caller', '呼ぶキャラ', '呼ぶ側']));
      const caller = rawCaller || (callerId && charById?.get(callerId)?.name) || callerId;

      const targetGroup = str(pickField(r, ['targetGroup', '対象グループ名', '対象グループ', 'グループ名']));
      const rawTargetIds = toStringArray(pickField(r, ['targetIds', '対象キャラID']));
      const targetId = targetGroup ? '' : str(pickField(r, ['targetId'])) || rawTargetIds[0] || '';
      const rawTarget = str(pickField(r, ['target', '呼ばれるキャラ', '呼ばれる側', '対象キャラ']));
      const target = targetGroup ? '' : rawTarget || (targetId && charById?.get(targetId)?.name) || targetId;

      const rawTargetMembers = toStringArray(pickField(r, ['targetMembers']));
      const targetIds = targetGroup ? rawTargetIds : [];
      const targetMembers = targetGroup
        ? rawTargetMembers.length > 0
          ? rawTargetMembers
          : targetIds.map((cid) => charById?.get(cid)?.name || cid).filter(Boolean)
        : [];

      const callName = str(pickField(r, ['callName', '呼び方', '呼称']));
      const firstPerson = str(pickField(r, ['firstPerson', '一人称']));
      const callPattern = str(pickField(r, ['callPattern', '呼称パターン']));
      const honorificPattern = str(pickField(r, ['honorificPattern', '敬称パターン']));
      const firstPersonPattern = str(pickField(r, ['firstPersonPattern', '一人称パターン']));
      const priority = toPriority(pickField(r, ['priority', '優先度']));
      const callerIsGroup = isTruthyFlag(pickField(r, ['callerIsGroup', 'メイン：グループ単位']));
      const relatedNos = toNumList(pickField(r, ['relatedNos', 'relatedNo', '関連キャラクターNo']));
      const subNos = toNumList(pickField(r, ['subNos', 'subNo', 'サブキャラクターNo']));
      const note = str(pickField(r, ['note', '備考・ソース', '備考']));
      const isSelf =
        Boolean(r.isSelf) ||
        (!targetGroup && ((Boolean(callerId && targetId) && callerId === targetId) || (Boolean(caller && target) && caller === target)));

      const entry: CallEntry = {
        ...(id ? { id } : {}),
        ...(callerId ? { callerId } : {}),
        caller,
        ...(targetId ? { targetId } : {}),
        target,
        ...(targetGroup ? { targetGroup } : {}),
        ...(targetIds.length > 0 ? { targetIds } : {}),
        ...(targetMembers.length > 0 ? { targetMembers } : {}),
        callName,
        ...(firstPerson ? { firstPerson } : {}),
        ...(priority !== undefined ? { priority } : {}),
        ...(note ? { note } : {}),
        ...(callPattern ? { callPattern } : {}),
        ...(honorificPattern ? { honorificPattern } : {}),
        ...(firstPersonPattern ? { firstPersonPattern } : {}),
        ...(isSelf ? { isSelf: true } : {}),
        ...(callerIsGroup ? { callerIsGroup: true } : {}),
        ...(relatedNos.length > 0 ? { relatedNos } : {}),
        ...(subNos.length > 0 ? { subNos } : {}),
      };
      return { entry, index };
    })
    .filter(({ entry }) => entry.caller && entry.callName && (entry.target || entry.targetGroup))
    .sort((a, b) => {
      const pa = a.entry.priority ?? Number.POSITIVE_INFINITY;
      const pb = b.entry.priority ?? Number.POSITIVE_INFINITY;
      if (pa !== pb) return pa - pb;
      return a.index - b.index;
    });

  // 同一 (caller, target/targetGroup, callName) の重複レコードは1つにまとめ備考を統合する (HANDOFF.md 4.3準拠)
  const deduped: CallEntry[] = [];
  const seen = new Map<string, CallEntry>();
  for (const { entry } of mapped) {
    const callerKey = entry.callerId || entry.caller;
    const targetKey = entry.targetGroup ? `group:${entry.targetGroup}` : entry.targetId || entry.target;
    const key = `${callerKey}|${targetKey}|${entry.callName}`;
    const existing = seen.get(key);
    if (existing) {
      if (entry.note && (!existing.note || !existing.note.includes(entry.note))) {
        existing.note = existing.note ? `${existing.note} / ${entry.note}` : entry.note;
      }
      if (entry.targetMembers?.length) {
        const merged = [...new Set([...(existing.targetMembers || []), ...entry.targetMembers])];
        existing.targetMembers = merged;
      }
      if (entry.targetIds?.length) {
        const merged = [...new Set([...(existing.targetIds || []), ...entry.targetIds])];
        existing.targetIds = merged;
      }
      continue;
    }
    seen.set(key, entry);
    deduped.push(entry);
  }
  return deduped;
}

/** 配列のみ(旧API/サンプル) と マスタ同梱オブジェクト({brands, units, characters, items}) の両方を正規化する */
export function normalizeCallTableDataset(raw: unknown): CallTableDataset {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    // gas/ (旧 4 シート版 GAS) の ?type=bundle は masters.{brands,units} にマスタを入れる
    const masters = obj.masters && typeof obj.masters === 'object' ? (obj.masters as Record<string, unknown>) : {};
    const brands = normalizeBrands(obj.brands ?? masters.brands);
    const units = normalizeUnits(obj.units ?? masters.units, brands);
    const characters = normalizeCharacters(obj.characters);
    const charById = new Map(characters.map((c) => [c.id, c]));
    const entries = normalizeCallTable(obj, charById);
    const updatedAt = str(obj.updatedAt);
    return { entries, brands, units, characters, ...(updatedAt ? { updatedAt } : {}) };
  }
  return { entries: normalizeCallTable(raw), brands: [], units: [], characters: [] };
}

/** gas/ (旧 4 シート版 GAS) の ?type=bundle 形式を CallTableBundle として正規化する */
export function normalizeCallTableBundle(raw: unknown): CallTableBundle {
  const dataset = normalizeCallTableDataset(raw);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { items: dataset.entries };
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.characters)) return { items: dataset.entries };
  return {
    items: dataset.entries,
    characters: dataset.characters,
    masters: { brands: dataset.brands, units: dataset.units },
  };
}
