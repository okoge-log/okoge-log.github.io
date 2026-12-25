/**
 * 作業用 Worker の関連画像。ffmpeg は使わず、受け取ったバイトを非公開 R2 に置く。
 * 個人用の索引と salt は work-data/private/ に置き、/private-images/ からは読めない。
 */
import { callThumbRel, webFromCallThumb } from './call-table-data.mjs';
import { workDataKey } from './work-data.mjs';

const MAX_BYTES = 12 * 1024 * 1024;
const SAFE_REL = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,180}$/;
const ID_RE = /^[0-9a-f]{12}$/;

export const WORK_IMAGE_KINDS = {
  story: { db: 'stories', file: 'stories.json', forcePrivate: true },
  series: { db: 'series', file: 'series.json', field: 'publicImages', privateIndexOffset: 10000 },
  costume: { db: 'costumes', file: 'costumes.json', field: 'publicImages' },
  costumeType: { db: 'costume-types', file: 'costume-types.json', field: 'publicImages' },
  document: { db: 'documents', file: 'documents.json', field: 'publicImages' },
  card: { db: 'cards', file: 'cards.json', forcePrivate: true },
  album: { db: 'albums', file: 'albums.json', forcePrivate: true },
  light: { db: 'lights', file: 'lights.json', single: true, forcePublic: true },
};

export const WORK_PRIVATE_INDEX_FILES = [
  'albums.images.json',
  'cards.images.json',
  'costumes.images.json',
  'costume-types.images.json',
  'documents.images.json',
  'lights.images.json',
  'manga.images.json',
  'series.images.json',
  'stories.images.json',
];

export const WORK_PRIVATE_PREFIX = 'work-data/private/';
export const WORK_PRIVATE_SALT_KEY = `${WORK_PRIVATE_PREFIX}.private-salt`;
export const WORK_THUMB_PREFIX = 'work-data/thumbs/';

const CALL_THUMB_SLUG = {
  B01: '765',
  B02: 'cinderella',
  B03: 'million',
  B04: 'sidem',
  B05: 'shinycolors',
  B06: 'gakuen',
  B07: 'valiv',
  B08: 'other',
};

export const workPrivateIndexKey = (name) => `${WORK_PRIVATE_PREFIX}${String(name || '').split('/').pop()}`;

export function isSafeImageRel(rel) {
  const text = String(rel || '');
  return SAFE_REL.test(text) && !text.split('/').includes('..') && !text.includes('\\') && !text.startsWith('work-data/');
}

const jsonType = { httpMetadata: { contentType: 'application/json; charset=utf-8' } };

async function readJson(bucket, key, fallback) {
  const object = await bucket.get(key);
  if (!object) return fallback;
  try {
    return JSON.parse(await object.text());
  } catch {
    return fallback;
  }
}

async function writeJson(bucket, key, data) {
  await bucket.put(key, `${JSON.stringify(data)}\n`, jsonType);
}

async function objectBytes(object) {
  if (!object) return null;
  if (typeof object.arrayBuffer === 'function') return new Uint8Array(await object.arrayBuffer());
  if (object.body instanceof Uint8Array) return object.body;
  if (typeof object.body === 'string') return new TextEncoder().encode(object.body);
  return null;
}

function sniffImage(bytes, type) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return { ext: '.png', type: 'image/png' };
  }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    return { ext: '.jpg', type: 'image/jpeg' };
  }
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
    return { ext: '.gif', type: 'image/gif' };
  }
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
    return { ext: '.webp', type: 'image/webp' };
  }
  if (type === 'image/png') return { ext: '.png', type };
  if (type === 'image/jpeg') return { ext: '.jpg', type };
  if (type === 'image/gif') return { ext: '.gif', type };
  if (type === 'image/webp') return { ext: '.webp', type };
  return { ext: '.webp', type: type && type.startsWith('image/') ? type : 'image/webp' };
}

