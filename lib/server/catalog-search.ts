// The public search of W031 and the products a guest's basket asks for. Server only.
// The filtering, the numbers and the pages are one database query: souqak.search_catalog.
import type { Product } from "../catalog.ts";
import { catalogEntries } from "../database-contract.ts";
import { discountLimits, minimumRating, orderBy, priceRange, selectedDiscount } from "../filters.ts";
import { visibleLabels } from "../labels.ts";
import { shownLogo } from "../product-picture.ts";
import type { Query } from "./db.ts";
import { answer, failed, refuse as refuseRequest, stop } from "./route.ts";

/** What a list shows beside a product, all from souqak.public_labels. */
export type Marks = {
  /** No choice of the product can be bought now, or its stock was never entered. */
  soldOut: boolean;
  /** A size or a colour has to be chosen first, so it cannot go into the basket from a list. */
  hasOptions: boolean;
  /** How many people rated it. With 0 the stars come from nobody: do not show them. */
  ratings: number;
  /** Souqak approved the store's application. */
  storeVerified: boolean;
  /** Null without a logo, and while the pages of the stores are closed. */
  storeLogo: string | null;
};

/** The store is `storeId`, and people read `storeAr` or `storeEn`: never null, and both alike when the store has one
 * name. `store` is the old word on the product, only for pages that do not use the id yet. */
export type PublicProduct = Product & Marks & { storeId: string; storeAr: string; storeEn: string };

/** The database answers the id of the logo's file, a page gets its address. */
export const withLogo = <T extends { logoFileId: string | null }>({ logoFileId, ...item }: T) =>
  ({ ...item, storeLogo: shownLogo(logoFileId) });

export type CatalogSearch = {
  items: PublicProduct[];
  /** The chosen store and its name. Null when none is chosen or the choice fits no single store. */
  store: { id: string; ar: string; en: string } | null;
  total: number;
  page: number;
  pages: number;
  /** Nothing fits the words, category and store, whatever the filters say. */
  nothing: boolean;
  badPrice?: "format" | "reversed";
  /** The picture of the prices, as priceDistribution of the matching prices. */
  priceSteps: { from: number; count: number }[];
  priceCounts: number[];
  brands: { name: string; count: number }[];
  stars: { level: number; count: number }[];
  discounts: { limit: (typeof discountLimits)[number]; count: number }[];
  specs: { attribute: string; ar: string; en: string; values: { value: string; ar: string; en: string; count: number }[] }[];
  categories: ReturnType<typeof visibleLabels>["categories"];
};

// The database takes no NUL, and no address needs a control character.
const clean = (value: string) => value.replace(/\p{Cc}/gu, " ").slice(0, 200);

function question(params: URLSearchParams) {
  const get = (name: string) => clean(params.get(name) ?? "");
  const range = priceRange(params);
  const rating = minimumRating(params);
  const discount = selectedDiscount(params);
  const page = get("page");
  return {
    range,
    wanted: {
      q: get("q"),
      category: get("category") || null,
      store: get("store") || null,
      brands: params.getAll("brand").filter(Boolean).slice(0, 100).map(clean),
      stars: params.getAll("stars").filter(value => /^[1-5]$/.test(value)).slice(0, 5),
      rating: Number.isNaN(rating) ? 0 : rating,
      discount: discount ?? "",
      // A rating or discount that is not one of the choices finds nothing, as on the page today.
      never: Number.isNaN(rating) || discount === null,
      // A price that cannot be read is reported beside its field and filters nothing.
      min: range.invalid ? null : range.min ?? null,
      max: range.invalid ? null : range.max ?? null,
      sort: orderBy(params) ?? "",
      page: /^[1-9]\d{0,5}$/.test(page) ? Number(page) : 1,
      specs: params.getAll("spec").slice(0, 50).flatMap(value => {
        const found = /^([a-z0-9-]{1,80}):([a-z0-9-]{1,80})$/.exec(value);
        return found ? [[found[1], found[2]]] : [];
      }),
    },
  };
}

/** `guest` comes from lib/server/request.ts. It throws when the database cannot answer: a failed
 * search must not look like an empty one. */
export async function searchCatalog(guest: Query, params: URLSearchParams): Promise<CatalogSearch> {
  const { range, wanted } = question(params);
  const { rows } = await guest("SELECT souqak.search_catalog($1::jsonb) AS answer", [JSON.stringify(wanted)]);
  const found = rows[0]!.answer as Omit<CatalogSearch, "items" | "categories" | "badPrice">
    & { items: (Omit<PublicProduct, "storeLogo"> & { logoFileId: string | null })[]; categories: string[] };
  found.brands.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "en"));
  return {
    ...found,
    items: found.items.map(withLogo),
    ...(range.invalid && { badPrice: range.format ? "format" as const : "reversed" as const }),
    categories: visibleLabels(found.categories.map(category => ({ category, store: "" }) as Product)).categories,
  };
}

const slugs = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The products for sale among 1 to 100 addresses. The others are left out. */
export async function publicProducts(guest: Query, wanted: readonly string[]): Promise<PublicProduct[]> {
  const { rows } = await guest(`SELECT slug, name_ar, name_en, description_ar, description_en, category, brand,
      price_halalas::text, original_halalas::text, rating::text, image, store_label, store_id, store_ar, store_en, sold_out,
      has_options, ratings, verified, logo_id
    FROM souqak.public_catalog JOIN souqak.public_labels($1::text[]) USING (slug) ORDER BY slug COLLATE "C"`, [wanted]);
  return rows.flatMap(({ store_id, store_ar, store_en, sold_out, has_options, ratings, verified, logo_id, ...row }) =>
    catalogEntries([row]).map(({ published: _published, activeStore: _active, ...product }) =>
      ({ ...product, storeId: store_id as string, storeAr: store_ar as string, storeEn: store_en as string,
        soldOut: sold_out as boolean, hasOptions: has_options as boolean, ratings: ratings as number,
        storeVerified: verified as boolean, storeLogo: shownLogo(logo_id as string | null) })));
}

/** GET ?slug=a&slug=b answers { result: PublicProduct[] }. An error is never an empty list, or a browser
 * would forget its basket. */
export function createPublicProducts(guest: Query, origin: string) {
  return async function products(request: Request): Promise<Response> {
    const stopped = stop(request, origin, ["GET"]);
    if (stopped) return stopped;
    try {
      const asked = new URL(request.url).searchParams.getAll("slug");
      if (asked.length < 1 || asked.length > 100 || !asked.every(slug => slug.length <= 200 && slugs.test(slug)))
        return refuseRequest(400, "invalid");
      return answer(await publicProducts(guest, asked));
    } catch (error) {
      return failed(error);
    }
  };
}
