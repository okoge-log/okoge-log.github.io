export type UpdateKind = 'quote' | 'blog' | 'database' | 'manual';
export type UpdateScope = 'auto' | 'both' | 'top' | 'archive';
export type ResolvedUpdateScope = 'both' | 'top' | 'archive';
export type UpdatePage = 'top' | 'archive';

export interface RawManualUpdateItem {
  showInNews?: unknown;
  newsAt?: unknown;
  date?: unknown;
  kind?: unknown;
  title?: unknown;
  newsText?: unknown;
  href?: unknown;
  scope?: unknown;
}

export interface OptInContentEntry {
  id: string;
  kind: 'blog' | 'quote';
  href: string;
  title: string;
  pubDate?: Date | string;
  showInNews?: boolean;
  newsAt?: Date | string;
  newsText?: string;
}

export interface UpdateItem {
  date: string;
  kind: UpdateKind;
  title: string;
  href?: string;
  scope: ResolvedUpdateScope;
}

const VALID_KINDS = new Set<UpdateKind>(['quote', 'blog', 'database', 'manual']);
const VALID_SCOPES = new Set<UpdateScope>(['auto', 'both', 'top', 'archive']);

export function toDateOnlyString(value: unknown): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    return value.toISOString().slice(0, 10);
  }
  const s = String(value ?? '').trim();
  const match = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
}

export function resolveUpdateScope(kind: UpdateKind, rawScope?: UpdateScope): ResolvedUpdateScope {
  if (rawScope === 'both' || rawScope === 'top' || rawScope === 'archive') return rawScope;
  if (kind === 'quote' || kind === 'blog') return 'top';
  return 'both';
}

export function extractOptInContentUpdates(entries: readonly OptInContentEntry[]): UpdateItem[] {
  const results: UpdateItem[] = [];
  for (const entry of entries) {
    if (entry.showInNews !== true) continue;
    const date = toDateOnlyString(entry.newsAt) || toDateOnlyString(entry.pubDate);
    const title = String(entry.newsText ?? '').trim() || String(entry.title ?? '').trim();
    if (!date || !title) continue;
    results.push({
      date,
      kind: entry.kind,
      title,
      href: entry.href,
      scope: resolveUpdateScope(entry.kind, 'auto'),
    });
  }
  return results;
}

export function normalizeManualUpdates(rawItems: readonly RawManualUpdateItem[]): UpdateItem[] {
  const results: UpdateItem[] = [];
  for (const raw of rawItems) {
    // 既定は false でなく明示 true のみ掲載 (未定義の旧データがあれば false 側にして誤掲載を防ぐ)
    if (raw?.showInNews !== true) continue;
    const date = toDateOnlyString(raw?.newsAt ?? raw?.date);
    const title = String(raw?.newsText ?? '').trim() || String(raw?.title ?? '').trim();
    if (!date || !title) continue;
    const rawKind = String(raw?.kind ?? '').trim() as UpdateKind;
    const kind: UpdateKind = VALID_KINDS.has(rawKind) ? rawKind : 'manual';
    const rawScope = String(raw?.scope ?? 'auto').trim() as UpdateScope;
    const scope = resolveUpdateScope(kind, VALID_SCOPES.has(rawScope) ? rawScope : 'auto');
    const href = String(raw?.href ?? '').trim() || undefined;
    results.push({ date, kind, title, href, scope });
  }
  return results;
}

export function collectUpdates(options: {
  manualItems: readonly RawManualUpdateItem[];
  contentEntries?: readonly OptInContentEntry[];
  page: UpdatePage;
  limit?: number;
}): UpdateItem[] {
  const { manualItems, contentEntries = [], page, limit = 6 } = options;
  const combined = [
    ...normalizeManualUpdates(manualItems),
    ...extractOptInContentUpdates(contentEntries),
  ];

  const indexed = combined
    .filter((item) => (page === 'top' ? item.scope !== 'archive' : item.scope !== 'top'))
    .map((item, index) => ({ item, index }));

  // newsAt の新しい順。同日は元の並び順を維持して安定ソートにする。
  indexed.sort((a, b) => b.item.date.localeCompare(a.item.date) || a.index - b.index);
  const sorted = indexed.map((x) => x.item);
  return limit > 0 ? sorted.slice(0, limit) : sorted;
}
