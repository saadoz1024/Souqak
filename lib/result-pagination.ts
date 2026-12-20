const pageSize = 12;

export function resultPage<T>(items: readonly T[], params: URLSearchParams) {
  const pages = params.getAll("page");
  const raw = pages.length === 1 ? pages[0] : "";
  const requested = /^[1-9][0-9]*$/.test(raw) ? Number(raw) : 1;
  const total = items.length;
  const pageCount = Math.ceil(total / pageSize);
  const page = Number.isSafeInteger(requested)
    ? Math.min(requested, Math.max(1, pageCount))
    : 1;
  const start = (page - 1) * pageSize;
  const last = Math.min(start + pageSize, total);

  return {
    page,
    pageCount,
    first: total ? start + 1 : 0,
    last,
    total,
    items: items.slice(start, last),
  };
}

export function resultPageHref(params: URLSearchParams, page: number) {
  const next = new URLSearchParams(params);
  next.delete("page");
  if (page > 1) next.set("page", String(page));
  return "?" + (next.toString() || "shop=1");
}
