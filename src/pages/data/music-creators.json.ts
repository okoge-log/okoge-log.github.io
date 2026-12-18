import json from '../../data/music-creators.json';
import { isPublished } from '../../lib/normalize';

export const GET = () =>
  new Response(JSON.stringify((json as unknown[]).filter(isPublished)), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
