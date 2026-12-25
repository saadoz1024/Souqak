// A store's categories, attributes, brands and tags. Server only. The database checks each right
// again and keeps the history.
import { permits } from "../membership.ts";
import { call, checker, invalid, isId, isObject, isPrefixed, isRevision, keyPattern, refuse,
  type Actor, type Errors } from "./catalog-input.ts";
import { failed, readJson, refuse as refuseRequest, send, stop, type Result } from "./route.ts";

export type Term = {
  id: string;
  kind: "category" | "attribute" | "brand" | "tag";
  slug: string;
  status: "draft" | "published";
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  parentId: string | null;
  /** The categories above it, from the top. */
  path: { id: string; nameAr: string; nameEn: string }[];
  display: "dropdown" | "buttons" | "swatches" | "checkbox" | null;
  forOptions: boolean;
  pictureId: string | null;
  bannerId: string | null;
  website: string | null;
  values: { id: string; slug: string; nameAr: string; nameEn: string; colour: string | null }[];
  createdAt: string;
  revision: string;
};

export type Action = "edit" | "publish" | "unpublish" | "delete";

const kinds = ["category", "attribute", "brand", "tag"];
const displays = ["dropdown", "buttons", "swatches", "checkbox"];
const names = ["kind", "status", "nameAr", "nameEn", "descriptionAr", "descriptionEn", "parentId", "slug",
  "display", "forOptions", "pictureId", "bannerId", "website", "values"];

