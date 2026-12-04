/** order に載っている param をその順に並べ、載っていないものは元の順のまま後ろへ送る (安定ソート) */
export function sortByParamOrder<T extends { param: string }>(list: T[], order?: readonly string[]): T[] {
  if (!order) return list;
  const rank = (param: string): number => {
    const i = order.indexOf(param);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  return list.map((x, i) => ({ x, i })).sort((a, b) => rank(a.x.param) - rank(b.x.param) || a.i - b.i).map((e) => e.x);
}
