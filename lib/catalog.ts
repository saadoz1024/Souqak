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

export function publicCatalog(entries: Entry[]): Product[] {
  return entries
    .filter((entry) => entry.published === true && entry.activeStore === true)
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
