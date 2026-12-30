// Manufacturing requests between a supplier and factories. Server only.
//
// This file checks the permission and the input, and gives each wrong field its own code. The
// functions in db/migrations/2026-12-24-20-manufacturing.sql check the permission again and decide
// whether the step is possible now.
import { lengthOf, readable } from "../manufacturing-text.ts";
import { permits } from "../membership.ts";
import { isCommitUnknown } from "./db.ts";
import type { SavedFile } from "./files.ts";
import type { Member } from "./request.ts";
import { failed, readJson, refuse as answerRefusal, stop } from "./route.ts";

export type Side = "supplier" | "factory";
export type Label = { ar: string; en: string };

/** What the supplier wants made. Null means not filled in. Nothing is calculated from speed. */
export type Specification = {
  category: Label | null;
  productType: Label | null;
  sku: string | null;
  quantity: number | null;
  color: Label | null;
  sizes: string | null;
  print: Label | null;
  fabric: Label | null;
  notes: string | null;
  speed: "economy" | "normal" | "fast" | null;
  packaging: "none" | "custom" | "basic" | null;
  requirements: string | null;
  wishedOn: string | null;
  picture: string | null;
  /** Ids of the other files piece 7 has at the request. Null when the person may not see the files.
   * Naming a draft of your own in `files` or `picture` attaches it. A file is removed through /api/files. */
  files: string[] | null;
};

export type Batch = {
  id: string;
  number: number;
  status: "planned" | "started" | "ready" | "handed_over" | "received" | "dropped";
  revision: string;
  quantity: number;
  plannedOn: string;
  /** `line` is the factory's own and is left out for the supplier. */
  steps: {
    number: number; name: Label; line?: string | null;
    startsOn: string; endsOn: string; startedAt: string | null; finishedAt: string | null;
  }[];
  handed: number | null;
  handedAt: string | null;
  handoverNotes: string | null;
  accepted: number | null;
  damaged: number | null;
  missing: number | null;
  receivedAt: string | null;
  receiptNotes: string | null;
};

/** One factory's copy with its answer. */
export type Offer = {
  id: string;
  status: "new" | "review" | "ready" | "quoted" | "accepted" | "production" | "completed" | "rejected" | "closed";
  revision: string;
  factory: { id: string; name: Label; city: Label; leadDays: number; minimumUnits: number };
  sentAt: string;
  reason: string | null;
  quote: {
    quantity: number; totalMinor: number; currency: "SAR"; readyOn: string; notes: string | null;
    at: string; validUntil: string | null;
  } | null;
  acceptedAt: string | null;
  finishedAt: string | null;
  /** Agreed units that are neither accepted nor in a batch under way. */
  unplanned: number | null;
  /** The day the open batches will be ready, beside the agreed `quote.readyOn`. */
  plannedOn: string | null;
  batches: Batch[];
};

/** `actor` is null for a step of the other side. */
export type TimelineLine = {
  offer: string | null; side: Side; actor: string | null; action: string; at: string; detail: Record<string, unknown>;
};

export type SupplierRequest = {
  id: string;
  number: string;
  status: "draft" | "sent" | "accepted" | "completed" | "cancelled";
  revision: string;
  createdAt: string;
  sentAt: string | null;
  specification: Specification;
  /** Only in a draft: the factories it would go to. */
  factories: ({ id: string; available: boolean } & Partial<Offer["factory"]>)[] | null;
  offers: Offer[];
  timeline: TimelineLine[];
};

/** `id` is the id of this factory's copy. Nothing says whether others were asked. */
export type FactoryRequest = Offer & {
  number: string;
  /** From the supplier's approved public profile. Null when it had none. */
  trader: { id: string; name: Label; city: Label; category: Label; rating: number } | null;
  specification: Specification;
  timeline: TimelineLine[];
};

export type FieldError = "required" | "invalid" | "too_long" | "too_many" | "repeated" | "not_supported"
  | "too_high" | "past" | "order" | "started" | "unavailable";
export type Errors = Record<string, FieldError>;

const statuses = {
  denied: 403, missing: 404, stale: 409, reused: 409, status: 409, order: 409, busy: 409, expired: 409,
  under_way: 409, nothing_received: 409, unavailable: 503, unconfirmed: 503,
} as const;
type Failure = keyof typeof statuses;

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; code: "invalid"; errors: Errors }
  /** details: revision for stale, status for status, step for order; field, line and freeOn for busy. */
  | { ok: false; code: Failure; details?: Record<string, unknown> };

const invalid = (errors: Errors) => ({ ok: false, code: "invalid", errors }) as const;
const refuse = (code: Failure) => ({ ok: false, code }) as const;

// ---------- input ----------

type Fail = (path: string, error: FieldError) => void;
/** Returns the clean value, or reports what is wrong with it. */
type Check = (value: unknown, path: string, fail: Fail) => unknown;
type Fields = Record<string, Check>;

