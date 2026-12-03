/**
 * Notion 公式 API (トークン認証) の最小クライアント。
 * - 認証は呼び出し側が渡す統合トークンのみ (環境変数 NOTION_TOKEN)。ログ・エラー文には絶対に出さない。
 * - 429 (Retry-After) / 5xx / 接続エラーは再試行し、同時リクエスト数を制限する。
 * - fetch / sleep / 時計は差し替え可能 (ネットワークを使わないテスト用)。
 */
import { sleep } from './notion-public.mjs';

export const NOTION_API_BASE = 'https://api.notion.com/v1';
export const NOTION_VERSION = '2022-06-28';

/** エラー文・ログ用: トークンを伏せ、URL のクエリ (署名付き URL の秘密) を落とす */
export function scrub(text, secrets = []) {
  let out = String(text ?? '');
  for (const s of secrets) if (s) out = out.split(s).join('[token]');
  return out.replace(/(https?:\/\/[^\s"'<>?#]+)[?#][^\s"'<>]*/g, '$1?…');
}

/** クエリ・フラグメントを除いた URL (不正な URL は空文字) */
export function stripUrlQuery(url) {
  try {
    const u = new URL(url);
    u.search = '';
    u.hash = '';
    return u.toString();
  } catch {
    return '';
  }
}

/** 同時実行数を制限する簡易セマフォ。submit は「開始まで」待ち、drain で全完了を待つ */
export function createLimiter(limit) {
  const max = Math.max(1, Math.floor(limit) || 1);
  let active = 0;
  const waiters = [];
  const running = new Set();

  const acquire = () => {
    if (active < max) {
      active++;
      return Promise.resolve();
    }
    return new Promise((resolve) => waiters.push(resolve));
  };
  const release = () => {
    const next = waiters.shift();
    if (next) next();
    else active--;
  };

  const run = async (fn) => {
    await acquire();
    try {
      return await fn();
    } finally {
      release();
    }
  };

  const submit = async (fn) => {
    await acquire();
    const task = (async () => {
      try {
        await fn();
      } finally {
        release();
      }
    })().catch(() => {});
    running.add(task);
    task.then(() => running.delete(task));
  };

  const drain = async () => {
    while (running.size > 0) await Promise.all([...running]);
  };

  return { run, submit, drain };
}

/** Retry-After (秒 または HTTP 日付) をミリ秒へ。無ければ null */
export function retryAfterMs(res, now = Date.now()) {
  const raw = res?.headers?.get?.('retry-after');
  if (raw === null || raw === undefined || raw === '') return null;
  const sec = Number(raw);
  if (Number.isFinite(sec)) return Math.min(Math.max(sec, 0) * 1000, 300_000);
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.min(Math.max(at - now, 0), 300_000) : null;
}

export const backoffMs = (attempt) => Math.min(1000 * 2 ** attempt, 30_000);

export const isTimeoutError = (err) => err?.name === 'TimeoutError' || err?.name === 'AbortError';

/** ログ用の呼び出し種別。例: "GET /blocks/<id>/children" (ID は伏せない: トークンでも署名でもない) */
export const describeRequest = (method, pathname) => `${method} ${pathname.split('?')[0]}`;

export class NotionApiError extends Error {
  constructor(message, { status = 0, code = '' } = {}) {
    super(message);
    this.name = 'NotionApiError';
    this.status = status;
    this.code = code;
  }
}

export function createNotionApi({
  token,
  fetchImpl = globalThis.fetch,
  sleepImpl = sleep,
  now = Date.now,
  baseUrl = NOTION_API_BASE,
  maxRetries = 6,
  concurrency = 3,
  timeoutMs = 30_000,
  log = () => {},
} = {}) {
  if (!token) throw new Error('NOTION_TOKEN が設定されていません');
  const limiter = createLimiter(concurrency);
  // 429 を受けたら全リクエストでこの時刻まで待つ (並列でも一斉にレート制限へ当たり続けない)
  let pausedUntil = 0;
  const inflight = new Map();
  const counts = { requests: 0, retries: 0 };
  let seq = 0;

  async function request(method, pathname, body) {
    const label = describeRequest(method, pathname);
    return limiter.run(async () => {
      counts.requests++;
      const id = ++seq;
      const retryLater = (reason, delay, attempt) => {
        counts.retries++;
        log(`[Notion API] ${label}: ${reason}。${Math.ceil(delay / 1000)} 秒待って再試行します (${attempt + 1}/${maxRetries})`);
        pausedUntil = Math.max(pausedUntil, now() + delay);
      };
      try {
        for (let attempt = 0; ; attempt++) {
          const wait = pausedUntil - now();
          if (wait > 0) await sleepImpl(wait);

          inflight.set(id, { label, startedAt: now() });
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), timeoutMs);
          let res;
          try {
            res = await fetchImpl(`${baseUrl}${pathname}`, {
              method,
              headers: {
                Authorization: `Bearer ${token}`,
                'Notion-Version': NOTION_VERSION,
                'Content-Type': 'application/json',
              },
              body: body === undefined ? undefined : JSON.stringify(body),
              signal: ctl.signal,
            });
            if (res.ok) return await res.json();
          } catch (err) {
            const reason = isTimeoutError(err) ? `${Math.round(timeoutMs / 1000)} 秒応答がなくタイムアウト` : `接続エラー (${scrub(err?.cause?.message || err?.message, [token])})`;
            if (attempt >= maxRetries) throw new Error(`Notion API ${label}: ${reason}。${attempt + 1} 回試して諦めました`);
            retryLater(reason, backoffMs(attempt), attempt);
            continue;
          } finally {
            clearTimeout(timer);
          }

          if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
            const retryAfter = retryAfterMs(res, now());
            await res.body?.cancel?.().catch(() => {});
            retryLater(`HTTP ${res.status}${res.status === 429 ? ' (レート制限)' : ''}${retryAfter === null ? '' : ` Retry-After ${Math.ceil(retryAfter / 1000)} 秒`}`, retryAfter ?? backoffMs(attempt), attempt);
            continue;
          }

          const detail = await res.json().catch(() => ({}));
          const code = detail?.code || '';
          const hint =
            res.status === 404 || code === 'object_not_found'
              ? ' (ページ / データベースが存在しないか、インテグレーションに接続 (コネクト) されていません)'
              : res.status === 401
                ? ' (NOTION_TOKEN が無効です)'
                : '';
          throw new NotionApiError(scrub(`Notion API ${label} → ${res.status} ${code}: ${detail?.message || res.statusText || ''}${hint}`, [token]), {
            status: res.status,
            code,
          });
        }
      } finally {
        inflight.delete(id);
      }
    });
  }

  /** ページネーションを最後まで辿る。onPage があれば 1 ページ取れるたびに呼び (結果は溜めない)、無ければ全件を返す */
  async function listAll(method, pathname, body, onPage) {
    const results = [];
    let cursor;
    do {
      const sep = pathname.includes('?') ? '&' : '?';
      const page =
        method === 'GET'
          ? await request('GET', `${pathname}${sep}page_size=100${cursor ? `&start_cursor=${encodeURIComponent(cursor)}` : ''}`)
          : await request('POST', pathname, { ...body, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
      if (onPage) {
        if ((await onPage(page.results || [])) === false) break; // false を返すと打ち切り
      } else results.push(...(page.results || []));
      cursor = page.has_more ? page.next_cursor : undefined;
    } while (cursor);
    return results;
  }

  return {
    retrievePage: (id) => request('GET', `/pages/${id}`),
    retrieveDatabase: (id) => request('GET', `/databases/${id}`),
    retrieveBlock: (id) => request('GET', `/blocks/${id}`),
    listChildren: (id, { onPage } = {}) => listAll('GET', `/blocks/${id}/children`, undefined, onPage),
    queryDatabase: (id, { onPage } = {}) => listAll('POST', `/databases/${id}/query`, {}, onPage),
    /** 進捗表示用: 実行中のリクエスト (古い順)、レート制限による待機の残り、累計 */
    status: () => ({
      inflight: [...inflight.values()].map((r) => ({ label: r.label, ms: Math.max(0, now() - r.startedAt) })).sort((a, b) => b.ms - a.ms),
      pausedMs: Math.max(0, pausedUntil - now()),
      ...counts,
    }),
  };
}
