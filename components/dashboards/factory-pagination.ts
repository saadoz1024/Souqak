export const requestPageSizes = [4, 10] as const;

export function factoryRequestPage<T>(rows: readonly T[], params: Pick<URLSearchParams, "get">) {
  const [defaultSize, largerSize] = requestPageSizes;
  const size = params.get("pageSize") === String(largerSize) ? largerSize : defaultSize;
  const total = rows.length;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const raw = params.get("page") ?? "";
  const page = /^[0-9]+$/.test(raw) ? Math.max(1, Math.min(Number(raw), pageCount)) : 1;
  const start = (page - 1) * size;
  const last = Math.min(start + size, total);
  return {
    items: rows.slice(start, last),
    page, pageCount, size, total, last,
    first: total === 0 ? 0 : start + 1,
  };
}
