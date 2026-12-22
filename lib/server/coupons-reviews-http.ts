// What the coupon and review routes share: reading the input, asking the database, answering. Server only.
import { isCommitUnknown, type Query } from "./db.ts";

export type FieldError =
  "required" | "invalid" | "too_long" | "not_supported" | "before_start" | "taken" | "unknown";
export type Fields = Record<string, FieldError>;

// Every way to say no. The screens translate the word, the number is the HTTP status.
const refusals = {
  invalid: 400, denied: 403, missing: 404, unknown: 404,
  // Somebody else was first, or it is not possible in this state.
  stale: 409, conflict: 409, active: 409, inactive: 409,
  // Why a code gives this basket nothing.
  not_started: 409, ended: 409, stopped: 409, used_up: 409, used_by_you: 409,
  below_minimum: 409, not_applicable: 409,
  unavailable: 503,
  // The change may be saved or not. The person checks before trying again.
  unconfirmed: 503,
} as const;

/** The checks on the server and the functions in the database all answer in this shape. */
export type Answer<T = object> =
  | { outcome: "ok" } & T
  | { outcome: keyof typeof refusals; fields?: Fields };

/** Runs one database function that returns `answer`. */
export async function ask<T>(query: Query, sql: string, values: unknown[]): Promise<Answer<T>> {
  try {
    const { rows } = await query(sql, values);
    const answer = rows[0]?.answer as Answer<T> | undefined;
    if (answer && (answer.outcome === "ok" || Object.hasOwn(refusals, answer.outcome))) return answer;
    console.error("Coupons and reviews: unexpected database answer");
    return { outcome: "unavailable" };
  } catch (error) {
    // The code only. A database message can quote what a person wrote.
    console.error("Coupons and reviews: database error", (error as { code?: unknown } | null)?.code);
    return { outcome: isCommitUnknown(error) ? "unconfirmed" : "unavailable" };
  }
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

const headers = { "Cache-Control": "no-store" };
const bodyLimit = 65536;

export const refuse = (status: number, extra?: Record<string, string>) =>
  new Response(null, { status, headers: { ...headers, ...extra } });

function reply({ outcome, ...rest }: Answer, created: boolean) {
  return outcome === "ok"
    ? Response.json(rest, { status: created ? 201 : 200, headers })
    : Response.json({ error: outcome, ...rest }, { status: refusals[outcome], headers });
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

/** The checks before the work, in the order of docs/CODE-STYLE.md. `work` reads the fields and checks the
 * permission. `resolve` finds the person, or null when nobody is signed in. `origin` comes from the settings. */
export async function serve<P>(request: Request, origin: string, methods: readonly string[],
  resolve: (headers: Headers) => Promise<P | null>,
  work: (person: P, input: Record<string, unknown>) => Promise<Answer>, { created = false } = {}): Promise<Response> {
  if (!methods.includes(request.method)) return refuse(405, { Allow: methods.join(", ") });
  const write = request.method !== "GET";
  const sent = request.headers.get("origin");
  if (request.headers.get("host") !== new URL(origin).host || ((write || sent !== null) && sent !== origin))
    return refuse(403);
  try {
    const person = await resolve(request.headers);
    if (!person) return refuse(401);
    const { searchParams } = new URL(request.url);
    if (!write) return reply(await work(person, Object.fromEntries(searchParams)), false);
    if (searchParams.size) return refuse(400);
    if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
      return refuse(415);
    const input = await readJson(request);
    if (!input) return refuse(400);
    // The session can end while a slow body is still arriving, so the person is looked up again.
    const still = await resolve(request.headers);
    return still ? reply(await work(still, input), created) : refuse(401);
  } catch {
    return refuse(503);
  }
}
