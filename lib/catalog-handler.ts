import { publicCatalog, searchProducts, type Entry, type Text } from "./catalog.ts";

export type CatalogEntry = Entry;

type CatalogFilters = Pick<
  Parameters<typeof searchProducts>[1],
  "q" | "category" | "minHalalas" | "maxHalalas"
>;

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// The synthetic catalog reserves this flat directory for public raster assets.
const localImage = /^\/images\/[a-zA-Z0-9_-]+\.(?:png|jpe?g|webp|avif|gif)$/;

// Only read stored values. Inherited properties and getters cannot authorize a listing.
function hasDataFields(value: unknown, keys: readonly string[]): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return keys.every((key) => {
    const field = Object.getOwnPropertyDescriptor(value, key);
    return field !== undefined && Object.hasOwn(field, "value");
  });
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && !/[\p{Cc}\uFFFD]/u.test(value);
}

function isTranslation(value: Text): boolean {
  return hasDataFields(value, ["ar", "en"]) && isText(value.ar) && isText(value.en);
}

function isValidEntry(entry: CatalogEntry): boolean {
  return hasDataFields(entry, [
    "published", "activeStore", "slug", "name", "description", "category",
    "brand", "priceHalalas", "originalHalalas", "image", "rating", "store",
  ]) &&
    entry.published === true && entry.activeStore === true &&
    typeof entry.slug === "string" && slug.test(entry.slug) &&
    typeof entry.category === "string" && slug.test(entry.category) &&
    isTranslation(entry.name) && isTranslation(entry.description) &&
    isText(entry.brand) && isText(entry.store) &&
    Number.isSafeInteger(entry.priceHalalas) && entry.priceHalalas >= 0 &&
    Number.isSafeInteger(entry.originalHalalas) && entry.originalHalalas >= 0 &&
    Number.isFinite(entry.rating) && entry.rating >= 0 && entry.rating <= 5 &&
    typeof entry.image === "string" && localImage.test(entry.image);
}

function parseFilters(url: URL): CatalogFilters | null {
  // URLSearchParams tolerates broken percent escapes and silently drops empty parts.
  if (/%(?![0-9a-f]{2})|^\?&|&&|&$/i.test(url.search)) return null;
  const filters: CatalogFilters = {};
  for (const [key, value] of url.searchParams) {
    if (Object.hasOwn(filters, key)) return null;
    switch (key) {
      case "q":
        if (!isText(value) || !/[\p{L}\p{N}]/u.test(value.replace(/ـ/g, ""))) return null;
        filters.q = value;
        break;
      case "category":
        if (!slug.test(value)) return null;
        filters.category = value;
        break;
      case "minHalalas":
      case "maxHalalas":
        if (!/^(?:0|[1-9][0-9]*)$/.test(value)) return null;
        filters[key] = Number(value);
        if (!Number.isSafeInteger(filters[key])) return null;
        break;
      default:
        return null;
    }
  }
  const { minHalalas, maxHalalas } = filters;
  if (minHalalas !== undefined && maxHalalas !== undefined && minHalalas > maxHalalas) return null;
  return filters;
}

function notFound(): Response {
  return Response.json({ error: "Not found" }, { status: 404 });
}

function invalidFilters(): Response {
  return Response.json({ error: "Invalid catalog filters" }, { status: 400 });
}

export function handleCatalog(request: Request, entries: readonly CatalogEntry[]): Response {
  if (request.method !== "GET") {
    return new Response(null, { status: 405, headers: { Allow: "GET" } });
  }

  const url = new URL(request.url);
  const detail = url.pathname.startsWith("/catalog/") ? url.pathname.slice("/catalog/".length) : "";
  if (url.pathname !== "/catalog" && !slug.test(detail)) return notFound();
  if (detail && url.search) return invalidFilters();
  const filters = parseFilters(url);
  if (!filters) return invalidFilters();

  const published = publicCatalog(entries.filter(isValidEntry));
  // A slug must resolve to the same product even after filtering by text or price.
  const counts = new Map<string, number>();
  for (const { slug } of published) counts.set(slug, (counts.get(slug) ?? 0) + 1);
  const visible = published.filter(item => counts.get(item.slug) === 1);
  if (detail) {
    const product = visible.find((item) => item.slug === detail);
    return product ? Response.json({ product }) : notFound();
  }

  const products = searchProducts(visible, filters);
  return Response.json({ products, count: products.length });
}
