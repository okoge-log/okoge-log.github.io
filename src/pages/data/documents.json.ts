import documentsJson from '../../data/documents.json';

export const GET = () =>
  new Response(JSON.stringify(documentsJson), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
