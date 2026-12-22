import { randomUUID } from "node:crypto";
import { permits, type Membership } from "../membership.ts";

/** Runs one statement as the signed-in person, committed when it resolves, so "ok" means saved.
 * Same shape as the query in lib/server/db.ts. Replace with its type import when that lands. */
export type Query = (sql: string, values?: unknown[]) =>
  Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;

/** Built by the server for each request. Never take any of it from the caller's input. */
export type Actor = Readonly<{
  accountId: string;
  merchantId: string;
  memberships: readonly Membership[];
  query: Query;
}>;

export type Product = {
  id: string;
  slug: string;
  status: "draft" | "published" | "archived";
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  priceMinor: number;
  originalPriceMinor: number;
  currency: "SAR";
  revision: string;
};

export type FieldError = "required" | "invalid" | "too_long" | "below_price" | "not_supported";

type Failure = "denied" | "missing" | "stale" | "archived" | "published" | "draft" | "bought" | "unavailable";

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; code: "invalid"; errors: Record<string, FieldError> }
  | { ok: false; code: Failure; revision?: string };

const failures: ReadonlySet<string> = new Set(["denied", "missing", "stale", "archived", "published", "draft", "bought"]);
const actions = {
  edit: "vendor.catalog.write",
  publish: "vendor.catalog.publish",
  unpublish: "vendor.catalog.publish",
  archive: "vendor.catalog.archive",
  delete: "vendor.catalog.archive",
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
    // The public catalogue hides text with control characters, line breaks included.
    else if (typeof value !== "string" || /[\p{Cc}\p{Cs}�]/u.test(value)) errors.push([key, "invalid"]);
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

function may(actor: Actor, permission: string) {
  return permits({ userId: actor.accountId, merchantId: actor.merchantId },
    actor.memberships, permission, actor.merchantId);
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
  } catch {
    // Database detail stays out of the answer. A lost commit reply is ambiguous: reload before retrying.
    return refuse("unavailable");
  }
}

export async function createProduct(actor: Actor, input: unknown): Promise<Result<Product>> {
  if (!may(actor, "vendor.catalog.write")) return refuse("denied");
  const checked = validateProduct(input);
  if ("errors" in checked) return invalid(checked.errors);
  return call(actor, "SELECT souqak.create_product($1,$2,$3::jsonb) AS answer",
    [actor.merchantId, `p-${randomUUID()}`, JSON.stringify(checked.fields)],
    answer => answer.product as Product);
}

export async function readProduct(actor: Actor, id: unknown):
  Promise<Result<{ product: Product | null; history: unknown[] }>> {
  if (!may(actor, "vendor.catalog.read")) return refuse("denied");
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

const headers = { "Cache-Control": "no-store" };
const statuses: Record<Failure, number> = {
  denied: 403, missing: 404, stale: 409, archived: 409, published: 409, draft: 409, bought: 409, unavailable: 503,
};
const bodyLimit = 65536;

function reply<T>(result: Result<T>, created = false) {
  if (result.ok) return Response.json({ result: result.value }, { status: created ? 201 : 200, headers });
  if (result.code === "invalid")
    return Response.json({ error: result.code, fields: result.errors }, { status: 400, headers });
  return Response.json({ error: result.code, ...(result.revision && { revision: result.revision }) },
    { status: statuses[result.code], headers });
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > bodyLimit) {
        void reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
    const input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    return input && typeof input === "object" && !Array.isArray(input) ? input : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

/** `resolve` turns the request's trusted session into the person, their store and their database query.
 * Configure origin from the launcher. Never derive it from a request header. */
export function createVendorProducts(resolve: (headers: Headers) => Actor | null | Promise<Actor | null>,
  origin: string) {
  const { host } = new URL(origin);
  return async function vendorProducts(request: Request, store: string, id?: string): Promise<Response> {
    const failure = (status: number, extra?: Record<string, string>) =>
      new Response(null, { status, headers: { ...headers, ...extra } });
    const allowed = id === undefined ? ["POST"] : ["GET", "POST"];
    if (!allowed.includes(request.method)) return failure(405, { Allow: allowed.join(", ") });
    const write = request.method === "POST";
    const sent = request.headers.get("origin");
    if (request.headers.get("host") !== host || ((write || sent !== null) && sent !== origin)) return failure(403);

    try {
      const actor = await resolve(request.headers);
      if (!actor) return failure(401);
      if (actor.merchantId !== store) return failure(403);
      if (new URL(request.url).search) return failure(400);
      if (!write) return reply(await readProduct(actor, id));
      if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
        return failure(415);
      const input = await readJson(request);
      if (!input) return failure(400);

      const expected = id === undefined ? ["product"] : ["action", "revision", "product"];
      const extra = Object.keys(input).filter(key => !expected.includes(key));
      if (extra.length)
        return reply({ ok: false, code: "invalid",
          errors: Object.fromEntries(extra.map(key => [key, "not_supported" as const])) });
      return id === undefined
        ? reply(await createProduct(actor, input.product), true)
        : reply(await changeProduct(actor, id, input.action, input.revision, input.product));
    } catch {
      return failure(503);
    }
  };
}

export function configuredVendorProducts() {
  return (globalThis as typeof globalThis & {
    readonly souqakVendorProducts?: ReturnType<typeof createVendorProducts>;
  }).souqakVendorProducts;
}
