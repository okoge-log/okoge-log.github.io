/**
 * 公式アカウントのポストの取得元 (差し替え可能な薄いモジュール)。
 *
 * どの取得元も同じ形で使う:
 *   source.fetchPosts({ username, startTime, endTime, marker }) → { posts: XPost[], coverageFrom: string | null }
 *     - posts: { id, text, createdAt (ISO), username }
 *     - coverageFrom: 取得できた範囲の最古の日時 (ISO)。これより前のポストは「取得できていない」可能性がある。null なら startTime まで取得済み
 *
 * 取得元:
 *   - createXApiSource: X 公式 API v2 (要ベアラートークン)。スクレイピング・認証回避は使わない
 *   - createFixtureSource: JSON ファイルから読む (テスト・手元確認用。ネットワーク不要)
 *
 * ベアラートークンは引数・環境変数 X_BEARER_TOKEN でのみ受け取り、ログ・出力・ファイルには一切書かない。
 */
import fs from 'node:fs/promises';

const API_BASE = 'https://api.x.com/2';
/**
 * ユーザータイムラインは直近 3,200 件までしか遡れない (X API の仕様)。上限に当たると、古い期間は何も返らず終わるだけでエラーにならない。
 * 取得できた最古のポストが期間の開始より これ以上新しければ、その手前は取れていないものとして扱う (活発なアカウントが何日も投稿しないことは無い前提)。
 */
export const TIMELINE_GAP_DAYS = 14;

const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class XApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'XApiError';
    this.status = status;
  }
}

const describeStatus = (status) => {
  if (status === 401) return 'X API の認証に失敗しました (401)。X_BEARER_TOKEN が正しいか確認してください';
  if (status === 403) return 'X API が拒否しました (403)。契約プランでこのエンドポイント(読み取り・全期間検索)が使えるか確認してください';
  if (status === 429) return 'X API のレート制限に達しました (429)';
  return `X API がエラーを返しました (${status})`;
};

/**
 * X API v2 の取得元。
 * @param {{ bearerToken: string, endpoint?: 'timeline' | 'search', fetchImpl?: typeof fetch, sleep?: (ms: number) => Promise<void>, maxRetries?: number, maxWaitMs?: number, baseUrl?: string }} opts
 *   endpoint:
 *     timeline (既定) GET /2/users/:id/tweets。直近 3,200 件まで。
 *     search           GET /2/tweets/search/all (全期間検索。対応する契約プランが必要)。目印の語句で絞り込むので古いポストも取れる。
 */
export function createXApiSource({ bearerToken, endpoint = 'timeline', fetchImpl = globalThis.fetch, sleep = sleepMs, maxRetries = 3, maxWaitMs = 16 * 60 * 1000, baseUrl = API_BASE }) {
  if (!bearerToken) throw new Error('bearerToken が必要です');
  const headers = { Authorization: `Bearer ${bearerToken}`, 'User-Agent': 'okoge-log-manga-x-links' };

  async function get(pathname, params) {
    const url = new URL(`${baseUrl}${pathname}`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    for (let attempt = 0; ; attempt++) {
      const res = await fetchImpl(url, { headers });
      if (res.status === 429 && attempt < maxRetries) {
        const reset = Number(res.headers?.get?.('x-rate-limit-reset'));
        const wait = Number.isFinite(reset) && reset > 0 ? Math.max(1000, reset * 1000 - Date.now() + 1000) : 30_000 * (attempt + 1);
        if (wait > maxWaitMs) throw new XApiError(`${describeStatus(429)}。解除まで待てる上限を超えるため中断します`, 429);
        await sleep(wait);
        continue;
      }
      if (!res.ok) {
        let detail = '';
        try {
          const body = await res.json();
          detail = body?.detail || body?.title || '';
        } catch {}
        throw new XApiError(`${describeStatus(res.status)}${detail ? `: ${detail}` : ''}`, res.status);
      }
      return res.json();
    }
  }

  const toPost = (t, username) => ({ id: String(t.id), text: String(t.text ?? ''), createdAt: String(t.created_at ?? ''), username });

  async function userId(username) {
    const body = await get(`/users/by/username/${encodeURIComponent(username)}`, {});
    const id = body?.data?.id;
    if (!id) throw new XApiError(`アカウント @${username} が見つかりません`, 404);
    return String(id);
  }

  async function fetchTimeline({ username, startTime, endTime }) {
    const id = await userId(username);
    const posts = [];
    let token;
    do {
      const body = await get(`/users/${id}/tweets`, {
        max_results: 100,
        exclude: 'retweets',
        'tweet.fields': 'created_at',
        start_time: startTime,
        end_time: endTime,
        pagination_token: token,
      });
      for (const t of body?.data ?? []) posts.push(toPost(t, username));
      token = body?.meta?.next_token;
    } while (token);
    const oldest = posts.reduce((min, p) => (p.createdAt && (!min || p.createdAt < min) ? p.createdAt : min), '');
    const gapMs = TIMELINE_GAP_DAYS * 24 * 60 * 60 * 1000;
    const truncated = !!startTime && (posts.length === 0 || (oldest && Date.parse(oldest) - Date.parse(startTime) > gapMs));
    return { posts, coverageFrom: truncated ? oldest || endTime || new Date().toISOString() : null };
  }

  async function fetchSearch({ username, startTime, endTime, marker }) {
    const posts = [];
    let token;
    const query = `from:${username} -is:retweet${marker ? ` "${marker}"` : ''}`;
    do {
      const body = await get('/tweets/search/all', {
        query,
        max_results: 100,
        'tweet.fields': 'created_at',
        start_time: startTime,
        end_time: endTime,
        next_token: token,
      });
      for (const t of body?.data ?? []) posts.push(toPost(t, username));
      token = body?.meta?.next_token;
    } while (token);
    return { posts, coverageFrom: null };
  }

  return {
    name: `x-api:${endpoint}`,
    fetchPosts: (args) => (endpoint === 'search' ? fetchSearch(args) : fetchTimeline(args)),
  };
}

/**
 * JSON ファイルから読む取得元。形式: [{ id, text, created_at | createdAt, username }] または { posts: [...] }
 * username の無いものは fetchPosts に渡されたアカウントのものとして扱う。startTime / endTime で絞り込む。
 */
export function createFixtureSource(file) {
  let cache;
  const load = async () => {
    if (!cache) {
      const data = JSON.parse(await fs.readFile(file, 'utf8'));
      cache = Array.isArray(data) ? data : (data?.posts ?? []);
    }
    return cache;
  };
  return {
    name: `fixture:${file}`,
    async fetchPosts({ username, startTime, endTime }) {
      const lo = startTime ? Date.parse(startTime) : -Infinity;
      const hi = endTime ? Date.parse(endTime) : Infinity;
      const posts = (await load())
        .map((t) => ({ id: String(t.id), text: String(t.text ?? ''), createdAt: String(t.createdAt ?? t.created_at ?? ''), username: String(t.username ?? username) }))
        .filter((p) => p.username.toLowerCase() === username.toLowerCase())
        .filter((p) => {
          const t = Date.parse(p.createdAt);
          return Number.isFinite(t) && t >= lo && t < hi;
        });
      return { posts, coverageFrom: null };
    },
  };
}
