/**
 * Cloudflare R2 (S3 互換 API) の最小クライアント。依存パッケージ無し (node:crypto + fetch)。
 * 使う操作は HeadObject (存在確認) / PutObject / ListObjectsV2 / DeleteObject。署名は AWS Signature Version 4。
 * 認証情報は呼び出し側が環境変数から渡す。このモジュールはそれらをログやエラーに出さない。
 */
import { createHash, createHmac } from 'node:crypto';

const sha256Hex = (data) => createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();

const encodeSegment = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
export const encodeKey = (key) => key.split('/').map(encodeSegment).join('/');
const canonicalQuery = (params) =>
  Object.entries(params)
    .map(([k, v]) => [encodeSegment(k), encodeSegment(String(v))])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');

/** SigV4 署名。headers は署名対象 (host / x-amz-* を含む)。戻り値は Authorization ヘッダの値 */
export function signV4({ method, path, query = '', headers, payloadHash, accessKeyId, secretAccessKey, region, service, amzDate }) {
  const names = Object.keys(headers).map((h) => h.toLowerCase()).sort();
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim().replace(/\s+/g, ' ')]));
  const canonicalHeaders = names.map((n) => `${n}:${lower[n]}\n`).join('');
  const signedHeaders = names.join(';');
  const canonicalRequest = [method, path, query, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const day = amzDate.slice(0, 8);
  const scope = `${day}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const kDate = hmac(`AWS4${secretAccessKey}`, day);
  const kSigning = hmac(hmac(hmac(kDate, region), service), 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  return `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

const amzDateOf = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** 環境変数から R2 の接続設定を取り出して検証する。不足・不正は「変数名」だけを含むエラーにする */
export function r2ConfigFromEnv(env) {
  const get = (name) => (env[name] ?? '').trim();
  const missing = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'].filter((n) => !get(n));
  if (missing.length) throw new Error(`環境変数が未設定です: ${missing.join(', ')} (.env.example を参照)`);
  const accountId = get('R2_ACCOUNT_ID');
  const bucket = get('R2_BUCKET');
  if (!/^[0-9a-f]{32}$/i.test(accountId)) throw new Error('R2_ACCOUNT_ID は 32 桁の 16 進数 (Cloudflare のアカウント ID) で指定してください');
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error('R2_BUCKET の形式が不正です (小文字・数字・ハイフンの 3〜63 文字)');
  const endpoint = (get('R2_ENDPOINT') || `https://${accountId}.r2.cloudflarestorage.com`).replace(/\/+$/, '');
  if (!/^https:\/\/[^/\s]+$/.test(endpoint)) throw new Error('R2_ENDPOINT は https://<ホスト名> の形式で指定してください');
  return { accountId, bucket, endpoint, accessKeyId: get('R2_ACCESS_KEY_ID'), secretAccessKey: get('R2_SECRET_ACCESS_KEY') };
}

export function createR2Client(config, { fetchImpl = fetch, now = () => new Date() } = {}) {
  const { bucket, endpoint, accessKeyId, secretAccessKey } = config;
  const host = new URL(endpoint).host;
  const redact = (text) => String(text).split(accessKeyId).join('***').split(secretAccessKey).join('***');

  async function request(method, key, { body, contentType, cacheControl, params = {} } = {}) {
    const path = key ? `/${bucket}/${encodeKey(key)}` : `/${bucket}`;
    const query = canonicalQuery(params);
    const payload = body ?? Buffer.alloc(0);
    const payloadHash = sha256Hex(payload);
    const amzDate = amzDateOf(now());
    const headers = { host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
    if (contentType) headers['content-type'] = contentType;
    if (cacheControl) headers['cache-control'] = cacheControl;
    const authorization = signV4({ method, path, query, headers, payloadHash, accessKeyId, secretAccessKey, region: 'auto', service: 's3', amzDate });
    const { host: _host, ...sendHeaders } = headers;
    const res = await fetchImpl(`${endpoint}${path}${query ? `?${query}` : ''}`, { method, headers: { ...sendHeaders, authorization }, body: method === 'PUT' ? payload : undefined });
    return res;
  }

  async function fail(action, key, res) {
    const text = res.text ? await res.text().catch(() => '') : '';
    throw new Error(`R2 ${action} に失敗しました (HTTP ${res.status}, key=${key})${text ? `: ${redact(text).slice(0, 200)}` : ''}`);
  }

  return {
    async exists(key) {
      const res = await request('HEAD', key);
      if (res.status === 200) return true;
      if (res.status === 404) return false;
      return fail('存在確認', key, res);
    },
    async put(key, body, { contentType, cacheControl } = {}) {
      const res = await request('PUT', key, { body, contentType, cacheControl });
      if (res.status !== 200) await fail('アップロード', key, res);
    },
    async get(key) {
      const res = await request('GET', key);
      if (res.status === 404) return null;
      if (res.status !== 200) await fail('取得', key, res);
      return Buffer.from(await res.arrayBuffer());
    },
    /** ListObjectsV2 (1 ページ分)。戻り値: { keys, truncated, nextToken } */
    async list({ prefix = '', maxKeys = 5, continuationToken = '' } = {}) {
      const params = { 'list-type': 2, 'max-keys': maxKeys };
      if (prefix) params.prefix = prefix;
      if (continuationToken) params['continuation-token'] = continuationToken;
      const res = await request('GET', '', { params });
      if (res.status !== 200) await fail('一覧取得', prefix || '(バケット全体)', res);
      const xml = await res.text();
      const keys = [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
      const next = xml.match(/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/);
      return { keys, truncated: /<IsTruncated>true<\/IsTruncated>/.test(xml), nextToken: next?.[1] || '' };
    },
    async delete(key) {
      const res = await request('DELETE', key);
      if (res.status !== 204 && res.status !== 200) await fail('削除', key, res);
    },
  };
}
