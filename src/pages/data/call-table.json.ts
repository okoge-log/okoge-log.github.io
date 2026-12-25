import callTableJson from '../../data/call-table.json';

export const GET = () =>
  new Response(JSON.stringify(callTableJson), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
