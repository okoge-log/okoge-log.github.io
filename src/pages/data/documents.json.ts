import documentsJson from '../../data/documents.json';
import { isPublished } from '../../lib/normalize';

export const GET = () =>
  new Response(JSON.stringify((documentsJson as unknown[]).filter(isPublished)), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
