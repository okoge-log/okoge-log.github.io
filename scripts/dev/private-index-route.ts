import type { APIRoute } from 'astro';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { WORK_PRIVATE_INDEX_FILES } from '../lib/work-images.mjs';

export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

export const GET: APIRoute = async ({ params }) => {
  if (!import.meta.env.DEV) return json({ error: 'not found' }, 404);
  const name = String(params.name || '');
  if (!WORK_PRIVATE_INDEX_FILES.includes(name)) return json({ error: 'not found' }, 404);
  try {
    const text = await readFile(path.resolve('src/data/private', name), 'utf8');
    return json(text || '{}');
  } catch {
    return json('{}');
  }
};
