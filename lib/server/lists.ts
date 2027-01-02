// What a person keeps: saved products, followed stores and search words of a shopper, favourite suppliers of a
// vendor, favourite factories of a supplier and the watchlist of an investor. Server only.
import { permits, shopperPermits } from "../membership.ts";
import {
  call, createRoute, invalid, refuse, text, unexpected, wrong, type Resolve, type Result, type Shopper,
} from "./own-records.ts";
import { send } from "./route.ts";
import { closed } from "./access-switches.ts";
import type { Query } from "./db.ts";
import type { Member } from "./request.ts";

/** Every list answers one part of it, with the number of things in the whole and of those left out. */
export type Part<Item> = { items: Item[]; total: number; hidden: number; page: number; size: number };
export type SavedProduct = {
  slug: string; productId: string; savedAt: string; nameAr: string; nameEn: string;
  priceMinor: number; originalMinor: number; currency: "SAR"; rating: number | null; store: string;
  storeId: string; storeAr: string; storeEn: string; image: string;
};
export type FavoriteSupplier = { supplier: Record<string, unknown>; addedAt: string };
export type FavoriteFactory = { factory: Record<string, unknown>; addedAt: string };
export type FavoriteProduct = {
  productId: string; supplier: string; nameAr: string; nameEn: string; priceMinor: number; currency: "SAR";
  addedAt: string;
};
export type Watched = { store: string; name: string | null; addedAt: string };
export type Watchlist = Part<Watched> & { choices: { store: string; name: string }[] };
export type Followed = { store: string; followedAt: string };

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

type ProfileKind = "supplier" | "factory";
const favoriteRight = { supplier: "vendor.favorite.own", factory: "supplier.favorite.own" } as const;

async function listFavorites<Item>(kind: ProfileKind, member: Member, search: URLSearchParams):
  Promise<Result<Part<Item>>> {
  const asked = readPage(search);
  if ("errors" in asked) return invalid(asked.errors);
  if (!may(member, favoriteRight[kind])) return refuse("denied");
  return call(member.query, "SELECT souqak.list_favorite_profiles($1,$2::integer,$3::integer) AS answer",
    [kind, asked.page, asked.size], part<Item>);
}

async function setFavorite(kind: ProfileKind, member: Member, id: unknown, favorite: unknown):
  Promise<Result<object>> {
  if (!isPublicId(id)) return invalid({ [kind]: wrong(id) });
  if (typeof favorite !== "boolean") return invalid({ favorite: wrong(favorite) });
  if (!may(member, favoriteRight[kind])) return refuse("denied");
  return call(member.query, "SELECT souqak.set_favorite_profile($1,$2,$3) AS answer", [kind, id, favorite], done);
}

export const listFavoriteSuppliers = (member: Member, search: URLSearchParams) =>
  listFavorites<FavoriteSupplier>("supplier", member, search);
export const listFavoriteFactories = (member: Member, search: URLSearchParams) =>
  listFavorites<FavoriteFactory>("factory", member, search);
/** `supplier` and `factory` are the ids the directory shows. */
export const setFavoriteSupplier = (member: Member, supplier: unknown, favorite: unknown) =>
  setFavorite("supplier", member, supplier, favorite);
export const setFavoriteFactory = (member: Member, factory: unknown, favorite: unknown) =>
  setFavorite("factory", member, factory, favorite);

export async function listFavoriteProducts(member: Member, search: URLSearchParams):
  Promise<Result<Part<FavoriteProduct>>> {
  const asked = readPage(search);
  if ("errors" in asked) return invalid(asked.errors);
  if (!may(member, "vendor.favorite.own")) return refuse("denied");
  return call(member.query, "SELECT souqak.list_favorite_products($1::integer,$2::integer) AS answer",
    [asked.page, asked.size], part<FavoriteProduct>);
}

export async function setFavoriteProduct(member: Member, product: unknown, favorite: unknown):
  Promise<Result<object>> {
  if (!isPublicId(product)) return invalid({ product: wrong(product) });
  if (typeof favorite !== "boolean") return invalid({ favorite: wrong(favorite) });
  if (!may(member, "vendor.favorite.own")) return refuse("denied");
  return call(member.query, "SELECT souqak.set_favorite_product($1,$2) AS answer", [product, favorite], done);
}

