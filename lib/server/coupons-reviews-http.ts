// What the coupon and review routes share: reading the fields, asking the database, answering. Server only.
import type { Query } from "./db.ts";
import { failed, readJson, refuse, send, stop, type Result } from "./route.ts";

export type FieldError =
  "required" | "invalid" | "too_long" | "not_supported" | "before_start" | "taken" | "unknown";
export type Fields = Record<string, FieldError>;

// Every word a database function or a check may say. `send` gives each its HTTP status.
const refusals = new Set([
  "invalid", "denied", "missing", "stale", "conflict", "active", "inactive", "ended",
  // Why a code gives this basket nothing.
  "too_many", "unknown", "not_started", "stopped", "used_up", "used_by_you", "below_minimum", "not_applicable",
  // Reviews.
  "not_received", "exists", "closed", "hidden", "answered", "own",
  "unavailable", "unconfirmed",
]);

export const invalid = (errors: Fields) => ({ ok: false, code: "invalid", errors }) as const;
export const no = <Code extends string>(code: Code) => ({ ok: false, code }) as const;

/** Runs one database function that returns `answer`. An error of the database itself goes on to the route. */
export async function ask<T, Code extends string>(query: Query, sql: string, values: unknown[]): Promise<Result<T, Code>> {
  const { rows } = await query(sql, values);
  const { outcome, fields, ...rest } = rows[0]!.answer as Record<string, unknown>;
  if (outcome === "ok") return { ok: true, value: rest as T };
  if (!refusals.has(outcome as string)) throw Error("Unexpected database answer");
  return fields ? invalid(fields as Fields) : { ok: false, code: outcome as Code, ...rest };
}

/** Cleans one field, or says what is wrong with it. */
export type Rule<T> = (value: unknown) => { value: T } | { error: FieldError };
type Read<R> = { [K in keyof R]: R[K] extends Rule<infer T> ? T : never };

/** Reads the fields named in `rules` and reports every wrong one, names it does not know included. */
export function readFields<R extends Record<string, Rule<unknown>>>(input: unknown, rules: R):
  { values: Read<R>; fields?: undefined } | { values?: undefined; fields: Fields } {
  const given = new Map(input && typeof input === "object" && !Array.isArray(input) ? Object.entries(input) : []);
  const values: [string, unknown][] = [];
  const errors: [string, FieldError][] = [];
  for (const key of given.keys()) if (!Object.hasOwn(rules, key)) errors.push([key, "not_supported"]);
  for (const [key, rule] of Object.entries(rules)) {
    const read = rule(given.get(key));
    if ("error" in read) errors.push([key, read.error]);
    else if (read.value !== undefined) values.push([key, read.value]);
  }
  // fromEntries defines own properties, so a key such as __proto__ is reported like any other.
  return errors.length ? { fields: Object.fromEntries(errors) } : { values: Object.fromEntries(values) as Read<R> };
}

const absent = (value: unknown) => value === undefined || value === null || value === "";

export const optional = <T>(rule: Rule<T>): Rule<T | undefined> => value =>
  absent(value) ? { value: undefined } : rule(value);

const required = <T>(rule: Rule<T>): Rule<T> => value => absent(value) ? { error: "required" } : rule(value);

export const oneOf = <const T extends string>(...words: T[]): Rule<T> => required<T>(value =>
  words.includes(value as T) ? { value: value as T } : { error: "invalid" });

export const matching = (pattern: RegExp): Rule<string> => required<string>(value =>
  typeof value === "string" && pattern.test(value) ? { value } : { error: "invalid" });

/** `lines` allows line breaks. Other control characters and broken text are refused. */
export const text = (limit: number, { lines = false } = {}): Rule<string> => value => {
  if (absent(value)) return { error: "required" };
  if (typeof value !== "string") return { error: "invalid" };
  const clean = value.replaceAll("\r\n", "\n").trim();
  if (!clean) return { error: "required" };
  if (/[\p{Cc}\p{Cs}\uFFFD]/u.test(lines ? clean.replaceAll("\n", "") : clean)) return { error: "invalid" };
  return clean.length > limit ? { error: "too_long" } : { value: clean };
};

export const whole = (from: number, to: number = Number.MAX_SAFE_INTEGER): Rule<number> => required<number>(value =>
  Number.isSafeInteger(value) && (value as number) >= from && (value as number) <= to
    ? { value: value as number } : { error: "invalid" });

/** A whole number in an address, where everything is text. */
export const wholeText = (from: number, to: number): Rule<number> => required<number>(value =>
  typeof value === "string" && /^[0-9]{1,9}$/.test(value) ? whole(from, to)(Number(value)) : { error: "invalid" });

const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 128 && idPattern.test(value);

/** Ids or slugs, each once, always in the same order. */
export const idList = (limit: number): Rule<string[]> => required<string[]>(value => {
  if (!Array.isArray(value) || !value.every(isId)) return { error: "invalid" };
  const each = [...new Set(value)].sort();
  if (!each.length) return { error: "required" };
  return each.length > limit ? { error: "too_long" } : { value: each };
});

export const uuid = matching(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
export const revision = matching(/^[1-9][0-9]{0,17}$/);
export const pages = { page: optional(wholeText(1, 100_000)), size: optional(wholeText(1, 100)) };

/** The checks before the work. `resolve` finds the person, or null when nobody is signed in. `work` reads the
 * fields and checks the permission. `origin` comes from the settings. */
export async function serve<P>(request: Request, origin: string, methods: readonly string[],
  resolve: (headers: Headers) => Promise<P | null>,
  work: (person: P, input: Record<string, unknown>) => Promise<Result<unknown> | Response>,
  { created = false } = {}): Promise<Response> {
  const stopped = stop(request, origin, methods);
  if (stopped) return stopped;
  try {
    let person = await resolve(request.headers);
    if (!person) return refuse(401, "signed_out");
    const reads = request.method === "GET";
    const { searchParams } = new URL(request.url);
    if (!reads && searchParams.size) return refuse(400, "invalid");
    const input = reads ? Object.fromEntries(searchParams) : await readJson(request);
    if (input instanceof Response) return input;
    // The session can end while a slow body is still arriving, so the person is looked up again.
    if (!reads) person = await resolve(request.headers);
    if (!person) return refuse(401, "signed_out");
    const result = await work(person, input);
    return result instanceof Response ? result : send(result, created && !reads ? 201 : 200);
  } catch (error) {
    return failed(error);
  }
}
