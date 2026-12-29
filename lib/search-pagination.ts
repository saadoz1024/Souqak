const pageSize = 18;

/** Slice the ordered, complete public result set after filters and sort. */
export function paginateResults<T>(items: readonly T[], asked: string) {
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const page = /^[1-9]\d{0,5}$/.test(asked) ? Math.min(Number(asked), pages) : 1;
  return { page, pages, items: items.slice((page - 1) * pageSize, page * pageSize) };
}

export function pageNumbers(page: number, pages: number) {
  const shown = Array.from({ length: pages }, (_, i) => i + 1)
    .filter(n => n === 1 || n === pages || Math.abs(n - page) <= 1);
  return shown.flatMap((n, i) => i && n - shown[i - 1]! > 1 ? [0, n] : [n]);
}

export function resultPageHref(params: URLSearchParams, page: number) {
  const next = new URLSearchParams(params);
  if (page === 1) next.delete("page");
  else next.set("page", String(page));
  return "?" + (next.toString() || "shop=1");
}
