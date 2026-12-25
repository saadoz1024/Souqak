// The home page (W001): what staff published for it (lib/server/content.ts), and where each part leads.
import type { Product } from "./catalog.ts";
import type { Words } from "./help.ts";

export type HomeProduct = Pick<Product, "slug" | "name" | "priceHalalas" | "originalHalalas" | "image" | "rating"> & { soldOut?: boolean };
export type HomeStore = Readonly<{
  handle: string; name: Words; description: Words | null; logoFileId: string | null; coverFileId: string | null;
  rating: number | null; productCount: number;
}>;
export type HomeItem = Readonly<{
  id: string; eyebrow: Words | null; title: Words; text: Words | null; button: Words | null; pictureFileId: string | null;
  target: Readonly<{ kind: "category" | "product" | "store"; id: string }> | null;
  products: readonly HomeProduct[]; endsAt: string | null; store: HomeStore | null;
}>;
export type HomeSlot = "hero" | "categories" | "pictures" | "stores" | "today" | "feature" | "tiles" | "month" | "exclusive" | "more";
export type HomeSlots = Readonly<Partial<Record<HomeSlot, readonly HomeItem[]>>>;

export function targetHref(target: HomeItem["target"]): string | null {
  if (!target) return null;
  const id = encodeURIComponent(target.id);
  return { product: `/product/${id}`, store: `/stores/${id}`, category: `/search?category=${id}` }[target.kind];
}

const listWords = ["q", "category", "brand", "store", "stars", "rating", "min", "max", "discount", "sort", "page"];
/** The home page used to be the product and the product list too. Where an old link leads now, or null for the home page. */
export function oldHomeLink(params: URLSearchParams): string | null {
  const product = params.get("product");
  if (product) return `/product/${encodeURIComponent(product)}`;
  return listWords.some(word => params.get(word)) ? `/search?${params}` : null;
}

/** Days, hours, minutes and seconds with two digits each, or null when the time is over. */
export function timeLeft(endsAt: string, now: number): [string, string, string, string] | null {
  const left = Math.floor((Date.parse(endsAt) - now) / 1000);
  if (!(left > 0)) return null;
  const two = (value: number) => String(value).padStart(2, "0");
  return [two(Math.floor(left / 86400)), two(Math.floor(left / 3600) % 24), two(Math.floor(left / 60) % 60), two(left % 60)];
}

/** Rows of products that staff published, in the order of the page. */
export const shelves = (slots: HomeSlots): readonly HomeItem[] =>
  (["today", "month", "exclusive", "more"] as const).flatMap(slot => slots[slot] ?? []).filter(item => item.products.length > 0);

/** So many of our own products stand on the page while staff have published none. */
export const firstProducts = 8;

/** Departments with a picture of ours. Their files are public/design/{name}.webp. */
export const drawnCategories: readonly string[] = ["snacks", "dairy", "frozen", "produce", "electronics", "baby", "home"];
