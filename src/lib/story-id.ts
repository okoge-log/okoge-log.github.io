/** ストーリー詳細 URL から 12桁のIDを読む。live ページは ?id= も見る */
export function storyIdFromPath(pathname: string, search = ''): string {
  const match = pathname.match(/\/stories\/([0-9a-f]{12})\/?$/);
  if (match) return match[1];
  const query = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search).get('id') || '';
  return /^[0-9a-f]{12}$/.test(query) ? query : '';
}
