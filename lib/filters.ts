import { searchProducts, type Product } from "./catalog.ts";

function bounds(value: string | null) {
  if (!value) return undefined;
  const normalized = value
    .trim()
    .replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) % 16))
    .replace("٫", ".");
  // A pasted thousands separator must repeat consistently in groups of three.
  if (
    !/^(?:[0-9]+|[0-9]{1,3}([,٬])[0-9]{3}(?:\1[0-9]{3})*)(?:\.[0-9]{1,2})?$/.test(
      normalized,
    )
  )
    return NaN;
  const [whole, decimal = ""] = normalized.replace(/[,٬]/g, "").split(".");
  const n = Number(whole + decimal.padEnd(2, "0"));
  return Number.isSafeInteger(n) ? n : NaN;
}
export function priceRange(query: URLSearchParams) {
  const min = bounds(query.get("min")),
    max = bounds(query.get("max"));
  const format = Number.isNaN(min) || Number.isNaN(max);
  const reversed = min !== undefined && max !== undefined && min > max;
  return { min, max, format, reversed, invalid: format || reversed };
}
export function orderBy(query: URLSearchParams) {
  const order = query.get("sort");
  return order === "price-asc" || order === "price-desc" || order === "rating"
    ? order
    : undefined;
}

export const ratingLevels = [4.9, 4.8, 4.7, 4.6, 4.5];

export function minimumRating(params: URLSearchParams) {
  const value = params.get("rating");
  if (!value) return 0;
  return ratingLevels.find((level) => String(level) === value) ?? NaN;
}

// The caller supplies only the public projection. Each facet can show
// alternatives without losing restrictions applied by the other filters.
export function filterProducts(
  products: Product[],
  params: URLSearchParams,
  exclude?: "price" | "brand" | "rating",
) {
  const { min, max, invalid } = priceRange(params);
  if (invalid && exclude !== "price")
    throw new RangeError("Invalid price range");
  const rating = exclude === "rating" ? 0 : minimumRating(params);
  if (Number.isNaN(rating)) return [];
  const store = params.get("store");
  return searchProducts(
    products.filter((p) => (!store || p.store === store) && p.rating >= rating),
    {
      minHalalas: exclude === "price" ? undefined : min,
      maxHalalas: exclude === "price" ? undefined : max,
      brand: exclude === "brand" ? undefined : params.get("brand") || undefined,
      category: params.get("category") || undefined,
      q: params.get("q") || undefined,
      sort: orderBy(params),
    },
  );
}
