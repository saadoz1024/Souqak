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
/** The home page and the search page share one address. Any parameter but a product means search. */
export function showsSearch(query: Pick<URLSearchParams, "size" | "has">) {
  return query.size > 0 && !query.has("product");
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

export const discountLimits = ["15", "25", "50", "65", "75"] as const;
export type Discount = "" | "any" | (typeof discountLimits)[number];

export function selectedDiscount(params: URLSearchParams): Discount | null {
  const value = params.get("discount") ?? "";
  if (value === "" || value === "any") return value;
  return discountLimits.find((limit) => value === limit) ?? null;
}

export function hasOnlyDiscountChange(from: URL, to: URL) {
  if (
    from.origin !== to.origin ||
    from.pathname !== to.pathname ||
    from.hash !== to.hash ||
    from.searchParams.has("product") ||
    to.searchParams.has("product") ||
    from.searchParams.get("discount") === to.searchParams.get("discount")
  ) {
    return false;
  }

  const remaining = [from, to].map(({ searchParams }) => {
    const params = new URLSearchParams(searchParams);
    // A discount change resets results to the first page.
    if (!to.searchParams.has("page")) params.delete("page");
    params.delete("discount");
    // This marker keeps the results screen open with an otherwise empty query.
    params.delete("shop", "1");
    params.sort();
    return params.toString();
  });
  return remaining[0] === remaining[1];
}

export function matchesDiscount(
  { priceHalalas, originalHalalas }: Product,
  discount: Discount,
) {
  if (!discount) return true;
  if (
    !Number.isSafeInteger(priceHalalas) ||
    !Number.isSafeInteger(originalHalalas) ||
    priceHalalas < 0 ||
    originalHalalas <= priceHalalas
  ) {
    return false;
  }
  if (discount === "any") return true;

  // Cross-multiply with integers so a single halala can decide a boundary.
  const original = BigInt(originalHalalas);
  return (original - BigInt(priceHalalas)) * 100n <= original * BigInt(discount);
}

// The caller supplies only the public projection. Each facet can show
// alternatives without losing restrictions applied by the other filters.
export function filterProducts(
  products: Product[],
  params: URLSearchParams,
  exclude?: "price" | "brand" | "rating" | "discount",
) {
  const { min, max, invalid } = priceRange(params);
  if (invalid && exclude !== "price")
    throw new RangeError("Invalid price range");
  const rating = exclude === "rating" ? 0 : minimumRating(params);
  const discount = exclude === "discount" ? "" : selectedDiscount(params);
  if (Number.isNaN(rating) || discount === null) return [];
  const store = params.get("store");
  return searchProducts(
    products.filter(
      (p) =>
        (!store || p.store === store) &&
        p.rating >= rating &&
        matchesDiscount(p, discount),
    ),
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