/** The complete form of a term, as a screen sends it. One language is enough for a name. */
export function validateTerm(input: unknown): { fields: Record<string, unknown> } | { errors: Errors } {
  if (!isObject(input)) return { errors: { term: input === undefined ? "required" : "invalid" } };
  const { note, text, pair, id, list, only, errors, failed: wrong } = checker();
  only("", input, names);
  const kind = input.kind as string;
  if (!kinds.includes(kind)) note("kind", input.kind === undefined ? "required" : "invalid");
  const status = input.status ?? "draft";
  if (status !== "draft" && status !== "published") note("status", "invalid");

  let display: unknown = null;
  if (kind !== "category") {
    display = input.display ?? "dropdown";
    if (!displays.includes(display as string)) note("display", "invalid");
  } else if (input.display != null) note("display", "not_supported");

  const forOptions = input.forOptions ?? kind === "attribute";
  if (typeof forOptions !== "boolean") note("forOptions", "invalid");
  else if (forOptions && kind !== "attribute") note("forOptions", "not_supported");

  const slug = text("slug", input.slug, 80);
  if (slug !== null && !isId(slug)) note("slug", "invalid");
  const website = text("website", input.website, 2000);
  if (website !== null && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(website)) note("website", "invalid");
  if (kind !== "brand") for (const key of ["website", "bannerId"]) if (input[key] != null && input[key] !== "") note(key, "not_supported");
  if (kind === "brand" && input.parentId != null) note("parentId", "not_supported");

  let values: unknown[] | undefined;
  if (kind === "attribute") {
    values = list("values", input.values, 100, ["id", "nameAr", "nameEn", "colour"]).map((line, n) => {
      const colour = text(`values.${n}.colour`, line.colour, 7);
      if (colour !== null && !/^#[0-9a-f]{6}$/i.test(colour)) note(`values.${n}.colour`, "invalid");
      const known = id(`values.${n}.id`, line.id, "a");
      return {
        ...(known && { id: known }), colour: colour?.toLowerCase() ?? null,
        ...pair(`values.${n}.`, line, "name", 200),
      };
    });
  } else if (input.values !== undefined) note("values", "not_supported");

  const fields = {
    kind, status,
    ...pair("", input, "name", 200),
    descriptionAr: text("descriptionAr", input.descriptionAr, 5000, false, true) ?? "",
    descriptionEn: text("descriptionEn", input.descriptionEn, 5000, false, true) ?? "",
    parentId: id("parentId", input.parentId, "t"), slug, display, forOptions,
    pictureId: id("pictureId", input.pictureId, "f"), bannerId: id("bannerId", input.bannerId, "f"), website,
    ...(values && { values }),
  };
  return wrong() ? { errors } : { fields };
}

const needed = { read: "read", create: "write", edit: "write", publish: "publish", unpublish: "publish",
  delete: "delete" } as const;

function may({ accountId, merchantId, memberships }: Actor, step: keyof typeof needed) {
  return permits({ userId: accountId, merchantId }, memberships, `vendor.taxonomy.${needed[step]}`, merchantId);
}

const one = (answer: Record<string, unknown>) => (answer.term ?? null) as Term | null;

/** `key` is a UUID that the page makes once for its form. Sent again with the same words it answers
 * the term that is already there. */
export async function createTerm(actor: Actor, input: unknown, key: unknown): Promise<Result<Term | null>> {
  if (!may(actor, "create")) return refuse("denied");
  const checked = validateTerm(input);
  const errors: Errors = "errors" in checked ? checked.errors : {};
  if (typeof key !== "string" || !keyPattern.test(key)) errors.key = key === undefined ? "required" : "invalid";
  if ("errors" in checked || errors.key) return invalid(errors);
  return call(actor, "SELECT souqak.change_term($1,NULL,'create',$2::jsonb) AS answer",
    [`t-${key}`, JSON.stringify(checked.fields)], one);
}

/** `revision` is the version the person was looking at. Edit needs the complete form, and publish
 * may carry it, so that the button "Publish" also saves the screen. */
export async function changeTerm(actor: Actor, id: unknown, action: unknown, revision: unknown,
  input?: unknown): Promise<Result<Term | null>> {
  if (action !== "edit" && action !== "publish" && action !== "unpublish" && action !== "delete") {
    return invalid({ action: action === undefined ? "required" : "invalid" });
  }
  if (!may(actor, action)) return refuse("denied");
  if (!isPrefixed(id, "t")) return refuse("missing");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  let fields: string | null = null;
  if (action === "edit" || (action === "publish" && input !== undefined)) {
    const checked = validateTerm(input);
    if ("errors" in checked) return invalid(checked.errors);
    fields = JSON.stringify(checked.fields);
  } else if (input !== undefined) return invalid({ term: "not_supported" });
  return call(actor, "SELECT souqak.change_term($1,$2::bigint,$3,$4::jsonb) AS answer",
    [id, revision, action, fields], one);
}

/** `term` is null when it was deleted; its history stays. */
export async function readTerm(actor: Actor, id: unknown) {
  if (!may(actor, "read")) return refuse("denied");
  if (!isPrefixed(id, "t")) return refuse("missing");
  return call(actor, "SELECT souqak.read_term($1) AS answer", [id],
    ({ term, uses, history }) => ({ term: term as Term | null, uses: uses as number, history }));
}

/** `input` is the search part of an address: kind, q, status, forOptions, parentId, from, until,
 * sort ("oldest", or left out for the newest first), page and size. */
export async function listTerms(actor: Actor, input: Record<string, unknown>) {
  if (!may(actor, "read")) return refuse("denied");
  const { note, text, only, errors, failed: wrong } = checker();
  only("", input, ["kind", "q", "status", "forOptions", "parentId", "from", "until", "sort", "page", "size"]);
  const given = (name: string) => text(name, input[name], 200);
  const kind = given("kind");
  if (kind === null) note("kind", "required");
  else if (!kinds.includes(kind)) note("kind", "invalid");
  const status = given("status");
  if (status !== null && status !== "draft" && status !== "published") note("status", "invalid");
  const forOptions = given("forOptions");
  if (forOptions !== null && forOptions !== "true" && forOptions !== "false") note("forOptions", "invalid");
  const parentId = given("parentId");
  if (parentId !== null && !isPrefixed(parentId, "t")) note("parentId", "invalid");
  const sort = given("sort");
  if (sort !== null && sort !== "oldest") note("sort", "invalid");
  const day = (name: string) => {
    const value = given(name);
    if (value !== null && !(/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z)?$/.test(value) && !Number.isNaN(Date.parse(value)))) {
      note(name, "invalid");
    }
    return value;
  };
  const number = (name: string, otherwise: number, most: number) => {
    const value = given(name) ?? String(otherwise);
    if (!/^[1-9][0-9]{0,5}$/.test(value) || Number(value) > most) note(name, "invalid");
    return Number(value);
  };
  const filters = { kind, q: given("q"), status, forOptions, parentId, from: day("from"), until: day("until"), sort,
    page: number("page", 1, 999_999), size: number("size", 20, 200) };
  if (wrong()) return invalid(errors);
  return call(actor, "SELECT souqak.list_terms($1::jsonb) AS answer", [JSON.stringify(filters)],
    ({ items, total }) => ({ items: items as (Term & { products?: number })[], total: total as number, page: filters.page, size: filters.size }));
}

/** `resolve` is `who.member` and `origin` the app's own address, both from lib/server/request.ts. */
export function createTaxonomy(
  resolve: (headers: Headers, store: string) => Actor | null | Promise<Actor | null>, origin: string) {
  return async function taxonomy(request: Request, store: string, id?: string): Promise<Response> {
    const stopped = stop(request, origin, ["GET", "POST"]);
    if (stopped) return stopped;
    try {
      // The body can arrive slowly, so who is asking is looked up after it.
      const input = request.method === "POST" ? await readJson(request) : null;
      if (!isId(store)) return send(refuse("missing"));
      const actor = await resolve(request.headers, store);
      if (!actor) return refuseRequest(401, "signed_out");
      if (input instanceof Response) return input;

      const search = Object.fromEntries(new URL(request.url).searchParams);
      if (!input) return send(id === undefined ? await listTerms(actor, search) : await readTerm(actor, id));
      const expected = id === undefined ? ["key", "term"] : ["action", "revision", "term"];
      const extra = [...Object.keys(search), ...Object.keys(input).filter(key => !expected.includes(key))];
      if (extra.length) return send(invalid(Object.fromEntries(extra.map(key => [key, "not_supported"]))));
      return id === undefined
        ? send(await createTerm(actor, input.term, input.key), 201)
        : send(await changeTerm(actor, id, input.action, input.revision, input.term));
    } catch (error) {
      return failed(error);
    }
  };
}
