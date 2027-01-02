import { permits } from "../membership.ts";
import { isCommitUnknown } from "./db.ts";
import type { Member } from "./request.ts";
import { failed, readJson, refuse as refuseRequest, send, stop } from "./route.ts";

/** The member from lib/server/request.ts. Never take any of it from the caller's input. */
export type Actor = Pick<Member, "accountId" | "merchantId" | "memberships" | "query">;

export type Product = {
  id: string;
  /** For people, "#100001" on the screen. */
  number: number;
  slug: string;
  /** `waiting`: sent to Souqak and not in the shop yet. Only while Souqak approves products first. */
  status: "draft" | "waiting" | "published" | "archived";
  /** Why Souqak refused it, until it is sent again. */
  refusal: string | null;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  category: string;
  priceMinor: number;
  originalPriceMinor: number;
  currency: "SAR";
  revision: string;
};

/** One row of the vendor's list. `stock` is null when nobody entered a number yet, and in every row
 * when the person may not see stock. */
export type ListedProduct = Omit<Product, "descriptionAr" | "descriptionEn"> & { stock: number | null };

export type ProductList = {
  /** The store of this list. While it is not `active`, `unpublish` is the only change it may make. */
  store: { id: string; name: { ar: string; en: string }; active: boolean };
  /** Newest first. An archived product appears only when `status` asks for it. */
  items: ListedProduct[];
  /** How many products match the search and the choices. */
  total: number;
  page: number;
  size: number;
  /** The whole store, whatever was searched for. `all` leaves out archived products, and
   * `outOfStock` is null when the person may not see stock. */
  counts: { all: number; published: number; waiting: number; draft: number; archived: number; outOfStock: number | null };
  /** The categories in use, for the choice on the screen. */
  categories: string[];
};

/** One change. `changes` has the names of `Product`: { nameEn: { from, to } }. */
export type HistoryLine = {
  /** Null when Souqak decided. */
  actor: string | null;
  action: "create" | Action | "send" | "approve" | "refuse";
  revision: string;
  at: string;
  changes: Record<string, { from: unknown; to: unknown }>;
};

export type FieldError = "required" | "invalid" | "too_long" | "below_price" | "not_supported"
  // The shop shows a text in one line only.
  | "line_break";

type Failure = "denied" | "missing" | "stale" | "archived" | "published" | "draft" | "waiting" | "bought" | "used" | "unavailable"
  // Saved or not, nobody knows: look before trying again.
  | "unconfirmed";

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; code: "invalid"; errors: Record<string, FieldError> }
  | { ok: false; code: Failure; revision?: string };

const failures: ReadonlySet<string> = new Set(["denied", "missing", "stale", "archived", "published", "draft", "waiting", "bought", "used"]);
const actions = {
  edit: "write",
  publish: "publish",
  unpublish: "publish",
  archive: "archive",
  delete: "archive",
} as const;
export type Action = keyof typeof actions;

const textLimits = { nameAr: 200, nameEn: 200, descriptionAr: 5000, descriptionEn: 5000 } as const;
const known = new Set([...Object.keys(textLimits), "priceMinor", "originalPriceMinor", "currency"]);

function isId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

function isRevision(value: unknown): value is string {
  return typeof value === "string" && /^[1-9][0-9]{0,17}$/.test(value);
}

// The public catalogue hides text with control characters, line breaks included.
const unprintable = /[\p{Cc}\p{Cs}\uFFFD]/u;

const keyPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const oneOf = (...names: string[]) => (value: string): FieldError | null => names.includes(value) ? null : "invalid";
const listFields: Readonly<Record<string, (value: string) => FieldError | null>> = {
  search: value => unprintable.test(value) ? "invalid" : value.length > 200 ? "too_long" : null,
  category: value => isId(value) ? null : "invalid",
  status: oneOf("published", "waiting", "draft", "archived"),
  stock: oneOf("in", "out"),
  page: value => /^[1-9][0-9]{0,5}$/.test(value) ? null : "invalid",
  size: value => /^([1-9][0-9]?|100)$/.test(value) ? null : "invalid",
};

/** Takes the search part of an address as a page or a route has it. A form sends an empty field for
 * "not chosen", and a name that is given twice arrives as a list, which no field accepts. */
