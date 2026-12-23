// What a product is sold in and what describes it: options, combinations with price and stock,
// category, brand, tags, SKU, weight, size, specifications and warnings. Server only. The database
// checks each right again, takes the numbers that only it can know, and keeps the history.
import { permits } from "../membership.ts";
import { call, checker, invalid, isId, isObject, isRevision, refuse,
  type Actor, type Errors } from "./catalog-input.ts";
import type { Query } from "./db.ts";
import { answer, failed, readJson, refuse as refuseRequest, send, stop } from "./route.ts";

type Checked = { fields: Record<string, unknown> } | { errors: Errors };

/** The complete list of options and combinations. Both empty: a product without options. */
export function validateOptions(input: unknown): Checked {
  if (!isObject(input)) return { errors: { options: input === undefined ? "required" : "invalid" } };
  const { note, text, whole, id, list, only, errors, failed: wrong } = checker();
  only("", input, ["options", "combinations"]);
  let options: unknown[] = [];
  if (!Array.isArray(input.options)) note("options", input.options === undefined ? "required" : "invalid");
  else if (input.options.length > 3) note("options", "too_many");
  else options = input.options.map((value, n) => id(`options.${n}`, value, "t", true));
  const combinations = list("combinations", input.combinations, 100,
    ["valueIds", "sku", "priceMinor", "originalPriceMinor", "currency", "pictureId", "onHand", "stockRevision"])
    .map((line, n) => {
      const at = `combinations.${n}.`;
      let valueIds: unknown[] = [];
      if (!Array.isArray(line.valueIds) || line.valueIds.length !== options.length) note(`${at}valueIds`, "invalid");
      else valueIds = line.valueIds.map(value => id(`${at}valueIds`, value, "a", true));
      const price = whole(`${at}priceMinor`, line.priceMinor, 0, Number.MAX_SAFE_INTEGER, true);
      const original = whole(`${at}originalPriceMinor`, line.originalPriceMinor ?? line.priceMinor, 0,
        Number.MAX_SAFE_INTEGER, true);
      if (price !== null && original !== null && original < price) note(`${at}originalPriceMinor`, "below_price");
      if (line.currency !== undefined && line.currency !== "SAR") note(`${at}currency`, "invalid");
      const onHand = whole(`${at}onHand`, line.onHand, 0, Number.MAX_SAFE_INTEGER);
      const seen = line.stockRevision;
      if (seen !== undefined && !isRevision(seen)) note(`${at}stockRevision`, "invalid");
      return {
        valueIds, priceMinor: price, originalPriceMinor: original, sku: text(`${at}sku`, line.sku, 64),
        pictureId: id(`${at}pictureId`, line.pictureId, "f"),
        ...(onHand !== null && { onHand, stockRevision: seen }),
      };
    });
  return wrong() ? { errors } : { fields: { options, combinations } };
}

const sizes = { weightGrams: 1_000_000, lengthMm: 100_000, widthMm: 100_000, heightMm: 100_000 } as const;

/** Only the fields that are sent change. A list is always complete. */
export function validateDetails(input: unknown): Checked {
  if (!isObject(input)) return { errors: { details: input === undefined ? "required" : "invalid" } };
  const { note, text, whole, id, list, only, errors, failed: wrong } = checker();
  only("", input, ["categoryId", "brandId", "tagIds", "sku", "specifications", "warnings", ...Object.keys(sizes)]);
  const fields: Record<string, unknown> = {};
  const sent = (name: string) => input[name] !== undefined;
  for (const name of ["categoryId", "brandId"]) if (sent(name)) fields[name] = id(name, input[name], "t");
  if (sent("sku")) fields.sku = text("sku", input.sku, 64);
  for (const [name, most] of Object.entries(sizes)) if (sent(name)) fields[name] = whole(name, input[name], 1, most);
  if (sent("tagIds")) {
    if (!Array.isArray(input.tagIds)) note("tagIds", "invalid");
    else if (input.tagIds.length > 30) note("tagIds", "too_many");
    else fields.tagIds = input.tagIds.map((value, n) => id(`tagIds.${n}`, value, "t", true));
  }
  if (sent("specifications")) {
    fields.specifications = list("specifications", input.specifications, 100,
      ["groupAr", "groupEn", "attributeId", "valueId", "labelAr", "labelEn", "textAr", "textEn", "yes"])
      .map((line, n) => {
        const at = `specifications.${n}.`;
        const groupAr = text(`${at}groupAr`, line.groupAr, 200), groupEn = text(`${at}groupEn`, line.groupEn, 200);
        // A group needs both languages or none.
        if ((groupAr === null) !== (groupEn === null)) note(`${at}${groupAr === null ? "groupAr" : "groupEn"}`, "required");
        const attributeId = id(`${at}attributeId`, line.attributeId, "t");
        if (attributeId !== null) {
          for (const name of ["labelAr", "labelEn", "textAr", "textEn", "yes"]) {
            if (line[name] != null) note(at + name, "not_supported");
          }
          return { groupAr, groupEn, attributeId, valueId: id(`${at}valueId`, line.valueId, "a", true) };
        }
        if (line.valueId != null) note(`${at}attributeId`, "required");
        const yes = line.yes ?? null;
        if (yes !== null && typeof yes !== "boolean") note(`${at}yes`, "invalid");
        const textAr = text(`${at}textAr`, line.textAr, 500, yes === null);
        const textEn = text(`${at}textEn`, line.textEn, 500, yes === null);
        if (yes !== null && (textAr !== null || textEn !== null)) note(`${at}yes`, "not_supported");
        return { groupAr, groupEn, yes, textAr, textEn,
          labelAr: text(`${at}labelAr`, line.labelAr, 200, true), labelEn: text(`${at}labelEn`, line.labelEn, 200, true) };
      });
  }
  if (sent("warnings")) {
    fields.warnings = input.warnings === null ? null
      : list("warnings", input.warnings, 20, ["titleAr", "titleEn", "textAr", "textEn"]).map((line, n) => {
        const at = `warnings.${n}.`;
        return { titleAr: text(`${at}titleAr`, line.titleAr, 200, true), titleEn: text(`${at}titleEn`, line.titleEn, 200, true),
          textAr: text(`${at}textAr`, line.textAr, 2000, true, true), textEn: text(`${at}textEn`, line.textEn, 2000, true, true) };
      });
  }
  return wrong() ? { errors } : { fields };
}

