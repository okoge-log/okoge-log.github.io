/**
 * 編集画面からの関連画像。開発サーバーだけが使う。
 * 個人用は image-out/private と src/data/private/<db>.images.json。
 * 公開用は image-out/public と、行を保存したときの publicImages / image。
 */
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { newHexId } from './manual-entry.mjs';
import { DATA_DIR, REPO_ROOT, readJson, writeJson } from './notion-import.mjs';
import { resolveImageOutDir } from './page-images.mjs';

const execFileAsync = promisify(execFile);
const MAX_BYTES = 12 * 1024 * 1024;
const SAFE_REL = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,180}$/;

export const IMAGE_KINDS = {
  story: { db: 'stories', file: 'stories.json', forcePrivate: true },
  series: { db: 'series', file: 'series.json', field: 'publicImages', privateIndexOffset: 10000 },
  costume: { db: 'costumes', file: 'costumes.json', field: 'publicImages' },
  costumeType: { db: 'costume-types', file: 'costume-types.json', field: 'publicImages' },
  document: { db: 'documents', file: 'documents.json', field: 'publicImages' },
  card: { db: 'cards', file: 'cards.json', forcePrivate: true },
  album: { db: 'albums', file: 'albums.json', forcePrivate: true },
  light: { db: 'lights', file: 'lights.json', single: true, forcePublic: true },
};

const dirsOf = (opts = {}) => {
  const imageOutDir = opts.imageOutDir || resolveImageOutDir().dir;
  const dataDir = opts.dataDir || DATA_DIR;
  const privateDataDir = opts.privateDataDir || path.join(dataDir, 'private');
  const manifestDir = opts.manifestDir || path.join(REPO_ROOT, 'docs', 'manifests');
  return { imageOutDir, dataDir, privateDataDir, manifestDir };
};

async function privateFolder(imageOutDir, db, rowId) {
  const saltFile = path.join(imageOutDir, '.private-salt');
  let salt = '';
  try {
    salt = (await fs.readFile(saltFile, 'utf8')).trim();
  } catch {
    await fs.mkdir(imageOutDir, { recursive: true });
    salt = crypto.randomBytes(24).toString('hex');
    await fs.writeFile(saltFile, salt, { mode: 0o600 });
  }
  return crypto.createHmac('sha256', salt).update(`${db}:${rowId}`).digest('hex').slice(0, 24);
}

export function isSafeImageRel(rel) {
  const text = String(rel || '');
  return SAFE_REL.test(text) && !text.split('/').includes('..') && !text.includes('\\');
}

async function readPrivateIndex(privateDataDir, db) {
  return readJson(path.join(privateDataDir, `${db}.images.json`), {});
}

async function writePrivateIndex(privateDataDir, db, index) {
  await fs.mkdir(privateDataDir, { recursive: true });
  await writeJson(path.join(privateDataDir, `${db}.images.json`), index);
}

function rowsOf(raw) {
  return Array.isArray(raw) ? raw : [];
}