export function validateList(input: unknown):
  { filter: Record<string, string> } | { errors: Record<string, FieldError> } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { errors: { search: "invalid" } };
  const errors: [string, FieldError][] = [];
  const filter: Record<string, string> = {};
  for (const [key, raw] of Object.entries(input)) {
    const value = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : raw;
    if (!Object.hasOwn(listFields, key)) errors.push([key, "not_supported"]);
    else if (value === undefined || value === "") continue;
    else if (typeof value !== "string") errors.push([key, "invalid"]);
    else {
      const error = listFields[key](value);
      if (error) errors.push([key, error]);
      else filter[key] = value;
    }
  }
  return errors.length ? { errors: Object.fromEntries(errors) } : { filter };
}

function isMinor(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** Product options, categories, brands and pictures are later pieces, so their fields are refused. */
export function validateProduct(input: unknown):
  { fields: Record<string, string | number> } | { errors: Record<string, FieldError> } {
  if (input === undefined) return { errors: { product: "required" } };
  if (!input || typeof input !== "object" || Array.isArray(input)) return { errors: { product: "invalid" } };
  const given = new Map(Object.entries(input));
  const errors: [string, FieldError][] = [];
  const fields: Record<string, string | number> = {};

  for (const key of given.keys()) if (!known.has(key)) errors.push([key, "not_supported"]);
  for (const [key, limit] of Object.entries(textLimits)) {
    const raw = given.get(key);
    const value = typeof raw === "string" ? raw.trim() : raw;
    if (value === undefined || value === "") errors.push([key, "required"]);
    else if (typeof value !== "string" || unprintable.test(value.replace(/[\r\n]/g, ""))) errors.push([key, "invalid"]);
    else if (/[\r\n]/.test(value)) errors.push([key, "line_break"]);
    else if (value.length > limit) errors.push([key, "too_long"]);
    else fields[key] = value;
  }

  const price = given.get("priceMinor");
  const original = given.get("originalPriceMinor") ?? price;
  if (price === undefined) errors.push(["priceMinor", "required"]);
  else if (!isMinor(price)) errors.push(["priceMinor", "invalid"]);
  else if (!isMinor(original)) errors.push(["originalPriceMinor", "invalid"]);
  else if (original < price) errors.push(["originalPriceMinor", "below_price"]);
  else Object.assign(fields, { priceMinor: price, originalPriceMinor: original });

  const currency = given.get("currency");
  if (currency === undefined) errors.push(["currency", "required"]);
  else if (currency !== "SAR") errors.push(["currency", "invalid"]);
  else fields.currency = currency;

  // fromEntries defines own properties, so a key such as __proto__ is reported like any other.
  return errors.length ? { errors: Object.fromEntries(errors) } : { fields };
}

/** Vendors and suppliers keep products the same way. The database knows what the store is, and
 * accepts only the right of that kind. */
function may({ accountId, merchantId, memberships }: Actor, step: "read" | typeof actions[Action]) {
  return ["vendor", "supplier"].some(kind =>
    permits({ userId: accountId, merchantId }, memberships, `${kind}.catalog.${step}`, merchantId));
}

const invalid = (errors: Record<string, FieldError>) => ({ ok: false, code: "invalid", errors }) as const;
const refuse = (code: Failure) => ({ ok: false, code }) as const;

async function call<T>(actor: Actor, sql: string, params: unknown[],
  pick: (answer: Record<string, unknown>) => T): Promise<Result<T>> {
  try {
    const { rows } = await actor.query(sql, params);
    const answer = rows[0]?.answer as Record<string, unknown> | undefined;
    if (rows.length !== 1 || !answer) return refuse("unavailable");
    if (answer.outcome === "ok") return { ok: true, value: pick(answer) };
    if (typeof answer.outcome !== "string" || !failures.has(answer.outcome)) return refuse("unavailable");
    return {
      ok: false, code: answer.outcome as Failure,
      ...(typeof answer.revision === "string" && { revision: answer.revision }),
    };
  } catch (error) {
    if (isCommitUnknown(error)) return refuse("unconfirmed");
    // The text of a database error can quote what a person typed, so only its code is logged.
    console.error("Products: database error", (error as { code?: unknown } | null)?.code ?? "without a code");
    return refuse("unavailable");
  }
}

/** `key` is a UUID that the page makes once for its form. Sent again with the same words it answers the
 * product that is already there. `used` means that something else was made with it. */
export async function createProduct(actor: Actor, input: unknown, key: unknown): Promise<Result<Product>> {
  if (!may(actor, "write")) return refuse("denied");
  const checked = validateProduct(input);
  const errors: Record<string, FieldError> = "errors" in checked ? checked.errors : {};
  if (typeof key !== "string" || !keyPattern.test(key)) errors.key = key === undefined ? "required" : "invalid";
  if ("errors" in checked || errors.key) return invalid(errors);
  return call(actor, "SELECT souqak.create_product($1::uuid,$2::jsonb) AS answer",
    [key, JSON.stringify(checked.fields)],
    answer => answer.product as Product);
}

/** One page of the store's products, for the vendor's list. `input` is the search part of an address:
 * search, category, status, stock ("in" or "out"), page (from 1) and size (up to 100, else 10). */
export async function listProducts(actor: Actor, input: unknown = {}): Promise<Result<ProductList>> {
  const checked = validateList(input);
  if ("errors" in checked) return invalid(checked.errors);
  if (!may(actor, "read")) return refuse("denied");
  const { search = null, category = null, status = null, stock = null, page = "1", size = "10" } =
    checked.filter as Partial<Record<string, string>>;
  return call(actor, "SELECT souqak.list_products($1,$2,$3,$4,$5::integer,$6::integer) AS answer",
    [search, category, status, stock, page, size],
    ({ store, items, total, counts, categories }) =>
      ({ store, items, total, page: Number(page), size: Number(size), counts, categories }) as ProductList);
}

/** Days in Riyadh, today included. */
const periodDays: Readonly<Record<string, number | null>> = { "7d": 7, "30d": 30, "90d": 90, all: null };

/** The first day of a period that findProducts() knows, or null for all time. */
export function firstDay(period: string, now: number): string | null {
  const days = periodDays[period];
  // Riyadh is three hours ahead of UTC all year.
  return days === null || days === undefined ? null
    : new Date(now + 3 * 3_600_000 - (days - 1) * 86_400_000).toISOString().slice(0, 10);
}

export type FoundProducts = Pick<ProductList, "total" | "page" | "size"> & {
  /** Newest first, without the stock. An archived product appears only when `status` asks for it. */
  items: Omit<ListedProduct, "stock">[];
  /** These follow the period and the search, whatever status is chosen. `all` leaves out archived products. */
  counts: Omit<ProductList["counts"], "outOfStock">;
  /** How many products match the search and the status but have no recorded creation time. They are
   * in all time and in no period. */
  undated: number;
};

/** Finds the store's products by name, status and the period they were created in: 7d, 30d, 90d or
 * all. Without a period: all time. It is for the vendor home, so the database also asks for the right to orders. */
export async function findProducts(actor: Actor, input: Record<string, unknown> = {}, now = Date.now()): Promise<Result<FoundProducts>> {
  const checked = validateProductSearch(input, ["page", "size"]);
  if ("errors" in checked) return invalid(checked.errors);
  if (!may(actor, "read")) return refuse("denied");
  const { search = null, status = null, page = "1", size = "10" } = checked.filter as Partial<Record<string, string>>;
  return call(actor, "SELECT souqak.find_products($1,$2,$3::date,$4::integer,$5::integer) AS answer",
    [search, status, firstDay(checked.period, now), page, size],
    ({ items, total, counts, undated }) =>
      ({ items, total, page: Number(page), size: Number(size), counts, undated }) as FoundProducts);
}

export function validateProductSearch(input: Record<string, unknown>, extra: readonly string[] = []):
  { filter: Record<string, string>; period: string } | { errors: Record<string, FieldError> } {
  const { period = "all", ...rest } = input;
  const checked = validateList(rest);
  const errors: Record<string, FieldError> = "errors" in checked ? { ...checked.errors } : {};
  for (const name of Object.keys(rest)) {
    if (!["search", "status", ...extra].includes(name)) errors[name] = "not_supported";
  }
  if (typeof period !== "string" || !Object.hasOwn(periodDays, period)) return { errors: { ...errors, period: "invalid" } };
  return "errors" in checked || Object.keys(errors).length ? { errors } : { filter: checked.filter, period };
}

/** `product` is null for a deleted draft. `history` has the newest 100 lines of `historyTotal`. */
export async function readProduct(actor: Actor, id: unknown):
  Promise<Result<{ product: Product | null; history: HistoryLine[]; historyTotal: number }>> {
  if (!may(actor, "read")) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  return call(actor, "SELECT souqak.read_product($1) AS answer", [id],
    ({ product, history, historyTotal }) =>
      ({ product, history, historyTotal }) as { product: Product | null; history: HistoryLine[]; historyTotal: number });
}

/** What the vendor's home may show of one product. Its fields come from souqak.read_vendor_product. */
export type VendorProduct = Pick<Product, "id" | "number" | "status" | "nameAr" | "nameEn" | "descriptionAr" | "descriptionEn"
  | "priceMinor" | "currency"> & {
  /** Legacy category slug, present only when no taxonomy category is assigned. */
  category: string | null;
  /** Null without one, and for a product with options, whose combinations have their own. */
  sku: string | null;
  /** The store's own names for the category. Null without one, and while it is hidden. */
  categoryNames: { ar: string; en: string } | null;
  stock: number | null;
  pictureIds: string[];
  specifications: {
    labelAr: string;
    labelEn: string;
    textAr: string | null;
    textEn: string | null;
    yes: boolean | null;
  }[];
};

/** One product of a vendor's store, for the vendor's home, which needs the right to the orders too. A supplier's store is
 * refused, unlike in readProduct(). `missing` is every product this store does not have, whatever the reason. */
export async function readVendorProduct(actor: Actor, id: unknown): Promise<Result<VendorProduct>> {
  const { accountId, merchantId, memberships } = actor;
  if (!["vendor.catalog.read", "vendor.order.read"].every(right =>
    permits({ userId: accountId, merchantId }, memberships, right, merchantId))) return refuse("denied");
  // What is no ID is asked for too, as one that no product has: a right that is gone refuses it like any other.
  return call(actor, "SELECT souqak.read_vendor_product($1) AS answer", [isId(id) ? id : null],
    ({ product }) => product as VendorProduct);
}

/** Edit, publish, unpublish, archive or delete. While Souqak approves products first, publish makes
 * the product `waiting`, and so do new words for a published one. Unpublish takes it back. `revision` is the version the person was looking at.
 * Editing a published product also needs publish, which the database checks against the stored status. */
export async function changeProduct(actor: Actor, id: unknown, action: unknown, revision: unknown,
  input?: unknown): Promise<Result<Product | null>> {
  if (action === undefined) return invalid({ action: "required" });
  if (typeof action !== "string" || !Object.hasOwn(actions, action)) return invalid({ action: "invalid" });
  if (!may(actor, actions[action as Action])) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  let fields: string | null = null;
  if (action === "edit") {
    const checked = validateProduct(input);
    if ("errors" in checked) return invalid(checked.errors);
    fields = JSON.stringify(checked.fields);
  } else if (input !== undefined) return invalid({ product: "not_supported" });
  return call(actor, "SELECT souqak.change_product($1,$2::bigint,$3,$4::jsonb) AS answer",
    [id, revision, action, fields],
    answer => (answer.product ?? null) as Product | null);
}

const unsupported = (names: readonly string[]) =>
  invalid(Object.fromEntries(names.map(name => [name, "not_supported" as const])));

function searchPart(params: URLSearchParams) {
  return Object.fromEntries([...new Set(params.keys())].map(key => {
    const values = params.getAll(key);
    return [key, values.length === 1 ? values[0] : values];
  }));
}

/** `resolve` is `who.member` and `origin` the app's own address, both from lib/server/request.ts. */
export function createVendorProducts(
  resolve: (headers: Headers, store: string) => Actor | null | Promise<Actor | null>, origin: string) {
  return async function vendorProducts(request: Request, store: string, id?: string): Promise<Response> {
    const stopped = stop(request, origin, ["GET", "POST"]);
    if (stopped) return stopped;
    try {
      // The body can arrive slowly, so who is asking is looked up after it.
      const input = request.method === "POST" ? await readJson(request) : null;
      if (!isId(store)) return send(refuse("missing"));
      const actor = await resolve(request.headers, store);
      if (!actor) return refuseRequest(401, "signed_out");
      if (input instanceof Response) return input;

      const search = searchPart(new URL(request.url).searchParams);
      if (!input && id === undefined) return send(await listProducts(actor, search));
      // Only the list has something to search for.
      if (Object.keys(search).length) return send(unsupported(Object.keys(search)));
      if (!input) return send(await readProduct(actor, id));

      const expected = id === undefined ? ["key", "product"] : ["action", "revision", "product"];
      const extra = Object.keys(input).filter(key => !expected.includes(key));
      if (extra.length) return send(unsupported(extra));
      return id === undefined
        ? send(await createProduct(actor, input.product, input.key), 201)
        : send(await changeProduct(actor, id, input.action, input.revision, input.product));
    } catch (error) {
      return failed(error);
    }
  };
}
