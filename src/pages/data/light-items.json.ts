import lightItemsJson from '../../data/light-items.json';
import { isPublished } from '../../lib/normalize';

export const GET = () =>
  new Response(JSON.stringify((lightItemsJson as unknown[]).filter(isPublished)), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