const text = (limit: number, lines = false): Check => (value, path, fail) => {
  if (typeof value !== "string") return fail(path, "invalid");
  const clean = value.replace(/\r\n?/g, "\n");
  if (/[\p{Cc}\p{Cs}\ufffd]/u.test(lines ? clean.replaceAll("\n", "") : clean)) return fail(path, "invalid");
  return lengthOf(clean) > limit ? fail(path, "too_long") : clean;
};

const whole = (least: number, most: number): Check => (value, path, fail) => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < least) return fail(path, "invalid");
  return value > most ? fail(path, "too_high") : value;
};

const matching = (pattern: RegExp, limit = 80): Check => (value, path, fail) =>
  typeof value === "string" && value.length <= limit && pattern.test(value) ? value : fail(path, "invalid");

const oneOf = (...choices: string[]): Check => (value, path, fail) =>
  choices.includes(value as string) ? value : fail(path, "invalid");

const day: Check = (value, path, fail) => {
  if (typeof value !== "string" || !/^2[01]\d\d-\d\d-\d\d$/.test(value)) return fail(path, "invalid");
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : fail(path, "invalid");
};

const list = (check: Check, most: number, unique = true): Check => (value, path, fail) => {
  if (!Array.isArray(value)) return fail(path, "invalid");
  if (value.length > most) return fail(path, "too_many");
  return value.map((item, index) => unique && value.indexOf(item) !== index
    ? fail(`${path}.${index}`, "repeated") : check(item, `${path}.${index}`, fail));
};

/** Unknown fields are refused. An empty field is left out, or reported when it is required. */
const record = (fields: Fields, required: readonly string[] = []): Check => (value, path, fail) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail(path, "invalid");
  const at = (key: string) => (path ? `${path}.${key}` : key);
  for (const key of Object.keys(value)) if (!Object.hasOwn(fields, key)) fail(at(key), "not_supported");
  const clean: Record<string, unknown> = {};
  for (const [key, check] of Object.entries(fields)) {
    const raw = Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
    const given = typeof raw === "string" ? raw.trim() : raw;
    if (given !== undefined && given !== null && given !== "") clean[key] = check(given, at(key), fail);
    else if (required.includes(key)) fail(at(key), "required");
  }
  return clean;
};

