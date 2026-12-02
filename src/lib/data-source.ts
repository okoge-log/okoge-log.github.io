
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

/**
 * 大きなデータ用の遅延ローダー。GAS API が設定されていればそれを優先し、
 * 未設定・失敗時はビルドで出力した静的JSON (staticUrl) を実行時に取得する。
 */
export async function loadClientLazy<T>(
  apiUrl: string,
  normalize: (raw: unknown) => T[],
  staticUrl: string,
): Promise<{ items: T[]; error?: string }> {
  const get = async (url: string): Promise<T[]> => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return normalize(await res.json());
  };
  let apiFailed = false;
  if (apiUrl) {
    try {
      const list = await get(apiUrl);
      if (list.length > 0) return { items: list };
    } catch (e) {
      console.warn(`[okoge-log] APIの取得に失敗したため同梱データを使用します: ${e}`);
    }
    apiFailed = true;
  }
  try {
    return { items: await get(staticUrl), error: apiFailed ? 'データの取得に失敗したため、同梱データを表示しています。時間をおいて再読み込みしてください。' : undefined };
  } catch (e) {
    console.error(e);
    return { items: [], error: 'データの読み込みに失敗しました。通信状況を確認して再読み込みしてください。' };
  }
}
