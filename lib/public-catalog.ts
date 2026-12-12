import { publicCatalog, type Entry } from "./catalog.ts";
import { filterProducts, priceRange } from "./filters.ts";

export function queryCatalog(entries: Entry[], params: URLSearchParams) {
  const visible = publicCatalog(entries);
  const slug = params.get("product");
  if (slug !== null && priceRange(params).invalid)
    throw new RangeError("Invalid price range");
  const items =
    slug !== null
      ? visible.filter((p) => p.slug === slug)
      : filterProducts(visible, params);
  return { items, count: items.length };
}
