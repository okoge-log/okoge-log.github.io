import storiesJson from '../../data/stories.json';

/** 一覧ページが実行時に取得する静的JSON (dist/data/stories.json)。初期HTML・JSには埋め込まない */
export const GET = () =>
  new Response(JSON.stringify(storiesJson), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
