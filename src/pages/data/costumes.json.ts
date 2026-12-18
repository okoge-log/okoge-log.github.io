import costumesJson from '../../data/costumes.json';
import { isPublished } from '../../lib/normalize';

export const GET = () =>
  new Response(JSON.stringify((costumesJson as unknown[]).filter(isPublished)), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
