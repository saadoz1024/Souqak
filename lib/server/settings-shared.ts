// Shared by the store settings and the stored content: field rules, the call to the database and the
// checks every request passes. Server only.
import type { Text } from "../catalog.ts";
import { catalogEntries, publicCatalogSql } from "../database-contract.ts";
import { isCommitUnknown, type Query } from "./db.ts";

export type FieldError =
  | "required" | "invalid" | "too_long" | "too_many" | "not_supported" | "taken" | "duplicate";
export type Errors = Record<string, FieldError>;
/** `unconfirmed`: saved or not, nobody knows. The person looks before trying again. */
export type Failure =
  | "denied" | "missing" | "stale" | "published" | "in_use" | "unconfirmed" | "unavailable";
export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; code: "invalid"; errors: Errors }
  | { ok: false; code: Failure; revision?: string };
export type Fields = Record<string, unknown>;

export const invalid = (errors: Errors) => ({ ok: false, code: "invalid", errors }) as const;
export const refuse = (code: Failure) => ({ ok: false, code }) as const;

// ---------------------------------------------------------------- Field rules

/** A rule answers the cleaned value, or errors by path. The empty path is the field itself. */
export type Checked = { value: unknown } | { errors: Errors };
export type Rule = (raw: unknown) => Checked;

const ok = (value: unknown): Checked => ({ value });
const wrong = (code: FieldError): Checked => ({ errors: { "": code } });
const isEmpty = (raw: unknown) =>
  raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "");

export const required = (rule: Rule): Rule => raw => isEmpty(raw) ? wrong("required") : rule(raw);
export const optional = (rule: Rule, fallback: unknown = null): Rule =>
  raw => isEmpty(raw) ? ok(fallback) : rule(raw);
export const matching = (pattern: RegExp): Rule => raw =>
  typeof raw === "string" && pattern.test(raw.trim()) ? ok(raw.trim()) : wrong("invalid");
export const oneOf = (...names: readonly string[]): Rule => raw =>
  typeof raw === "string" && names.includes(raw) ? ok(raw) : wrong("invalid");
export const yesNo: Rule = raw => typeof raw === "boolean" ? ok(raw) : wrong("invalid");
export const whole = (min: number, max: number = Number.MAX_SAFE_INTEGER): Rule => raw =>
  typeof raw === "number" && Number.isSafeInteger(raw) && raw >= min && raw <= max ? ok(raw) : wrong("invalid");
export const between = (min: number, max: number): Rule => raw =>
  typeof raw === "number" && raw >= min && raw <= max ? ok(raw) : wrong("invalid");

/** Text that people write. Invisible direction marks come along when text is pasted, so they go. */
export const text = (limit: number, lines = false): Rule => raw => {
  if (typeof raw !== "string") return wrong("invalid");
  const value = raw.replace(/[\p{Bidi_Control}\uFEFF]/gu, "").replace(/\r\n?/g, "\n").trim();
  if (/[\p{Cs}\uFFFD]/u.test(value) || (lines ? /[^\P{Cc}\n\t]/u : /\p{Cc}/u).test(value)) return wrong("invalid");
  return value.length > limit ? wrong("too_long") : ok(value);
};

