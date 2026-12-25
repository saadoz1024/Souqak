// What applications, staff review and support share: one database function per step, field
// checks, and the order of a route. The answers have the form of route.ts. Server only.
import type { Closed } from "./access-switches.ts";
import type { App } from "./request.ts";
import { isCommitUnknown, type Query } from "./db.ts";
import { failed, readJson, refuse as refuseRequest, send, stop } from "./route.ts";

// Every outcome a function may name. route.ts gives each its status.
const outcomes = new Set([
  "denied", "own", "beyond", "missing", "stale", "closed", "taken", "last", "reused", "unavailable", "unconfirmed",
  "uploads_closed", "not_ready", "last_owner", "expired", "undecided", "too_many", "store_stopped",
] as const);
export type Failure = typeof outcomes extends Set<infer Code> ? Code : never;

export type FieldError = "required" | "invalid" | "too_long" | "too_large" | "taken" | "not_supported" | "too_many" | "duplicate";
export type Errors = Record<string, FieldError>;

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; code: "invalid"; errors: Errors }
  | { ok: false; code: Failure | Closed; revision?: string; missing?: string[] };

export const refuse = (code: Failure) => ({ ok: false, code }) as const;
export const invalid = (errors: Errors) => ({ ok: false, code: "invalid", errors }) as const;

type Answer = Record<string, unknown>;

/** Runs one database function. It names the outcome itself; any other failure is "unavailable", or
 * "unconfirmed" when nobody knows whether it was saved: look before trying again. */
export async function ask<T>(query: Query, call: string, values: unknown[], pick: (answer: Answer) => T):
  Promise<Result<T>> {
  try {
    const { rows } = await query(`SELECT ${call} AS answer`, values);
    const answer = rows[0]?.answer as Answer | undefined;
    if (answer?.outcome === "ok") return { ok: true, value: pick(answer) };
    if (answer?.outcome === "invalid") return invalid(answer.fields as Errors);
    if (!outcomes.has(answer?.outcome as Failure)) return refuse("unavailable");
    return {
      ok: false, code: answer!.outcome as Failure,
      ...(typeof answer!.revision === "string" && { revision: answer!.revision }),
      ...(Array.isArray(answer!.missing) && { missing: answer!.missing as string[] }),
    };
  } catch (error) {
    if (isCommitUnknown(error)) return refuse("unconfirmed");
    // The text of a database error can quote what a person typed, so only its code is logged.
    console.error("A database call failed:", (error as { code?: unknown } | null)?.code);
    return refuse("unavailable");
  }
}

export function isId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 128 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

export function isRevision(value: unknown): value is string {
  return typeof value === "string" && /^[1-9][0-9]{0,17}$/.test(value);
}

export type Checked = { value: unknown } | { error: FieldError };
export type Check = (value: unknown) => Checked;

const absent = (value: unknown) => value === undefined || value === null || value === "";

/** Words that people write. `lines` allows line breaks, for the large boxes. */
export const words = (limit: number, lines = false): Check => value => {
  if (absent(value)) return { error: "required" };
  if (typeof value !== "string") return { error: "invalid" };
  const clean = value.replace(/\r\n?/g, "\n").trim();
  if (!clean) return { error: "required" };
  if (/[\p{Cc}\p{Cs}\uFFFD]/u.test(lines ? clean.replaceAll("\n", "") : clean)) return { error: "invalid" };
  return clean.length > limit ? { error: "too_long" } : { value: clean };
};

/** Numbers that are not amounts, such as a phone. Arabic digits, spaces and hyphens are fine. */
export const digits = (pattern: RegExp): Check => value => {
  if (absent(value)) return { error: "required" };
  if (typeof value !== "string") return { error: "invalid" };
  const plain = value.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) % 16)).replace(/[\s-]/g, "");
  return pattern.test(plain) ? { value: plain } : { error: "invalid" };
};

export const oneOf = (list: readonly string[]): Check => value =>
  absent(value) ? { error: "required" } : list.includes(value as string) ? { value } : { error: "invalid" };

export const optional = (check: Check): Check => value => absent(value) ? { value: undefined } : check(value);

/** Checks every field and names each wrong one. A field that is not listed is refused. */
export function fields(input: unknown, checks: Readonly<Record<string, Check>>):
  { value: Record<string, unknown> } | { errors: Errors } | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const given = new Map(Object.entries(input));
  const errors: [string, FieldError][] = [];
  const value: Record<string, unknown> = {};
  for (const key of given.keys()) if (!Object.hasOwn(checks, key)) errors.push([key, "not_supported"]);
  for (const [key, check] of Object.entries(checks)) {
    const checked = check(given.get(key));
    if ("error" in checked) errors.push([key, checked.error]);
    else if (checked.value !== undefined) value[key] = checked.value;
  }
  // fromEntries defines own properties, so a key such as __proto__ is reported like any other.
  return errors.length ? { errors: Object.fromEntries(errors) } : { value };
}

/** `takes` names what the request may carry: the search part of a GET, the body of a POST. */
export type Task<A> = Readonly<{
  takes?: readonly string[];
  run(who: A, input: Record<string, unknown>): Promise<Result<unknown>>;
}>;

const unknown = (keys: readonly string[]) => invalid(Object.fromEntries(keys.map(key => [key, "not_supported" as const])));

/** `who` picks the person, member or staff from the checked session. Without a database: 404. */
export async function serve<A>(app: App | null, request: Request, who: (app: App) => Promise<A | null>,
  tasks: Readonly<{ GET?: Task<A>; POST?: Task<A> }>): Promise<Response> {
  if (!app) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const stopped = stop(request, app.origin, Object.keys(tasks));
  if (stopped) return stopped;

  try {
    const actor = await who(app);
    if (!actor) return refuseRequest(401, "signed_out");
    const task = tasks[request.method as "GET" | "POST"]!;
    const search = [...new URL(request.url).searchParams];
    let input: Record<string, unknown> = Object.fromEntries(search);
    if (request.method === "POST") {
      if (search.length) return send(unknown(search.map(([key]) => key)));
      const body = await readJson(request);
      if (body instanceof Response) return body;
      input = body;
    } else if (Object.keys(input).length !== search.length) return refuseRequest(400, "invalid");
    const extra = Object.keys(input).filter(key => !task.takes?.includes(key));
    return send(extra.length ? unknown(extra) : await task.run(actor, input));
  } catch (error) {
    return failed(error);
  }
}
