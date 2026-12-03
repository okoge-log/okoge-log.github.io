import costumesJson from '../../data/costumes.json';

export const GET = () =>
  new Response(JSON.stringify(costumesJson), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