export const slug = matching(/^(?=.{1,80}$)[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const country = matching(/^[A-Z]{2}$/);
export const phone: Rule = raw => typeof raw === "string"
  ? matching(/^\+[1-9][0-9]{6,14}$/)(raw.replace(/[\s()-]/g, "")) : wrong("invalid");
export const email = matching(/^(?=.{3,254}$)[^\s@]+@[^\s@]+\.[^\s@]+$/);

/** Checks an object field by field and reports every wrong one. `partial` leaves absent fields out. */
export const shape = (rules: Record<string, Rule>, partial = false): Rule => raw => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return wrong("invalid");
  const given = new Map(Object.entries(raw));
  const errors: [string, FieldError][] = [];
  const values: [string, unknown][] = [];
  for (const key of given.keys()) if (!Object.hasOwn(rules, key)) errors.push([key, "not_supported"]);
  for (const [key, rule] of Object.entries(rules)) {
    if (partial && !given.has(key)) continue;
    const checked = rule(given.get(key));
    if ("value" in checked) values.push([key, checked.value]);
    else for (const [path, code] of Object.entries(checked.errors)) errors.push([path ? `${key}.${path}` : key, code]);
  }
  // fromEntries defines own properties, so a key such as __proto__ is reported like any other.
  return errors.length ? { errors: Object.fromEntries(errors) } : ok(Object.fromEntries(values));
};

export const list = (rule: Rule, limit: number): Rule => raw => {
  if (!Array.isArray(raw)) return wrong("invalid");
  if (raw.length > limit) return wrong("too_many");
  const errors: [string, FieldError][] = [];
  const values = raw.map((item, place) => {
    const checked = rule(item);
    if ("value" in checked) return checked.value;
    for (const [path, code] of Object.entries(checked.errors)) errors.push([path ? `${place}.${path}` : `${place}`, code]);
  });
  if (errors.length) return { errors: Object.fromEntries(errors) };
  const seen = new Set(values.map(value => JSON.stringify(value)));
  return seen.size === values.length ? ok(values) : wrong("duplicate");
};

/** Arabic and English. The vendor's forms show one box, so one language is enough there. */
export const eitherLanguage = (limit: number, lines = false): Rule => raw => {
  const one = optional(text(limit, lines), "");
  const checked = shape({ ar: one, en: one })(raw);
  if ("errors" in checked) return checked;
  const { ar, en } = checked.value as Text;
  return ar || en ? checked : wrong("required");
};
export const bothLanguages = (limit: number, lines = false): Rule =>
  shape({ ar: required(text(limit, lines)), en: required(text(limit, lines)) });

/** A rule for the whole object, asked only once every field is right. */
export const also = (rule: Rule, look: (value: Fields) => Errors): Rule => raw => {
  const checked = rule(raw);
  if ("errors" in checked) return checked;
  const errors = look(checked.value as Fields);
  return Object.keys(errors).length ? { errors } : checked;
};

export function check(rule: Rule, raw: unknown, name: string): { value: Fields } | { errors: Errors } {
  const checked = isEmpty(raw) ? wrong("required") : rule(raw);
  if ("value" in checked) return { value: checked.value as Fields };
  return { errors: Object.fromEntries(Object.entries(checked.errors).map(([path, code]) => [path || name, code])) };
}

/** The version a person was looking at. 0 stands for "nothing saved yet". */
export const isRevision = (value: unknown): value is string =>
  typeof value === "string" && /^(?:0|[1-9][0-9]{0,15})$/.test(value);
export const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
/** Made by the browser once per form, so that a double click makes one row. */
export const isKey = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);

/** What a visitor reads: the other language where one is empty. */
export function shown(value: unknown): Text | null {
  const { ar, en } = (value ?? {}) as Partial<Text>;
  return ar || en ? { ar: ar || en!, en: en || ar! } : null;
}

// ---------------------------------------------------------------- Database

