import type { Product } from "./catalog.ts";
import { discountLimits, filterProducts, matchesDiscount, priceRange } from "./filters.ts";

export const pageSize = 18;

/** Prices in halalas. The three choices of the approved page, in riyals. */
export const priceChoices = [
  { min: "", max: "499.99" },
  { min: "500", max: "2500" },
  { min: "2500.01", max: "" },
] as const;

type Group = "price" | "brand" | "stars" | "discount";
export type SearchResults = ReturnType<typeof searchResults>;

const starsOf = (product: Product) => Math.floor(product.rating);

/** One page of results, and for each filter the number behind every choice under the other filters. */
export function searchResults(products: Product[], params: URLSearchParams) {
  const range = priceRange(params);
  const brands = new Set(params.getAll("brand").filter(Boolean));
  const stars = new Set(params.getAll("stars").filter(value => /^[1-5]$/.test(value)).map(Number));
  const base = new URLSearchParams(params);
  // Several brands may be chosen here, and filterProducts knows only one.
  base.delete("brand");
  // A price that cannot be read is reported beside its field, and must not break the page.
  if (range.invalid) for (const name of ["min", "max"]) base.delete(name);

  function matching(without?: Group) {
    const query = new URLSearchParams(base);
    if (without === "price") for (const name of ["min", "max"]) query.delete(name);
    if (without === "discount") query.delete("discount");
    return filterProducts(products, query).filter(product =>
      (without === "brand" || !brands.size || brands.has(product.brand)) &&
      (without === "stars" || !stars.size || stars.has(starsOf(product))));
  }

  const found = matching();
  const pages = Math.max(1, Math.ceil(found.length / pageSize));
  const asked = params.get("page") ?? "";
  const page = /^[1-9]\d{0,5}$/.test(asked) ? Math.min(Number(asked), pages) : 1;

  // A chosen brand stays in the list to be unticked. A name that no product has does not enter it.
  const names = new Map<string, number>(products.filter(({ brand }) => brands.has(brand)).map(({ brand }) => [brand, 0]));
  for (const { brand } of matching("brand")) names.set(brand, (names.get(brand) ?? 0) + 1);
  const rated = matching("stars");
  const offered = matching("discount");
  const prices = matching("price").map(product => product.priceHalalas);

  const only = new URLSearchParams();
  for (const name of ["q", "category", "store"]) if (params.get(name)) only.set(name, params.get(name)!);

  return {
    items: found.slice((page - 1) * pageSize, page * pageSize),
    total: found.length,
    page,
    pages,
    /** Nothing fits the words themselves, whatever the filters say. */
    nothing: filterProducts(products, only).length === 0,
    badPrice: range.format ? "format" as const : range.reversed ? "reversed" as const : undefined,
    prices,
    priceCounts: priceChoices.map(choice => {
      const { min = 0, max = Infinity } = priceRange(new URLSearchParams(choice));
      return prices.filter(price => price >= min && price <= max).length;
    }),
    brands: [...names].map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "en")),
    stars: [5, 4, 3, 2, 1].map(level => ({ level, count: rated.filter(p => starsOf(p) === level).length })),
    discounts: discountLimits.map(limit => ({ limit, count: offered.filter(p => matchesDiscount(p, limit)).length })),
  };
}

/** The page numbers to draw: first, last and the neighbours. 0 stands for the dots. */
export function pageNumbers(page: number, pages: number) {
  const shown = Array.from({ length: pages }, (_, i) => i + 1)
    .filter(n => n === 1 || n === pages || Math.abs(n - page) <= 1);
  return shown.flatMap((n, i) => i && n - shown[i - 1]! > 1 ? [0, n] : [n]);
}
