import type { APIRoute } from 'astro';

// astro.config が command === 'dev' のときだけ /api/manual-entry として登録する。
// 静的ビルドには載せない。
export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

export const GET: APIRoute = async ({ request }) => {
  if (!import.meta.env.DEV) return json({ error: 'not found' }, 404);
  const url = new URL(request.url);
  const kind = url.searchParams.get('kind') || '';
  const id = url.searchParams.get('id') || '';
  if (url.searchParams.get('list') === '1' && (kind === 'call' || kind === 'preference')) {
    const { readManualList } = await import('../lib/manual-records.mjs');
    return json(await readManualList(kind, url.searchParams));
  }
  if ((kind === 'story' || kind === 'series') && id) {
    const { readManualEntry } = await import('../lib/manual-entry.mjs');
    return json(await readManualEntry(kind, id));
  }
  if (kind && kind !== 'story' && kind !== 'series') {
    const { listRecordOptions, readManualRecord } = await import('../lib/manual-records.mjs');
    if (id) return json(await readManualRecord(kind, id));
    return json(await listRecordOptions(kind));
  }
  const { listManualOptions } = await import('../lib/manual-entry.mjs');
  return json(await listManualOptions());
};

export const POST: APIRoute = async ({ request }) => {
  if (!import.meta.env.DEV) return json({ error: 'not found' }, 404);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, errors: ['JSON を読めませんでした'], warnings: [] }, 400);
  }
  const dryRun = Boolean(body && typeof body === 'object' && 'dryRun' in body && body.dryRun);
  const kind = body && typeof body === 'object' && 'kind' in body ? String(body.kind) : '';
  const action = body && typeof body === 'object' && 'action' in body ? String(body.action) : '';
  if (action === 'delete') {
    const id = body && typeof body === 'object' && 'id' in body ? String(body.id) : '';
    if (kind === 'story' || kind === 'series') {
      const { deleteManualEntry } = await import('../lib/manual-entry.mjs');
      const result = await deleteManualEntry(kind, id, { dryRun });
      return json(result, result.ok ? 200 : 400);
    }
    const { deleteManualRecord } = await import('../lib/manual-records.mjs');
    const result = await deleteManualRecord(kind, id, { dryRun });
    return json(result, result.ok ? 200 : 400);
  }
  if (kind && kind !== 'story' && kind !== 'series') {
    const { commitManualRecord } = await import('../lib/manual-records.mjs');
    const result = await commitManualRecord(body, { dryRun });
    return json(result, result.ok ? 200 : 400);
  }
  const { commitManualEntry } = await import('../lib/manual-entry.mjs');
  const result = await commitManualEntry(body, { dryRun });
  return json(result, result.ok ? 200 : 400);
};
