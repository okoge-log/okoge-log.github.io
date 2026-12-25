/**
 * 作業用 Worker の手動編集 API。
 * 読み書き先は R2 の work-data/。保存できたら GitHub の dev にも同じ JSON を載せる。
 */
import { DATA_DIR, useJsonStore } from './lib/notion-import.mjs';
import { commitManualEntry, deleteManualEntry, listManualOptions, readManualEntry } from './lib/manual-entry.mjs';
import {
  commitManualRecord,
  deleteManualRecord,
  listRecordOptions,
  readManualList,
  readManualRecord,
} from './lib/manual-records.mjs';
import { mergeMangaXLinks } from '../src/lib/manga-x-links.ts';
import { commitWorkFiles } from './lib/work-github.mjs';
import { PUBLIC_DATA_FILES, WORK_DATA_FILES, fileNameOf, publicDataBody, workDataKey } from './lib/work-data.mjs';
import {
  WORK_PRIVATE_INDEX_FILES,
  deleteWorkImage,
  listWorkImages,
  saveWorkCallThumb,
  saveWorkImage,
  serveWorkCallThumb,
  serveWorkImageFile,
  workPrivateIndexKey,
} from './lib/work-images.mjs';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

let saveQueue = Promise.resolve();

const WORK_RELOAD_HINT =
  '再読み込みで確認できます。';

/** @param {{ ok?: boolean, skipped?: boolean, reason?: string, error?: string }} github */
export function buildWorkSaveNotice(github) {
  if (github?.ok && !github?.skipped) {
    return `dev にも書きました。${WORK_RELOAD_HINT}`;
  }
  if (github?.skipped) {
    return WORK_RELOAD_HINT;
  }
  const detail = github?.error || '失敗';
  return `GitHub への保存に失敗しました（${detail}）。作業環境の保存は完了しています。${WORK_RELOAD_HINT}`;
}

function createStore(bucket) {
  const cache = new Map();
  const dirty = new Map();
  return {
    dirty,
    async read(file, fallback) {
      const name = fileNameOf(file);
      if (dirty.has(name)) return structuredClone(dirty.get(name));
      if (cache.has(name)) return structuredClone(cache.get(name));
      const object = await bucket.get(workDataKey(name));
      if (!object) return fallback;
      const data = JSON.parse(await object.text());
      cache.set(name, data);
      return structuredClone(data);
    },
    async write(file, data) {
      const name = fileNameOf(file);
      dirty.set(name, data);
      cache.set(name, data);
    },
    async flush() {
      const written = [];
      for (const [name, data] of dirty) {
        const text = `${JSON.stringify(data)}\n`;
        await bucket.put(workDataKey(name), text, { httpMetadata: { contentType: 'application/json; charset=utf-8' } });
        written.push({ name, text });
      }
      dirty.clear();
      return written;
    },
  };
}

async function readPublicFile(bucket, name) {
  const object = await bucket.get(workDataKey(name));
  if (!object) return null;
  return JSON.parse(await object.text());
}

export async function serveWorkPrivateIndex(request, bucket, fileName) {
  if (!bucket || !WORK_PRIVATE_INDEX_FILES.includes(fileName)) return null;
  const object = await bucket.get(workPrivateIndexKey(fileName));
  const body = object ? await object.text() : '{}';
  return new Response(request.method === 'HEAD' ? null : body, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
    },
  });
}

export async function serveWorkData(request, bucket, fileName) {
  if (!bucket || !PUBLIC_DATA_FILES.has(fileName) || !WORK_DATA_FILES.includes(fileName)) return null;
  const files = { [fileName]: await readPublicFile(bucket, fileName) };
  if (files[fileName] == null) return null;
  if (fileName === 'stories.json') files['series.json'] = (await readPublicFile(bucket, 'series.json')) || [];
  let body = publicDataBody(fileName, files);
  if (fileName === 'manga.json') {
    const links = await readPublicFile(bucket, 'manga-x-links.json');
    body = mergeMangaXLinks(body, links);
  }
  if (body == null) return null;
  return new Response(request.method === 'HEAD' ? null : JSON.stringify(body), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
    },
  });
}