/** A line without an id is the product itself, when it is counted as a whole. Its first count has stockRevision "0". */
export function validateStock(input: unknown): { lines: unknown[] } | { errors: Errors } {
  const { note, whole, id, list, errors, failed: wrong } = checker();
  const lines = list("stock", input, 100, ["id", "onHand", "stockRevision"]).map((line, n) => {
    if (!isRevision(line.stockRevision)) note(`stock.${n}.stockRevision`, line.stockRevision === undefined ? "required" : "invalid");
    return { id: id(`stock.${n}.id`, line.id, "v"), stockRevision: line.stockRevision,
      onHand: whole(`stock.${n}.onHand`, line.onHand, 0, Number.MAX_SAFE_INTEGER, true) };
  });
  return wrong() ? { errors } : { lines };
}

type Step = "read" | "write" | "count";

/** Vendors and suppliers keep products and count their stock, each with rights of their own. */
function may({ accountId, merchantId, memberships }: Actor, step: Step) {
  const has = (name: string) => permits({ userId: accountId, merchantId }, memberships, name, merchantId);
  return step === "count" ? has("vendor.stock.write") || has("supplier.stock.write")
    : has(`vendor.catalog.${step}`) || has(`supplier.catalog.${step}`);
}

const product = (found: Record<string, unknown>) => found.product;

export async function readOptions(actor: Actor, id: unknown) {
  if (!may(actor, "read")) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  return call(actor, "SELECT souqak.read_product_options($1) AS answer", [id],
    ({ product: found, history }) => ({ product: found, history }));
}

/** `action` is "options", "details" or "stock". `revision` is the version the person was looking at;
 * counting stock has a version for each line instead. */
export async function saveOptions(actor: Actor, id: unknown, action: unknown, revision: unknown, input: unknown) {
  if (action !== "options" && action !== "details" && action !== "stock") {
    return invalid({ action: action === undefined ? "required" : "invalid" });
  }
  if (!may(actor, action === "stock" ? "count" : "write")) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  if (action === "stock") {
    const checked = validateStock(input);
    if ("errors" in checked) return invalid(checked.errors);
    return call(actor, "SELECT souqak.set_option_stock($1,$2::jsonb) AS answer", [id, JSON.stringify(checked.lines)], product);
  }
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  const checked = action === "options" ? validateOptions(input) : validateDetails(input);
  if ("errors" in checked) return invalid(checked.errors);
  return call(actor, `SELECT souqak.save_product_${action}($1,$2::bigint,$3::jsonb) AS answer`,
    [id, revision, JSON.stringify(checked.fields)], product);
}

/** `resolve` is `who.member` and `origin` the app's own address, both from lib/server/request.ts. */
export function createProductOptions(
  resolve: (headers: Headers, store: string) => Actor | null | Promise<Actor | null>, origin: string) {
  return async function productOptions(request: Request, store: string, id: string): Promise<Response> {
    const stopped = stop(request, origin, ["GET", "POST"]);
    if (stopped) return stopped;
    try {
      const input = request.method === "POST" ? await readJson(request, 262_144) : null;
      if (!isId(store)) return send(refuse("missing"));
      const actor = await resolve(request.headers, store);
      if (!actor) return refuseRequest(401, "signed_out");
      if (input instanceof Response) return input;
      if (!input) return send(await readOptions(actor, id));
      const extra = Object.keys(input).filter(key => !["action", "revision", "fields"].includes(key));
      if (extra.length) return send(invalid(Object.fromEntries(extra.map(key => [key, "not_supported"]))));
      return send(await saveOptions(actor, id, input.action, input.revision, input.fields));
    } catch (error) {
      return failed(error);
    }
  };
}

const guestReads = {
  product: "SELECT souqak.public_product($1) AS answer",
  filters: "SELECT souqak.public_filter_facts() AS answer",
  categories: "SELECT souqak.public_categories($1) AS answer",
} as const;

/** What anybody may read. `guest` and `origin` come from lib/server/request.ts. */
export function createPublicOptions(guest: Query, origin: string) {
  return async function publicOptions(request: Request, read: keyof typeof guestReads, key?: string): Promise<Response> {
    const stopped = stop(request, origin, ["GET"]);
    if (stopped) return stopped;
    try {
      if (read !== "filters" && !isId(key)) return refuseRequest(404, "missing");
      const { rows } = await guest(guestReads[read], read === "filters" ? [] : [key]);
      const found = rows[0]?.answer ?? null;
      return found === null ? refuseRequest(404, "missing") : answer(found);
    } catch (error) {
      return failed(error);
    }
  };
}
