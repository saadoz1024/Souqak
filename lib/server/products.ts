import { randomUUID } from "node:crypto";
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
  status: "draft" | "published" | "archived";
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
  /** Newest first. An archived product appears only when `status` asks for it. */
  items: ListedProduct[];
  /** How many products match the search and the choices. */
  total: number;
  page: number;
  size: number;
  /** The whole store, whatever was searched for. `all` leaves out archived products, and
   * `outOfStock` is null when the person may not see stock. */
  counts: { all: number; published: number; draft: number; archived: number; outOfStock: number | null };
  /** The categories in use, for the choice on the screen. */
  categories: string[];
};

export type FieldError = "required" | "invalid" | "too_long" | "below_price" | "not_supported";

type Failure = "denied" | "missing" | "stale" | "archived" | "published" | "draft" | "bought" | "unavailable"
  // Saved or not, nobody knows: look before trying again.
  | "unconfirmed";

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; code: "invalid"; errors: Record<string, FieldError> }
  | { ok: false; code: Failure; revision?: string };

const failures: ReadonlySet<string> = new Set(["denied", "missing", "stale", "archived", "published", "draft", "bought"]);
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

const oneOf = (...names: string[]) => (value: string): FieldError | null => names.includes(value) ? null : "invalid";
const listFields: Readonly<Record<string, (value: string) => FieldError | null>> = {
  search: value => unprintable.test(value) ? "invalid" : value.length > 200 ? "too_long" : null,
  category: value => isId(value) ? null : "invalid",
  status: oneOf("published", "draft", "archived"),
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
  if (!input || typeof input !== "object" || Array.isArray(input)) return { errors: { product: "invalid" } };
  const given = new Map(Object.entries(input));
  const errors: [string, FieldError][] = [];
  const fields: Record<string, string | number> = {};

  for (const key of given.keys()) if (!known.has(key)) errors.push([key, "not_supported"]);
  for (const [key, limit] of Object.entries(textLimits)) {
    const raw = given.get(key);
    const value = typeof raw === "string" ? raw.trim() : raw;
    if (value === undefined || value === "") errors.push([key, "required"]);
    else if (typeof value !== "string" || unprintable.test(value)) errors.push([key, "invalid"]);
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

export async function createProduct(actor: Actor, input: unknown): Promise<Result<Product>> {
  if (!may(actor, "write")) return refuse("denied");
  const checked = validateProduct(input);
  if ("errors" in checked) return invalid(checked.errors);
  return call(actor, "SELECT souqak.create_product($1,$2,$3::jsonb) AS answer",
    [actor.merchantId, `p-${randomUUID()}`, JSON.stringify(checked.fields)],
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
    ({ items, total, counts, categories }) =>
      ({ items, total, page: Number(page), size: Number(size), counts, categories }) as ProductList);
}

export async function readProduct(actor: Actor, id: unknown):
  Promise<Result<{ product: Product | null; history: unknown[] }>> {
  if (!may(actor, "read")) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  return call(actor, "SELECT souqak.read_product($1,$2) AS answer", [actor.merchantId, id],
    answer => ({ product: answer.product as Product | null, history: answer.history as unknown[] }));
}

/** Edit, publish, unpublish, archive or delete. `revision` is the version the person was looking at.
 * Editing a published product also needs publish, which the database checks against the stored status. */
export async function changeProduct(actor: Actor, id: unknown, action: unknown, revision: unknown,
  input?: unknown): Promise<Result<Product | null>> {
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
  return call(actor, "SELECT souqak.change_product($1,$2,$3::bigint,$4,$5::jsonb) AS answer",
    [actor.merchantId, id, revision, action, fields],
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

      const expected = id === undefined ? ["product"] : ["action", "revision", "product"];
      const extra = Object.keys(input).filter(key => !expected.includes(key));
      if (extra.length) return send(unsupported(extra));
      return id === undefined
        ? send(await createProduct(actor, input.product), 201)
        : send(await changeProduct(actor, id, input.action, input.revision, input.product));
    } catch (error) {
      return failed(error);
    }
  };
}