export async function listFollowed({ accountId, query }: Shopper, search: URLSearchParams):
  Promise<Result<Part<Followed>>> {
  const asked = readPage(search);
  if ("errors" in asked) return invalid(asked.errors);
  if (!shopperPermits(accountId, "shopper.follow.own")) return refuse("denied");
  return call(query, "SELECT souqak.list_followed($1::integer,$2::integer) AS answer", [asked.page, asked.size],
    part<Followed>);
}

export async function setFollowed({ accountId, query }: Shopper, store: unknown, followed: unknown):
  Promise<Result<object>> {
  if (!isPublicId(store)) return invalid({ store: wrong(store) });
  if (typeof followed !== "boolean") return invalid({ followed: wrong(followed) });
  if (!shopperPermits(accountId, "shopper.follow.own")) return refuse("denied");
  return call(query, "SELECT souqak.set_followed($1,$2) AS answer", [store, followed], done);
}

/** The number of followers of a store, for anybody. `guest` is the public connection. */
export async function storeFollowers(guest: Query, store: unknown): Promise<Result<{ followers: number }>> {
  const off = closed("stores");
  if (off) return off;
  if (!isPublicId(store)) return refuse("missing");
  return call(guest, "SELECT souqak.store_followers($1) AS answer", [store],
    answer => ({ followers: answer.followers as number }));
}

/** The answer of the public route. */
export const sendFollowers = async (guest: Query, store: unknown) => send(await storeFollowers(guest, store));

type Terms = { terms: string[] };

async function history({ accountId, query }: Shopper, step: "read" | "add" | "remove" | "clear", word: string | null):
  Promise<Result<Terms>> {
  if (!shopperPermits(accountId, "shopper.search.own")) return refuse("denied");
  return call(query, "SELECT souqak.search_history($1,$2) AS answer", [step, word],
    answer => ({ terms: answer.terms as string[] }));
}

export const listSearches = (shopper: Shopper) => history(shopper, "read", null);

/** `{ term }` keeps a word, `{ remove: term }` takes one out, `{ clear: true }` all. Answers with what is left. */
export async function changeSearches(shopper: Shopper, input: Record<string, unknown>): Promise<Result<Terms>> {
  const keys = Object.keys(input);
  if (keys.length !== 1) return invalid({ term: keys.length ? "invalid" : "required" });
  if (input.clear === true) return history(shopper, "clear", null);
  const step = Object.hasOwn(input, "remove") ? "remove" : "add";
  const name = step === "add" ? "term" : "remove";
  if (!Object.hasOwn(input, name)) return invalid({ [keys[0]!]: "not_supported" });
  const word = text(input[name], 100);
  return "value" in word ? history(shopper, step, word.value) : invalid({ [name]: word.error });
}

export async function listWatched(member: Member, search: URLSearchParams): Promise<Result<Watchlist>> {
  const asked = readPage(search);
  if ("errors" in asked) return invalid(asked.errors);
  if (!may(member, "investor.watchlist.own")) return refuse("denied");
  return call(member.query, "SELECT souqak.list_watched($1::integer,$2::integer) AS answer",
    [asked.page, asked.size], answer => ({
      ...part<Watched>(answer),
      choices: Array.isArray(answer.choices) ? answer.choices as Watchlist["choices"] : [],
    }));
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

/** GET the last words, POST a change of them. */
export function createSearches(resolve: Resolve, origin: string) {
  return createRoute(resolve, origin, {
    read: async (shopper, search) => search.size ? invalid({ search: "not_supported" }) : listSearches(shopper),
    write: changeSearches,
  });
}

/** GET a part of the list, POST { store, followed }. */
export function createFollowed(resolve: Resolve, origin: string) {
  return createRoute(resolve, origin, {
    read: listFollowed,
    write: async (shopper, input) => only(input, ["store", "followed"])
      ?? setFollowed(shopper, input.store, input.followed),
  });
}

/** GET a part of the list, POST { factory, favorite }. */
export function createFavoriteFactories(resolve: Resolve<Member>, origin: string) {
  return createRoute<Member>(resolve, origin, {
    read: listFavoriteFactories,
    write: async (member, input) => only(input, ["factory", "favorite"])
      ?? setFavoriteFactory(member, input.factory, input.favorite),
  });
}

/** GET a part of the list, POST { product, favorite }. */
export function createFavoriteProducts(resolve: Resolve<Member>, origin: string) {
  return createRoute<Member>(resolve, origin, {
    read: listFavoriteProducts,
    write: async (member, input) => only(input, ["product", "favorite"])
      ?? setFavoriteProduct(member, input.product, input.favorite),
  });
}
