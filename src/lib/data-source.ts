
/** 外部 API (GAS) から取得し、失敗・空のときは同梱 JSON に戻す共通ローダー */
export async function loadFromApi<T>(
  url: string,
  normalize: (raw: unknown) => T[],
  fallback: T[],
  label: string,
): Promise<T[]> {
  if (!url) return fallback;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = normalize(await res.json());
    if (list.length > 0) return list;
  } catch (error) {
    console.warn(`[okoge-log] ${label}APIの取得に失敗したため同梱データを使用します: ${error}`);
  }
  return fallback;
}

export async function loadClient<T>(
  url: string,
  normalize: (raw: unknown) => T[],
  fallback: T[],
): Promise<{ items: T[]; error?: string }> {
  if (!url) return { items: fallback };
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { items: normalize(await res.json()) };
  } catch (e) {
    console.error(e);
    return {
      items: fallback,
      error: 'データの取得に失敗したため、同梱データを表示しています。時間をおいて再読み込みしてください。',
    };
  }
}
