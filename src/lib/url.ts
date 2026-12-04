/** サイト内パスに base (BASE_URL) を付与する。`withBase('/blog/')` -> `/blog/` or `/repo/blog/` */
export function withBase(path: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/+$/, '');
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalized}`;
}

export function isActivePath(current: string, href: string): boolean {
  const strip = (p: string) => p.replace(/\/+$/, '') || '/';
  const cur = strip(current);
  const target = strip(withBase(href));
  const root = strip(withBase('/'));
  if (target === root) return cur === root;
  return cur === target || cur.startsWith(`${target}/`);
}

export function isAnyActivePath(current: string, hrefs: readonly string[]): boolean {
  return hrefs.some((href) => isActivePath(current, href));
}
