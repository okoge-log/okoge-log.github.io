import unitsJson from '../../data/units.json';

export const GET = () =>
  new Response(JSON.stringify(unitsJson), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