function typeOfRel(rel, fallback) {
  if (String(rel).endsWith('.png')) return 'image/png';
  if (String(rel).endsWith('.jpg') || String(rel).endsWith('.jpeg')) return 'image/jpeg';
  if (String(rel).endsWith('.gif')) return 'image/gif';
  if (String(rel).endsWith('.webp')) return 'image/webp';
  return fallback || 'application/octet-stream';
}

export function workImageContentType(rel, stored) {
  const saved = String(stored || '').trim();
  if (saved.startsWith('image/')) return saved;
  return typeOfRel(rel);
}

function hexOf(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newHexId(used) {
  for (let i = 0; i < 32; i++) {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    const id = hexOf(bytes);
    if (!used.has(id)) return id;
  }
  throw new Error('新しい ID を作れませんでした');
}

async function readSalt(bucket) {
  const object = await bucket.get(WORK_PRIVATE_SALT_KEY);
  if (!object) return '';
  return String(await object.text()).trim();
}

async function privateFolder(bucket, db, rowId) {
  let salt = await readSalt(bucket);
  if (!salt) {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    salt = hexOf(bytes);
    await bucket.put(WORK_PRIVATE_SALT_KEY, salt, { httpMetadata: { contentType: 'text/plain; charset=utf-8' } });
  }
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${db}:${rowId}`));
  return hexOf(new Uint8Array(sig)).slice(0, 24);
}

function rowsOf(raw) {
  return Array.isArray(raw) ? raw : [];
}

async function readRows(bucket, file) {
  return rowsOf(await readJson(bucket, workDataKey(file), []));
}

async function writeRows(bucket, file, rows) {
  await writeJson(bucket, workDataKey(file), rows);
}

async function readIndex(bucket, db) {
  const data = await readJson(bucket, workPrivateIndexKey(`${db}.images.json`), {});
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}

async function writeIndex(bucket, db, index) {
  await writeJson(bucket, workPrivateIndexKey(`${db}.images.json`), index);
}

const PUBLIC_R2_BASE = 'https://pub-97c15b121d7d40999d7f03843074afd8.r2.dev';

async function describeWorkImage(bucket, { n, visibility, rel }) {
  const object = isSafeImageRel(rel) ? await bucket.get(rel) : null;
  const remote = visibility === 'public' ? `${PUBLIC_R2_BASE}/${String(rel).replace(/^\/+/, '')}` : '';
  return {
    n,
    visibility,
    rel,
    url: object ? `file:${rel}` : '',
    remoteUrl: object ? '' : remote,
  };
}

function nextIndex(images, { visibility, privateIndexOffset } = {}) {
  const offset = Number(privateIndexOffset) || 0;
  const nums = images
    .map((image) => Number(image.n))
    .filter((n) => Number.isInteger(n) && n > 0)
    .filter((n) => {
      if (!offset) return true;
      return visibility === 'private' ? n > offset : n <= offset;
    });
  const floor = visibility === 'private' && offset ? offset : 0;
  return Math.max(floor, 0, ...nums) + 1;
}

export async function listWorkImages(bucket, kind, id) {
  const spec = WORK_IMAGE_KINDS[kind];
  if (!spec || !ID_RE.test(String(id || ''))) return { images: [] };
  const rows = await readRows(bucket, spec.file);
  const row = rows.find((item) => item.id === id);
  const images = [];
  if (spec.single) {
    const rel = String(row?.image || '');
    if (rel) images.push(await describeWorkImage(bucket, { n: 1, visibility: 'public', rel }));
    return { images };
  }
  const pub = spec.field && row?.[spec.field] && typeof row[spec.field] === 'object' ? { ...row[spec.field] } : {};
  if (spec.field && typeof bucket.list === 'function') {
    let cursor;
    do {
      const page = await bucket.list({ prefix: `${spec.db}/${id}/`, cursor });
      for (const obj of page.objects || []) {
        const rel = String(obj.key || '');
        const n = Number(rel.split('/').pop()?.replace(/\.[^.]+$/, ''));
        if (Number.isInteger(n) && n > 0 && isSafeImageRel(rel) && !pub[String(n)]) pub[String(n)] = rel;
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
  for (const [n, rel] of Object.entries(pub)) {
    images.push(await describeWorkImage(bucket, { n: Number(n), visibility: 'public', rel: String(rel) }));
  }
  const priv = (await readIndex(bucket, spec.db))[id] || {};
  for (const [n, rel] of Object.entries(priv)) {
    if (pub[n]) continue;
    images.push(await describeWorkImage(bucket, { n: Number(n), visibility: 'private', rel: String(rel) }));
  }
  images.sort((a, b) => a.n - b.n);
  return { images };
}

async function ensureWorkImageId(bucket, kind, id) {
  const spec = WORK_IMAGE_KINDS[kind];
  if (!spec) return { error: 'この種別には画像を付けられません' };
  const requested = String(id || '').trim();
  if (ID_RE.test(requested)) return { id: requested, spec };
  const rows = await readRows(bucket, spec.file);
  return { id: newHexId(new Set(rows.map((row) => row.id))), spec };
}

async function putImage(bucket, rel, bytes, contentType) {
  await bucket.put(rel, bytes, { httpMetadata: { contentType } });
}

async function updatePublicRow(bucket, spec, rowId, n, rel, remove = false) {
  if (!spec.field && !spec.single) return;
  const rows = await readRows(bucket, spec.file);
  const row = rows.find((item) => item.id === rowId);
  if (!row) return;
  if (spec.single) {
    if (remove) delete row.image;
    else row.image = rel;
  } else {
    const current = row[spec.field] && typeof row[spec.field] === 'object' ? { ...row[spec.field] } : {};
    if (remove) delete current[String(n)];
    else current[String(n)] = rel;
    if (Object.keys(current).length) row[spec.field] = current;
    else delete row[spec.field];
  }
  await writeRows(bucket, spec.file, rows);
}

export async function saveWorkImage(bucket, { kind, id, bytes, visibility, type }) {
  if (!bytes || bytes.length === 0) return { ok: false, errors: ['ファイルが空です'] };
  if (bytes.length > MAX_BYTES) return { ok: false, errors: ['12MB を超える画像は受け付けません'] };
  const ready = await ensureWorkImageId(bucket, kind, id);
  if (ready.error) return { ok: false, errors: [ready.error] };
  const { spec } = ready;
  const rowId = ready.id;
  const existing = await listWorkImages(bucket, kind, rowId);
  const chosen = spec.forcePrivate ? 'private' : spec.forcePublic ? 'public' : visibility === 'public' ? 'public' : 'private';
  const replaceJacket = kind === 'album';
  const currentJacket = replaceJacket ? existing.images.find((image) => image.n === 1) || existing.images[0] : null;
  const jacketFolder = currentJacket?.rel?.includes('/')
    ? currentJacket.rel.slice(0, currentJacket.rel.lastIndexOf('/'))
    : '';
  const sniffed = sniffImage(bytes, type);
  const n = spec.single || replaceJacket ? 1 : nextIndex(existing.images, { visibility: chosen, privateIndexOffset: spec.privateIndexOffset });
  let rel;
  if (spec.single) {
    const current = existing.images[0]?.rel;
    rel = current && isSafeImageRel(current) ? current : `${spec.db}/${rowId}${sniffed.ext}`;
  } else if (replaceJacket) {
    rel = currentJacket?.rel && isSafeImageRel(currentJacket.rel)
      ? currentJacket.rel
      : `${jacketFolder || (await privateFolder(bucket, spec.db, rowId))}/1${sniffed.ext}`;
  } else if (chosen === 'public') {
    rel = `${spec.db}/${rowId}/${n}${sniffed.ext}`;
  } else {
    rel = `${await privateFolder(bucket, spec.db, rowId)}/${n}${sniffed.ext}`;
  }
  await putImage(bucket, rel, bytes, sniffed.type);
  if (chosen === 'private') {
    const index = await readIndex(bucket, spec.db);
    if (replaceJacket) {
      for (const image of existing.images) {
        if (image.rel === rel || !isSafeImageRel(image.rel)) continue;
        await bucket.delete?.(image.rel);
      }
      index[rowId] = { 1: rel };
    } else {
      index[rowId] = { ...(index[rowId] || {}), [String(n)]: rel };
    }
    await writeIndex(bucket, spec.db, index);
  } else {
    await updatePublicRow(bucket, spec, rowId, n, rel);
  }
  const image = await describeWorkImage(bucket, { n, visibility: chosen, rel });
  return { ok: true, id: rowId, image, errors: [] };
}

export async function deleteWorkImage(bucket, { kind, id, n, rel }) {
  const spec = WORK_IMAGE_KINDS[kind];
  if (!spec || !isSafeImageRel(rel)) return { ok: false, errors: ['画像を特定できません'] };
  await bucket.delete?.(rel);
  const index = await readIndex(bucket, spec.db);
  if (index[id]) {
    delete index[id][String(n)];
    if (Object.keys(index[id]).length === 0) delete index[id];
    await writeIndex(bucket, spec.db, index);
  }
  await updatePublicRow(bucket, spec, id, n, rel, true);
  return { ok: true, errors: [] };
}

export async function serveWorkImageFile(bucket, rel) {
  if (!isSafeImageRel(rel)) return new Response('Bad Request', { status: 400 });
  const object = await bucket.get(rel);
  if (!object) return new Response(JSON.stringify({ error: 'not found' }), { status: 404, headers: { 'content-type': 'application/json; charset=utf-8' } });
  return new Response(object.body, {
    headers: {
      'content-type': object.httpMetadata?.contentType || typeOfRel(rel),
      'cache-control': 'private, max-age=0',
    },
  });
}

export async function serveWorkCallThumb(bucket, rel, assets, request) {
  const safe = callThumbRel(rel);
  if (!safe || safe !== String(rel || '').trim()) {
    return new Response(JSON.stringify({ error: 'not found' }), { status: 404, headers: { 'content-type': 'application/json; charset=utf-8' } });
  }
  const object = await bucket.get(`${WORK_THUMB_PREFIX}${safe}`);
  if (object) {
    return new Response(object.body, {
      headers: {
        'content-type': object.httpMetadata?.contentType || 'image/webp',
        'cache-control': 'private, max-age=0',
      },
    });
  }
  const web = webFromCallThumb(safe);
  if (web && assets?.fetch && request) {
    const asset = await assets.fetch(new Request(new URL(web, request.url)));
    if (asset.ok) return asset;
  }
  return new Response(JSON.stringify({ error: 'not found' }), { status: 404, headers: { 'content-type': 'application/json; charset=utf-8' } });
}

export async function saveWorkCallThumb(bucket, { bytes, no, brandId, currentThumb, type }) {
  if (!bytes || bytes.length === 0) return { ok: false, errors: ['ファイルが空です'] };
  if (bytes.length > MAX_BYTES) return { ok: false, errors: ['12MB を超える画像は受け付けません'] };
  const existing = callThumbRel(currentThumb);
  const slug = existing ? existing.split('/')[0] : CALL_THUMB_SLUG[String(brandId || '')] || '';
  const givenNo = Number(no);
  const num = existing ? Number(existing.split('/')[1].replace(/\.webp$/, '')) : Number.isInteger(givenNo) && givenNo >= 1 ? givenNo : 1;
  if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) return { ok: false, errors: ['ブランドを先に選んでください'] };
  if (!Number.isInteger(num) || num < 1) return { ok: false, errors: ['No を先に入力してください'] };
  const rel = `${slug}/${num}.webp`;
  const sniffed = sniffImage(bytes, type);
  await bucket.put(`${WORK_THUMB_PREFIX}${rel}`, bytes, { httpMetadata: { contentType: sniffed.type } });
  return { ok: true, thumb: rel, errors: [] };
}