export const toColumns = (fields: Fields): Fields => Object.fromEntries(Object.entries(fields)
  .map(([key, value]) => [key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`), value]));

/** Names as in the rest of the API, versions as text, times in UTC. The store is known to the caller. */
export const fromColumns = (row: Fields): Fields => Object.fromEntries(Object.entries(row)
  .filter(([key]) => key !== "merchant_id")
  .map(([key, value]) => [key.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase()),
    key === "revision" ? String(value) : key.endsWith("_at") ? utc(value) : value]));

export const utc = (value: unknown) => typeof value === "string" ? new Date(value).toISOString() : null;

export const lines = (value: unknown) =>
  (value as Fields[]).map(line => ({ ...line, at: utc(line.at) }));

const failures: ReadonlySet<unknown> = new Set(["denied", "missing", "stale", "published", "in_use"]);
const fieldOutcomes: ReadonlySet<unknown> = new Set(["taken", "too_many", "duplicate"]);

/** Runs one statement that answers `{ outcome, ... }`. `field` is where a refused value is shown. */
export async function call<T>(query: Query, sql: string, values: unknown[], pick: (answer: Fields) => T,
  field = ""): Promise<Result<T>> {
  try {
    const { rows } = await query(sql, values);
    const answer = rows[0]?.answer as Fields | undefined;
    if (rows.length !== 1 || !answer) return refuse("unavailable");
    const { outcome, revision } = answer;
    if (outcome === "ok") return { ok: true, value: pick(answer) };
    if (outcome === "incomplete")
      return invalid(Object.fromEntries((answer.fields as string[]).map(name => [name, "required" as const])));
    if (fieldOutcomes.has(outcome)) return invalid({ [field]: outcome as FieldError });
    if (!failures.has(outcome)) return refuse("unavailable");
    return { ok: false, code: outcome as Failure, ...(typeof revision === "string" && { revision }) };
  } catch (error) {
    // Database detail stays out of the answer.
    return refuse(isCommitUnknown(error) ? "unconfirmed" : "unavailable");
  }
}

/** Cards of products that are public at this moment, in the order given. */
export async function productCards(guest: Query, slugs: readonly string[]) {
  if (!slugs.length) return [];
  const { rows } = await guest(`SELECT * FROM (${publicCatalogSql}) c WHERE c.slug = ANY($1::text[])`, [slugs]);
  return catalogEntries(rows, slugs).map(({ published: _, activeStore: __, ...card }) => card);
}

// ---------------------------------------------------------------- Requests

const headers = { "Cache-Control": "no-store" };
const statuses: Record<Failure, number> = {
  denied: 403, missing: 404, stale: 409, published: 409, in_use: 409, unconfirmed: 503, unavailable: 503,
};
export const failure = (status: number, extra?: Record<string, string>) =>
  new Response(null, { status, headers: { ...headers, ...extra } });

export function reply<T>(result: Result<T>, created = false) {
  if (result.ok) return Response.json({ result: result.value }, { status: created ? 201 : 200, headers });
  if (result.code === "invalid")
    return Response.json({ error: result.code, fields: result.errors }, { status: 400, headers });
  return Response.json({ error: result.code, ...(result.revision && { revision: result.revision }) },
    { status: statuses[result.code], headers });
}

const bodyLimit = 131_072;
async function readJson(request: Request): Promise<Fields | null> {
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

/** The order of docs/CODE-STYLE.md: method, own site, signed in, readable input, then the work.
 * `origin` is configured. Never derive it from a request header. */
export async function receive<Asker>(request: Request, origin: string, methods: readonly string[],
  resolve: () => Promise<Asker | null>, work: (asker: Asker, input: Fields | null) => Promise<Response>,
): Promise<Response> {
  if (!methods.includes(request.method)) return failure(405, { Allow: methods.join(", ") });
  const write = request.method === "POST";
  const sent = request.headers.get("origin");
  if (request.headers.get("host") !== new URL(origin).host || ((write || sent !== null) && sent !== origin))
    return failure(403);
  try {
    const asker = await resolve();
    if (!asker) return failure(401);
    if (!write) return await work(asker, null);
    if (new URL(request.url).search) return failure(400);
    if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
      return failure(415);
    const input = await readJson(request);
    return input ? await work(asker, input) : failure(400);
  } catch {
    return failure(503);
  }
}

/** Reports keys the action does not know, so that a typing mistake in a screen is never ignored. */
export function unexpected(input: Fields, ...known: readonly string[]): Errors | null {
  const extra = Object.keys(input).filter(key => !known.includes(key));
  return extra.length ? Object.fromEntries(extra.map(key => [key, "not_supported" as const])) : null;
}

/** The search part of a public address, or null when it holds something unknown or twice. */
export function searchOf(request: Request, ...known: readonly string[]): Record<string, string> | null {
  const search = new URL(request.url).searchParams;
  const found = [...search.entries()];
  return found.every(([key]) => known.includes(key)) && new Set(search.keys()).size === found.length
    ? Object.fromEntries(found) : null;
}
