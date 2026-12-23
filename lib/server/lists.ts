// Saved products of a shopper, favourite suppliers of a vendor and the watchlist of an investor. Server only.
import { permits, shopperPermits } from "../membership.ts";
import {
  call, createRoute, invalid, refuse, unexpected, wrong, type Resolve, type Result, type Shopper,
} from "./own-records.ts";
import type { Member } from "./request.ts";

/** Every list answers one part of it, with the number of things in the whole and of those left out. */
export type Part<Item> = { items: Item[]; total: number; hidden: number; page: number; size: number };
export type SavedProduct = {
  slug: string; productId: string; savedAt: string; nameAr: string; nameEn: string;
  priceMinor: number; originalMinor: number; currency: "SAR"; rating: number | null; store: string; image: string;
};
export type FavoriteSupplier = { supplier: Record<string, unknown>; addedAt: string };
export type Watched = { store: string; addedAt: string };

export const pageSizes = [10, 20] as const;

/** `page` and `size` from the address of a request. */
export function readPage(search: URLSearchParams): { page: number; size: number } | { errors: Record<string, "invalid" | "not_supported"> } {
  const errors: Record<string, "invalid" | "not_supported"> = {};
  for (const key of search.keys())
    if (key !== "page" && key !== "size") errors[key] = "not_supported";
  const page = search.get("page") ?? "1";
  const size = search.get("size") ?? String(pageSizes[0]);
  if (!/^[1-9]\d{0,3}$/.test(page)) errors.page = "invalid";
  if (!pageSizes.some(allowed => String(allowed) === size)) errors.size = "invalid";
  return Object.keys(errors).length ? { errors } : { page: Number(page), size: Number(size) };
}

const part = <Item>(answer: Record<string, unknown>): Part<Item> => ({
  items: answer.items as Item[], total: answer.total as number, hidden: answer.hidden as number,
  page: answer.page as number, size: answer.size as number,
});
const done = () => ({});
const isSlug = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 200 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value);
const isPublicId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 200;

export async function listSaved({ accountId, query }: Shopper, search: URLSearchParams):
  Promise<Result<Part<SavedProduct>>> {
  const asked = readPage(search);
  if ("errors" in asked) return invalid(asked.errors);
  if (!shopperPermits(accountId, "shopper.saved.own")) return refuse("denied");
  return call(query, "SELECT souqak.list_saved($1::integer,$2::integer) AS answer", [asked.page, asked.size],
    part<SavedProduct>);
}

/** Saves or removes. Doing the same twice changes nothing. */
export async function setSaved({ accountId, query }: Shopper, slug: unknown, saved: unknown): Promise<Result<object>> {
  if (!isSlug(slug)) return invalid({ slug: wrong(slug) });
  if (typeof saved !== "boolean") return invalid({ saved: wrong(saved) });
  if (!shopperPermits(accountId, "shopper.saved.own")) return refuse("denied");
  return call(query, "SELECT souqak.set_saved($1,$2) AS answer", [slug, saved], done);
}

// The person's right in the store they act for. The database asks the same again.
const may = ({ accountId, merchantId, memberships }: Member, action: string) =>
  permits({ userId: accountId, merchantId }, memberships, action, merchantId);

export async function listFavoriteSuppliers(member: Member, search: URLSearchParams):
  Promise<Result<Part<FavoriteSupplier>>> {
  const asked = readPage(search);
  if ("errors" in asked) return invalid(asked.errors);
  if (!may(member, "vendor.favorite.own")) return refuse("denied");
  return call(member.query, "SELECT souqak.list_favorite_suppliers($1::integer,$2::integer) AS answer",
    [asked.page, asked.size], part<FavoriteSupplier>);
}

/** `supplier` is the id the directory shows. */
export async function setFavoriteSupplier(member: Member, supplier: unknown, favorite: unknown):
  Promise<Result<object>> {
  if (!isPublicId(supplier)) return invalid({ supplier: wrong(supplier) });
  if (typeof favorite !== "boolean") return invalid({ favorite: wrong(favorite) });
  if (!may(member, "vendor.favorite.own")) return refuse("denied");
  return call(member.query, "SELECT souqak.set_favorite_supplier($1,$2) AS answer", [supplier, favorite], done);
}

export async function listWatched(member: Member, search: URLSearchParams): Promise<Result<Part<Watched>>> {
  const asked = readPage(search);
  if ("errors" in asked) return invalid(asked.errors);
  if (!may(member, "investor.watchlist.own")) return refuse("denied");
  return call(member.query, "SELECT souqak.list_watched($1::integer,$2::integer) AS answer",
    [asked.page, asked.size], part<Watched>);
}

export async function setWatched(member: Member, store: unknown, watched: unknown): Promise<Result<object>> {
  if (!isPublicId(store)) return invalid({ store: wrong(store) });
  if (typeof watched !== "boolean") return invalid({ watched: wrong(watched) });
  if (!may(member, "investor.watchlist.own")) return refuse("denied");
  return call(member.query, "SELECT souqak.set_watched($1,$2) AS answer", [store, watched], done);
}

/** The extra fields of a write, as an answer. */
function only(input: Record<string, unknown>, fields: string[]) {
  const extra = unexpected(input, fields);
  return extra.length ? invalid(Object.fromEntries(extra)) : null;
}

/** GET a part of the list, POST { slug, saved }. */
export function createSavedProducts(resolve: Resolve, origin: string) {
  return createRoute(resolve, origin, {
    read: listSaved,
    write: async (shopper, input) => only(input, ["slug", "saved"]) ?? setSaved(shopper, input.slug, input.saved),
  });
}

/** GET a part of the list, POST { supplier, favorite }. */
export function createFavoriteSuppliers(resolve: Resolve<Member>, origin: string) {
  return createRoute<Member>(resolve, origin, {
    read: listFavoriteSuppliers,
    write: async (member, input) => only(input, ["supplier", "favorite"])
      ?? setFavoriteSupplier(member, input.supplier, input.favorite),
  });
}

/** GET a part of the list, POST { store, watched }. */
export function createWatchlist(resolve: Resolve<Member>, origin: string) {
  return createRoute<Member>(resolve, origin, {
    read: listWatched,
    write: async (member, input) => only(input, ["store", "watched"]) ?? setWatched(member, input.store, input.watched),
  });
}
