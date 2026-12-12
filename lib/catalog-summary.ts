import { publicCatalog, type Entry } from "./catalog.ts";
import { filterProducts, minimumRating, orderBy, priceRange, ratingLevels } from "./filters.ts";
import { selectedBrand, visibleLabels } from "./labels.ts";

const filters = new Set(["q", "category", "store", "brand", "min", "max", "rating", "sort"]);

/** Aggregate the current request's server-owned entries. Never accept records from the browser. */
export function catalogSummary(entries: readonly Entry[], params: URLSearchParams) {
  const seen = new Set<string>();
  for (const key of params.keys()) {
    if (!filters.has(key) || seen.has(key)) return null;
    seen.add(key);
  }
  if (priceRange(params).invalid || Number.isNaN(minimumRating(params)) ||
      (params.get("sort") && !orderBy(params))) return null;

  const visible = publicCatalog(entries);
  const labels = visibleLabels(visible);
  const brand = params.get("brand")?.trim();
  const category = params.get("category");
  const store = params.get("store");
  if ((brand && !selectedBrand(visible, brand)) ||
      (category && !labels.categories.some(item => item.slug === category)) ||
      (store && !labels.stores.some(item => item.slug === store))) return null;

  const prices = filterProducts(visible, params, "price");
  let minHalalas = Infinity;
  let maxHalalas = 0;
  for (const item of prices) {
    minHalalas = Math.min(minHalalas, item.priceHalalas);
    maxHalalas = Math.max(maxHalalas, item.priceHalalas);
  }

  const brands = new Map<string, number>();
  for (const item of filterProducts(visible, params, "brand")) {
    brands.set(item.brand, (brands.get(item.brand) ?? 0) + 1);
  }
  const rated = filterProducts(visible, params, "rating");
  return {
    count: filterProducts(visible, params).length,
    price: prices.length ? { minHalalas, maxHalalas, count: prices.length } : null,
    brands: Array.from(brands, ([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    ratings: ratingLevels.map(minimum => ({
      minimum, count: rated.filter(item => item.rating >= minimum).length,
    })),
  };
}