export async function ensureImageId(kind, id, opts = {}) {
  const spec = IMAGE_KINDS[kind];
  if (!spec) return { error: 'この種別には画像を付けられません' };
  const { dataDir } = dirsOf(opts);
  const rows = rowsOf(await readJson(path.join(dataDir, spec.file), []));
  const requested = String(id || '').trim();
  if (/^[0-9a-f]{12}$/.test(requested)) return { id: requested, spec };
  return { id: newHexId(new Set(rows.map((row) => row.id))), spec };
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

export async function listManualImages(kind, id, opts = {}) {
  const spec = IMAGE_KINDS[kind];
  if (!spec || !/^[0-9a-f]{12}$/.test(String(id || ''))) return { images: [] };
  const { dataDir, privateDataDir, imageOutDir, manifestDir } = dirsOf(opts);
  const rows = rowsOf(await readJson(path.join(dataDir, spec.file), []));
  const row = rows.find((item) => item.id === id);
  const images = [];
  if (spec.single) {
    const rel = String(row?.image || '');
    if (rel) images.push(await describeImage({ n: 1, visibility: 'public', rel, imageOutDir, remoteBase: opts.remoteBase }));
    return { images };
  }
  const pub = spec.field && row?.[spec.field] && typeof row[spec.field] === 'object' ? { ...row[spec.field] } : {};
  if (spec.field) {
    const manifest = await readJson(path.join(manifestDir, `${spec.db}.public.json`), { files: [] });
    for (const file of Array.isArray(manifest.files) ? manifest.files : []) {
      if (file?.rowId === id && file.index && file.path && !pub[String(file.index)]) pub[String(file.index)] = String(file.path);
    }
  }
  for (const [n, rel] of Object.entries(pub)) {
    images.push(await describeImage({ n: Number(n), visibility: 'public', rel: String(rel), imageOutDir, remoteBase: opts.remoteBase }));
  }
  const priv = (await readPrivateIndex(privateDataDir, spec.db))[id] || {};
  for (const [n, rel] of Object.entries(priv)) {
    if (pub[n]) continue;
    images.push(await describeImage({ n: Number(n), visibility: 'private', rel: String(rel), imageOutDir, remoteBase: '' }));
  }
  images.sort((a, b) => a.n - b.n);
  return { images };
}

async function describeImage({ n, visibility, rel, imageOutDir, remoteBase }) {
  const local = await localImageFile(rel, imageOutDir);
  const remote = visibility === 'public' && remoteBase ? `${String(remoteBase).replace(/\/+$/, '')}/${rel.replace(/^\/+/, '')}` : '';
  return {
    n,
    visibility,
    rel,
    url: local ? `file:${rel}` : '',
    remoteUrl: local ? '' : remote,
  };
}

export async function localImageFile(rel, imageOutDir = resolveImageOutDir().dir) {
  if (!isSafeImageRel(rel)) return null;
  for (const visibility of ['private', 'public']) {
    const root = path.resolve(imageOutDir, visibility);
    const file = path.resolve(root, rel);
    if (file !== root && !file.startsWith(`${root}${path.sep}`)) continue;
    try {
      const stat = await fs.stat(file);
      if (stat.isFile()) return file;
    } catch {
      /* 無い方を見る */
    }
  }
  return null;
}

async function writeScaled(bytes, destWebp) {
  const tmp = path.join(path.dirname(destWebp), `.upload-${crypto.randomBytes(4).toString('hex')}`);
  await fs.writeFile(tmp, bytes);
  const scale = "scale='min(1400,iw)':'min(1400,ih)':force_original_aspect_ratio=decrease:flags=lanczos";
  try {
    try {
      await execFileAsync('ffmpeg', ['-y', '-i', tmp, '-vf', scale, '-c:v', 'libwebp', '-quality', '76', '-compression_level', '6', destWebp]);
      return destWebp;
    } catch {
      const destPng = destWebp.replace(/\.webp$/, '.png');
      await execFileAsync('ffmpeg', ['-y', '-i', tmp, '-vf', scale, destPng]);
      return destPng;
    }
  } finally {
    await fs.unlink(tmp).catch(() => {});
  }
}

export async function saveManualImage({ kind, id, bytes, visibility, convert = true, remoteBase, ...opts }) {
  if (!bytes || bytes.length === 0) return { ok: false, errors: ['ファイルが空です'] };
  if (bytes.length > MAX_BYTES) return { ok: false, errors: ['12MB を超える画像は受け付けません'] };
  const ready = await ensureImageId(kind, id, opts);
  if (ready.error) return { ok: false, errors: [ready.error] };
  const { spec } = ready;
  const rowId = ready.id;
  const { imageOutDir, privateDataDir, manifestDir } = dirsOf(opts);
  const existing = await listManualImages(kind, rowId, { ...opts, remoteBase });
  const chosen = spec.forcePrivate ? 'private' : spec.forcePublic ? 'public' : visibility === 'public' ? 'public' : 'private';
  // ジャケットは1枚。差し替えは今のファイルを置き、2枚目としては残さない。
  const replaceJacket = kind === 'album';
  const currentJacket = replaceJacket ? existing.images.find((image) => image.n === 1) || existing.images[0] : null;
  const jacketFolder = currentJacket?.rel?.includes('/')
    ? currentJacket.rel.slice(0, currentJacket.rel.lastIndexOf('/'))
    : '';
  const n = spec.single || replaceJacket ? 1 : nextIndex(existing.images, { visibility: chosen, privateIndexOffset: spec.privateIndexOffset });
  const rel = spec.single
    ? `${spec.db}/${rowId}.webp`
    : replaceJacket
      ? `${jacketFolder || (await privateFolder(imageOutDir, spec.db, rowId))}/1.webp`
      : chosen === 'public'
        ? `${spec.db}/${rowId}/${n}.webp`
        : `${await privateFolder(imageOutDir, spec.db, rowId)}/${n}.webp`;
  const dest = path.join(imageOutDir, chosen, rel);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  let storedRel = rel;
  try {
    if (convert) {
      const written = await writeScaled(bytes, dest);
      storedRel = rel.replace(/\.webp$/, path.extname(written));
    } else await fs.writeFile(dest, bytes);
  } catch (error) {
    return { ok: false, errors: [`画像を保存できませんでした: ${error instanceof Error ? error.message : 'ffmpeg'}`] };
  }
  if (chosen === 'private') {
    const index = await readPrivateIndex(privateDataDir, spec.db);
    if (replaceJacket) {
      for (const image of existing.images) {
        if (image.rel === storedRel) continue;
        const file = await localImageFile(image.rel, imageOutDir);
        if (file) await fs.unlink(file).catch(() => {});
      }
      index[rowId] = { 1: storedRel };
    } else {
      index[rowId] = { ...(index[rowId] || {}), [String(n)]: storedRel };
    }
    await writePrivateIndex(privateDataDir, spec.db, index);
  } else {
    await addPublicManifest(manifestDir, spec.db, { path: storedRel, rowId, index: n });
  }
  const image = await describeImage({ n, visibility: chosen, rel: storedRel, imageOutDir, remoteBase });
  return { ok: true, id: rowId, image, errors: [] };
}

async function addPublicManifest(manifestDir, db, entry) {
  const file = path.join(manifestDir, `${db}.public.json`);
  const data = await readJson(file, { db, visibility: 'public', files: [] });
  const files = Array.isArray(data.files) ? data.files : [];
  const next = files.filter((item) => !(item.rowId === entry.rowId && Number(item.index) === entry.index));
  next.push({ path: entry.path, rowId: entry.rowId, index: entry.index });
  await fs.mkdir(manifestDir, { recursive: true });
  await fs.writeFile(file, `${JSON.stringify({ ...data, files: next }, null, 1)}\n`);
}

export async function deleteManualImage({ kind, id, n, rel, ...opts }) {
  const spec = IMAGE_KINDS[kind];
  if (!spec || !isSafeImageRel(rel)) return { ok: false, errors: ['画像を特定できません'] };
  const { imageOutDir, privateDataDir, manifestDir } = dirsOf(opts);
  const file = await localImageFile(rel, imageOutDir);
  if (file) {
    await fs.unlink(file).catch(() => {});
    await fs.rmdir(path.dirname(file)).catch(() => {});
  }
  const index = await readPrivateIndex(privateDataDir, spec.db);
  if (index[id]) {
    delete index[id][String(n)];
    if (Object.keys(index[id]).length === 0) delete index[id];
    await writePrivateIndex(privateDataDir, spec.db, index);
  }
  const manifest = path.join(manifestDir, `${spec.db}.public.json`);
  const data = await readJson(manifest, null);
  if (data && Array.isArray(data.files)) {
    data.files = data.files.filter((item) => item.path !== rel);
    await fs.writeFile(manifest, `${JSON.stringify(data, null, 1)}\n`);
  }
  return { ok: true, errors: [] };
}