const slug = matching(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const uuid = matching(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
const file = matching(/^f-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const label = record({ ar: text(120), en: text(120) }, ["ar", "en"]);
const units = whole(1, 10_000_000);
const notes = text(2000, true);
const draftLabels = ["category", "productType", "color", "print", "fabric"] as const;

/** A draft may be incomplete. The database says what is missing when it is sent. */
const draft: Fields = {
  factories: list(slug, 10), category: label, productType: label, sku: text(64), picture: file, files: list(file, 20),
  quantity: units, color: label, sizes: text(120), print: label, fabric: label, notes,
  speed: oneOf("economy", "normal", "fast"), packaging: oneOf("none", "custom", "basic"),
  requirements: notes, wishedOn: day,
};

type Step = { permission: string; fields?: Fields; optional?: readonly string[] };
const planned = list(record({ name: label, line: text(60), startsOn: day, endsOn: day },
  ["name", "startsOn", "endsOn"]), 20, false);

const sides = {
  supplier: {
    read: "supplier.manufacturing.read",
    sql: { list: "list_requests", read: "read_request", change: "change_request" },
    status: ["draft", "sent", "accepted", "completed", "cancelled"],
    steps: {
      create: { permission: "supplier.manufacturing.write", fields: draft, optional: Object.keys(draft) },
      edit: { permission: "supplier.manufacturing.write", fields: draft, optional: Object.keys(draft) },
      delete: { permission: "supplier.manufacturing.write" },
      send: { permission: "supplier.manufacturing.send" },
      withdraw: { permission: "supplier.manufacturing.send" },
      accept: { permission: "supplier.manufacturing.accept", fields: { offer: uuid } },
      receive: {
        permission: "supplier.manufacturing.receive", optional: ["notes"],
        fields: { batch: uuid, accepted: whole(0, 10_000_000), damaged: whole(0, 10_000_000), notes },
      },
      end: { permission: "supplier.manufacturing.receive" },
    } as Record<string, Step>,
  },
  factory: {
    read: "factory.request.read",
    sql: { list: "list_offers", read: "read_offer", change: "change_offer" },
    // The four groups of the list, then the exact states.
    status: ["new", "progress", "completed", "cancelled",
      "review", "ready", "quoted", "accepted", "production", "rejected", "closed"],
    steps: {
      review: { permission: "factory.request.quote" },
      ready: { permission: "factory.request.quote" },
      quote: {
        permission: "factory.request.quote", optional: ["notes"],
        fields: { quantity: units, totalMinor: whole(1, Number.MAX_SAFE_INTEGER), currency: oneOf("SAR"), readyOn: day, notes },
      },
      reject: { permission: "factory.request.reject", fields: { reason: text(500, true) } },
      plan: {
        permission: "factory.production.plan", optional: ["batch"],
        fields: { batch: uuid, quantity: units, steps: planned },
      },
      start: { permission: "factory.production.progress", fields: { batch: uuid, step: whole(1, 1000) } },
      finish: { permission: "factory.production.progress", fields: { batch: uuid, step: whole(1, 1000) } },
      handover: {
        permission: "factory.production.handover", optional: ["notes"],
        fields: { batch: uuid, quantity: units, notes },
      },
    } as Record<string, Step>,
  },
} as const;

/** Checks one input against its fields. Only errors or only clean fields come back. */
function check(input: unknown, fields: Fields, required: readonly string[]):
  { errors: Errors } | { fields: Record<string, unknown> } {
  const errors: [string, FieldError][] = [];
  const clean = record(fields, required)(input, "", (path, error) => { errors.push([path || "request", error]); });
  // fromEntries defines own properties, so a key such as __proto__ is reported like any other.
  return errors.length ? { errors: Object.fromEntries(errors) } : { fields: clean as Record<string, unknown> };
}

// ---------- work ----------

function may(actor: Member, permission: string) {
  return permits({ userId: actor.accountId, merchantId: actor.merchantId },
    actor.memberships, permission, actor.merchantId);
}

async function call<T>(actor: Member, name: string, types: string, values: unknown[],
  pick: (answer: Record<string, unknown>) => T): Promise<Result<T>> {
  try {
    const { rows } = await actor.query(`SELECT manufacturing.${name}(${types}) AS answer`, values);
    const { outcome, ...rest } = (rows[0]?.answer ?? {}) as Record<string, unknown>;
    if (outcome === "ok") return { ok: true, value: pick(rest) };
    if (outcome === "invalid") return invalid(rest.errors as Errors);
    if (typeof outcome !== "string" || !Object.hasOwn(statuses, outcome)) return refuse("unavailable");
    return { ok: false, code: outcome as Failure, ...(Object.keys(rest).length && { details: rest }) };
  } catch (error) {
    // Database detail stays out of the answer. A lost commit reply is ambiguous: send the same key again.
    // Only a write can be "saved or not".
    return refuse(name.startsWith("change_") && isCommitUnknown(error) ? "unconfirmed" : "unavailable");
  }
}

const plain = (query: URLSearchParams): Check => (value, path, fail) =>
  query.getAll(path).length > 1 ? fail(path, "repeated") : text(100)(value, path, fail);

/** status, q, month (YYYY-MM) and page, and sku for a factory. */
export async function listManufacturing(side: Side, actor: Member, query: URLSearchParams):
  Promise<Result<Record<string, unknown>>> {
  if (!may(actor, sides[side].read)) return refuse("denied");
  const once = plain(query);
  const and = (next: Check): Check => (value, path, fail) =>
    once(value, path, fail) === undefined ? undefined : next(value, path, fail);
  const checked = check(Object.fromEntries(query), {
    status: and(oneOf(...sides[side].status)), q: once, month: and(matching(/^2[01]\d\d-(?:0[1-9]|1[0-2])$/)),
    page: and(matching(/^[1-9]\d{0,4}$/)), ...(side === "factory" && { sku: and(text(64)) }),
  }, []);
  if ("errors" in checked) return invalid(checked.errors);
  // People type the number as they see it on the screen: #1024.
  const q = (checked.fields.q as string | undefined)?.replace(/^#/, "");
  return call(actor, sides[side].sql.list, "$1,$2::jsonb",
    [actor.merchantId, JSON.stringify({ ...checked.fields, q: q || undefined })], answer => answer);
}

export async function readManufacturing<S extends Side>(side: S, actor: Member, id: unknown):
  Promise<Result<S extends "supplier" ? SupplierRequest : FactoryRequest>> {
  if (!may(actor, sides[side].read)) return refuse("denied");
  if ("errors" in check({ id }, { id: uuid }, ["id"])) return refuse("missing");
  return call(actor, sides[side].sql.read, "$1,$2::uuid", [actor.merchantId, id],
    answer => answer.request as S extends "supplier" ? SupplierRequest : FactoryRequest);
}

/** What the person may see of the files at a request, the main picture first. The database asks again for each file, and
 * one that is gone by now is left out. Null when the person may not see the files. */
export async function readRequestFiles(actor: Member, { picture, files }: Specification):
  Promise<Pick<SavedFile, "id" | "name" | "bytes">[] | null> {
  if (!files) return null;
  const ids = picture ? [picture, ...files] : files;
  const found = await Promise.all(ids.map(async id => {
    const { rows } = await actor.query("SELECT souqak.open_file($1) #> '{file}' AS file", [id]);
    return rows[0]!.file as SavedFile | null;
  }));
  // Only what the page shows, so that nothing else reaches the browser.
  return found.flatMap(file => file ? [{ id: file.id, name: file.name, bytes: file.bytes }] : []);
}

/** `id` is null only to create a draft. input holds action, key, revision and the fields of the action.
 * The key names one click: sending it again returns the current state and does nothing twice.
 * The answer is null after deleting a draft, and only id, number, status and revision for
 * somebody who may act but not read. */
export async function changeManufacturing(side: Side, actor: Member, id: unknown, input: unknown):
  Promise<Result<SupplierRequest | FactoryRequest | null>> {
  const { action: given, ...rest } = (input ?? {}) as Record<string, unknown>;
  const action = id === null ? "create" : given;
  const { steps, sql } = sides[side];
  if (typeof action !== "string" || !Object.hasOwn(steps, action) || (action === "create") !== (id === null)
    || (id === null && given !== undefined)) return invalid({ action: given === undefined ? "required" : "invalid" });
  const step = steps[action]!;
  if (!may(actor, step.permission)) return refuse("denied");
  if (id !== null && "errors" in check({ id }, { id: uuid }, ["id"])) return refuse("missing");

  const own = step.fields ?? {};
  const always: Fields = { key: uuid, ...(id !== null && { revision: matching(/^[1-9]\d{0,17}$/) }) };
  const checked = check(rest, { ...always, ...own },
    [...Object.keys(always), ...Object.keys(own).filter(name => !step.optional?.includes(name))]);
  if ("errors" in checked) return invalid(checked.errors);
  const { key, revision = null, ...fields } = checked.fields;

  const errors: Errors = {};
  if (side === "supplier" && (action === "create" || action === "edit")) {
    const unreadable: Record<string, string[]> = {};
    for (const field of draftLabels) {
      const pair = fields[field] as Label | undefined;
      if (!pair) continue;
      const missing = (["ar", "en"] as const).filter(language => !readable(pair[language]));
      if (missing.length) unreadable[field] = missing;
    }
    // Only the write transaction can distinguish a new label from an unchanged older one or a replay.
    if (Object.keys(unreadable).length) fields.unreadableLabels = unreadable;
  }
  if (action === "plan") {
    const wanted = fields.steps as { startsOn: string; endsOn: string }[];
    if (!wanted.length) errors.steps = "required";
    wanted.forEach((one, index) => { if (one.endsOn < one.startsOn) errors[`steps.${index}.endsOn`] = "order"; });
  }
  if (Object.keys(errors).length) return invalid(errors);
  return call(actor, sql.change, "$1,$2::uuid,$3::uuid,$4,$5::bigint,$6::jsonb",
    [actor.merchantId, key, id, action, revision, JSON.stringify(fields)],
    answer => (answer.request ?? null) as SupplierRequest | FactoryRequest | null);
}

// ---------- requests ----------

function reply<T>(result: Result<T>, created = false) {
  if (result.ok) return Response.json({ result: result.value }, { status: created ? 201 : 200,
    headers: { "Cache-Control": "no-store" } });
  if (result.code === "invalid") return answerRefusal(400, result.code, { fields: result.errors });
  return answerRefusal(statuses[result.code], result.code, "details" in result ? result.details : undefined);
}

/** `resolve` answers who is asking for this store, from the checked session. `origin` comes from the
 * settings, never from a request header. */
export function createManufacturing(side: Side,
  resolve: (headers: Headers) => Promise<Member | null>, origin: string) {
  return async function manufacturing(request: Request, store: string, id?: string): Promise<Response> {
    const stopped = stop(request, origin, side === "factory" && id === undefined ? ["GET"] : ["GET", "POST"]);
    if (stopped) return stopped;
    try {
      const member = await resolve(request.headers);
      if (!member) return answerRefusal(401, "signed_out");
      if (member.merchantId !== store) return answerRefusal(403, "denied");
      const query = new URL(request.url).searchParams;
      const write = request.method === "POST";
      if (!write && id === undefined) return reply(await listManufacturing(side, member, query));
      if (query.size) return answerRefusal(400, "invalid");
      if (!write) return reply(await readManufacturing(side, member, id));
      const input = await readJson(request);
      if (input instanceof Response) return input;
      // A slow upload gives time to sign out or to lose a permission.
      const current = await resolve(request.headers);
      if (!current) return answerRefusal(401, "signed_out");
      if (current.accountId !== member.accountId || current.merchantId !== store) return answerRefusal(403, "denied");
      return reply(await changeManufacturing(side, current, id ?? null, input), id === undefined);
    } catch (error) {
      return failed(error);
    }
  };
}