async function handle(request, env) {
  const bucket = env.PRIVATE_IMAGES;
  if (!bucket?.get || !bucket?.put) return json({ ok: false, errors: ['作業データの置き場がありません'] }, 503);
  const probe = await bucket.get(workDataKey('manual-additions.json'));
  if (!probe) return json({ ok: false, errors: ['作業データがまだありません。npm run deploy:work のあとで保存できます'] }, 503);

  const store = createStore(bucket);
  useJsonStore(store);
  try {
    const url = new URL(request.url);
    if (request.method === 'GET') {
      const kind = url.searchParams.get('kind') || '';
      const id = url.searchParams.get('id') || '';
      if (url.searchParams.get('list') === '1' && (kind === 'call' || kind === 'preference')) {
        return json(await readManualList(kind, url.searchParams, { dataDir: DATA_DIR }));
      }
      if ((kind === 'story' || kind === 'series') && id) return json(await readManualEntry(kind, id, { dataDir: DATA_DIR }));
      if (kind && kind !== 'story' && kind !== 'series') {
        if (id) return json(await readManualRecord(kind, id, { dataDir: DATA_DIR }));
        return json(await listRecordOptions(kind, { dataDir: DATA_DIR }));
      }
      return json(await listManualOptions({ dataDir: DATA_DIR }));
    }

    if (request.method !== 'POST') return json({ error: 'not found' }, 404);
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ ok: false, errors: ['JSON を読めませんでした'], warnings: [] }, 400);
    }
    const dryRun = Boolean(body?.dryRun);
    const kind = String(body?.kind || '');
    const action = String(body?.action || '');
    let result;
    if (action === 'delete') {
      const id = String(body?.id || '');
      result = kind === 'story' || kind === 'series'
        ? await deleteManualEntry(kind, id, { dryRun, dataDir: DATA_DIR })
        : await deleteManualRecord(kind, id, { dryRun, dataDir: DATA_DIR });
    } else if (kind && kind !== 'story' && kind !== 'series') {
      result = await commitManualRecord(body, { dryRun, dataDir: DATA_DIR });
    } else {
      result = await commitManualEntry(body, { dryRun, dataDir: DATA_DIR });
    }
    if (!result?.ok || dryRun) return json(result, result?.ok ? 200 : 400);

    const written = await store.flush();
    const github = await commitWorkFiles({
      token: env.ADMIN_GITHUB_TOKEN || '',
      repo: env.ADMIN_GITHUB_REPO || 'okoge-log/okoge-log.github.io',
      branch: 'dev',
      files: written.map((file) => ({ path: `src/data/${file.name}`, text: file.text })),
      message: '作業環境の手動編集を保存する。',
    }).catch((error) => ({ ok: false, error: error instanceof Error ? error.message : 'GitHub へ保存できませんでした' }));

    return json({
      ...result,
      workSaved: true,
      github,
      notice: buildWorkSaveNotice(github),
    });
  } finally {
    useJsonStore(null);
  }
}

export function handleWorkManualEntry(request, env) {
  const run = saveQueue.then(() => handle(request, env), () => handle(request, env));
  saveQueue = run.then(() => undefined, () => undefined);
  return run.catch((error) => {
    useJsonStore(null);
    const message = error instanceof Error ? error.message : '保存できませんでした';
    return json({ ok: false, errors: [message], warnings: [] }, 500);
  });
}

async function handleImage(request, env) {
  const bucket = env.PRIVATE_IMAGES;
  if (!bucket?.get || !bucket?.put) return json({ ok: false, errors: ['作業データの置き場がありません'] }, 503);
  const probe = await bucket.get(workDataKey('manual-additions.json'));
  if (!probe) return json({ ok: false, errors: ['作業データがまだありません。npm run deploy:work のあとで保存できます'] }, 503);

  const url = new URL(request.url);
  if (request.method === 'GET') {
    const thumbRel = url.searchParams.get('thumb') || '';
    if (thumbRel) return serveWorkCallThumb(bucket, thumbRel, env.ASSETS, request);
    const fileRel = url.searchParams.get('file') || '';
    if (fileRel) return serveWorkImageFile(bucket, fileRel);
    const kind = url.searchParams.get('kind') || '';
    const id = url.searchParams.get('id') || '';
    return json(await listWorkImages(bucket, kind, id));
  }

  if (request.method !== 'POST') return json({ error: 'not found' }, 404);
  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const body = await request.json().catch(() => null);
    if (!body || body.action !== 'delete') return json({ ok: false, errors: ['削除だけ受け付けます'] }, 400);
    const result = await deleteWorkImage(bucket, body);
    return json(result, result.ok ? 200 : 400);
  }
  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return json({ ok: false, errors: ['ファイルがありません'] }, 400);
  if (file.type && !file.type.startsWith('image/')) return json({ ok: false, errors: ['画像ファイルを選んでください'] }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (['callCharacter', 'character'].includes(String(form.get('kind') || ''))) {
    const result = await saveWorkCallThumb(bucket, {
      bytes,
      no: String(form.get('no') || ''),
      brandId: String(form.get('brandId') || ''),
      currentThumb: String(form.get('thumb') || ''),
      type: file.type,
    });
    return json(result, result.ok ? 200 : 400);
  }
  const result = await saveWorkImage(bucket, {
    kind: String(form.get('kind') || ''),
    id: String(form.get('id') || ''),
    visibility: String(form.get('visibility') || ''),
    bytes,
    type: file.type,
  });
  return json(result, result.ok ? 200 : 400);
}

export function handleWorkManualImage(request, env) {
  const run = saveQueue.then(() => handleImage(request, env), () => handleImage(request, env));
  saveQueue = run.then(() => undefined, () => undefined);
  return run.catch((error) => {
    const message = error instanceof Error ? error.message : '保存できませんでした';
    return json({ ok: false, errors: [message], warnings: [] }, 500);
  });
}
