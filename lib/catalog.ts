export type Locale = "ar" | "en";
export type Text = { ar: string; en: string };

export type Product = {
  slug: string;
  name: Text;
  description: Text;
  category: string;
  brand: string;
  priceHalalas: number;
  originalHalalas: number;
  image: string;
  rating: number;
  store: string;
};

export type Entry = Product & { published: boolean; activeStore: boolean };

type Filters = {
  q?: string;
  category?: string;
  minHalalas?: number;
  maxHalalas?: number;
  brand?: string;
  sort?: "price-asc" | "price-desc" | "rating";
};

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const upload = /^\/api\/files\/f-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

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

// One language is enough. The other one is then empty, never a copy.
function isTranslation(value: Text): boolean {
  if (!hasDataFields(value, ["ar", "en"])) return false;
  const written = [value.ar, value.en].filter((text) => text !== "");
  return written.length > 0 && written.every(isText);
}

/** What a page shows: the name in its own language, or the one there is. Never store the answer. */
export function inLanguage(text: Text, language: keyof Text): string {
  return text[language] || text[language === "ar" ? "en" : "ar"];
}

export function isProduct(entry: Product): boolean {
  return hasDataFields(entry, [
    "slug", "name", "description", "category",
    "brand", "priceHalalas", "originalHalalas", "image", "rating", "store",
  ]) &&
    typeof entry.slug === "string" && slug.test(entry.slug) &&
    typeof entry.category === "string" && slug.test(entry.category) &&
    isTranslation(entry.name) && isTranslation(entry.description) &&
    isText(entry.brand) && isText(entry.store) &&
    Number.isSafeInteger(entry.priceHalalas) && entry.priceHalalas >= 0 &&
    Number.isSafeInteger(entry.originalHalalas) && entry.originalHalalas >= 0 &&
    Number.isFinite(entry.rating) && entry.rating >= 0 && entry.rating <= 5 &&
    // The first picture that the store uploaded, or the drawing of a sample product.
    typeof entry.image === "string" && (upload.test(entry.image) || entry.image === `/design/${entry.slug}.webp`);
}

function isPublicEntry(entry: Entry): boolean {
  return hasDataFields(entry, ["published", "activeStore"]) &&
    entry.published === true && entry.activeStore === true && isProduct(entry);
}

/** Project server-owned entries before searching, counting, resolving detail or sending props. */
export function publicCatalog(entries: readonly Entry[]): Product[] {
  const visible = entries.filter(isPublicEntry);
  // Hidden rows cannot suppress public results. Two visible matches make a detail link ambiguous.
  const counts = new Map<string, number>();
  for (const { slug } of visible) counts.set(slug, (counts.get(slug) ?? 0) + 1);
  return visible
    .filter((entry) => counts.get(entry.slug) === 1)
    .map((entry) => ({
      slug: entry.slug,
      name: { ar: entry.name.ar, en: entry.name.en },
      description: { ar: entry.description.ar, en: entry.description.en },
      category: entry.category,
      brand: entry.brand,
      priceHalalas: entry.priceHalalas,
      originalHalalas: entry.originalHalalas,
      image: entry.image,
      rating: entry.rating,
      store: entry.store,
    }));
}

function normalize(value: string): string {
  // Decompose Arabic presentation forms and hamza variants before removing marks.
  return value.normalize("NFKD")
    .toLowerCase()
    .replace(/[\p{M}ـ]/gu, "")
    .replace(/ٱ/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim();
}

function validateBounds(min?: number, max?: number): void {
  for (const bound of [min, max]) {
    if (bound !== undefined && (!Number.isSafeInteger(bound) || bound < 0)) {
      throw new RangeError("Prices must be nonnegative safe integers in halalas.");
    }
  }
  if (min !== undefined && max !== undefined && min > max) {
    throw new RangeError("Minimum price exceeds maximum price.");
  }
}

export function searchProducts(products: Product[], filters: Filters): Product[] {
  const { category, minHalalas, maxHalalas, sort } = filters;
  validateBounds(minHalalas, maxHalalas);
  const query = normalize(filters.q ?? "");
  const brand = normalize(filters.brand ?? "");

  const results = products.filter((product) => {
    if (category !== undefined && product.category !== category) return false;
    if (minHalalas !== undefined && product.priceHalalas < minHalalas) return false;
    if (maxHalalas !== undefined && product.priceHalalas > maxHalalas) return false;
    if (brand && normalize(product.brand) !== brand) return false;
    if (!query) return true;

    const { name, description } = product;
    return [name.ar, name.en, description.ar, description.en, product.brand]
      .some((field) => normalize(field).includes(query));
  });

  switch (sort) {
    case "price-asc":
      return results.sort((a, b) => a.priceHalalas - b.priceHalalas);
    case "price-desc":
      return results.sort((a, b) => b.priceHalalas - a.priceHalalas);
    case "rating":
      return results.sort((a, b) => b.rating - a.rating);
    default:
      return results;
  }
}
