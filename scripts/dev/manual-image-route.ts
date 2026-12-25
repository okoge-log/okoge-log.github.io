import type { APIRoute } from 'astro';

// astro.config が command === 'dev' のときだけ登録する。静的ビルドには載せない。
export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

const typeOf = (file: string) => {
  if (file.endsWith('.png')) return 'image/png';
  if (file.endsWith('.jpg') || file.endsWith('.jpeg')) return 'image/jpeg';
  if (file.endsWith('.gif')) return 'image/gif';
  return 'image/webp';
};

export const GET: APIRoute = async ({ request, url }) => {
  if (!import.meta.env.DEV) return json({ error: 'not found' }, 404);
  const { listManualImages, localImageFile } = await import('../lib/manual-images.mjs');
  const { localCallThumb } = await import('../lib/call-thumb.mjs');
  const thumbRel = url.searchParams.get('thumb') || '';
  if (thumbRel) {
    const file = await localCallThumb(thumbRel);
    if (!file) return json({ error: 'not found' }, 404);
    const { readFile } = await import('node:fs/promises');
    const bytes = await readFile(file);
    return new Response(bytes, {
      headers: { 'content-type': 'image/webp', 'cache-control': 'private, max-age=0' },
    });
  }
  const fileRel = url.searchParams.get('file') || '';
  if (fileRel) {
    const file = await localImageFile(fileRel);
    if (!file) return json({ error: 'not found' }, 404);
    const { readFile } = await import('node:fs/promises');
    const bytes = await readFile(file);
    return new Response(bytes, {
      headers: { 'content-type': typeOf(file), 'cache-control': 'private, max-age=0' },
    });
  }
  const kind = url.searchParams.get('kind') || '';
  const id = url.searchParams.get('id') || '';
  const remoteBase = (import.meta.env.PUBLIC_R2_BASE_URL || '').trim();
  return json(await listManualImages(kind, id, { remoteBase }));
};

export const POST: APIRoute = async ({ request }) => {
  if (!import.meta.env.DEV) return json({ error: 'not found' }, 404);
  const contentType = request.headers.get('content-type') || '';
  const { deleteManualImage, saveManualImage } = await import('../lib/manual-images.mjs');
  const { saveCallThumb } = await import('../lib/call-thumb.mjs');
  if (contentType.includes('application/json')) {
    const body = await request.json().catch(() => null);
    if (!body || body.action !== 'delete') return json({ ok: false, errors: ['削除だけ受け付けます'] }, 400);
    const result = await deleteManualImage(body);
    return json(result, result.ok ? 200 : 400);
  }
  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return json({ ok: false, errors: ['ファイルがありません'] }, 400);
  if (file.type && !file.type.startsWith('image/')) return json({ ok: false, errors: ['画像ファイルを選んでください'] }, 400);
  if (['callCharacter', 'character'].includes(String(form.get('kind') || ''))) {
    const result = await saveCallThumb({
      bytes: Buffer.from(await file.arrayBuffer()),
      no: String(form.get('no') || ''),
      brandId: String(form.get('brandId') || ''),
      currentThumb: String(form.get('thumb') || ''),
    });
    return json(result, result.ok ? 200 : 400);
  }
  const remoteBase = (import.meta.env.PUBLIC_R2_BASE_URL || '').trim();
  const result = await saveManualImage({
    kind: String(form.get('kind') || ''),
    id: String(form.get('id') || ''),
    visibility: String(form.get('visibility') || ''),
    bytes: Buffer.from(await file.arrayBuffer()),
    remoteBase,
  });
  return json(result, result.ok ? 200 : 400);
};
