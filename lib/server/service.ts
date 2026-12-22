// What applications, staff review and support share: answers, text checks, and the checks a
// route makes before any work. Server only.
import type { App } from "./request.ts";
import { isCommitUnknown, type Query } from "./db.ts";

const statuses = {
  denied: 403, own: 403, beyond: 403, missing: 404, stale: 409, closed: 409, taken: 409, last: 409,
  unavailable: 503, unconfirmed: 503,
} as const;
export type Failure = keyof typeof statuses;

export type FieldError = "required" | "invalid" | "too_long" | "too_large" | "taken" | "not_supported";
export type Errors = Record<string, FieldError>;

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; code: "invalid"; errors: Errors }
  | { ok: false; code: Failure; revision?: string };

export const refuse = (code: Failure) => ({ ok: false, code }) as const;
export const invalid = (errors: Errors) => ({ ok: false, code: "invalid", errors }) as const;

type Answer = Record<string, unknown>;

/** Runs one database function. It names the outcome itself; any other failure is "unavailable", or
 * "unconfirmed" when nobody knows whether it was saved: look before trying again. */
export async function ask<T>(query: Query, call: string, values: unknown[], pick: (answer: Answer) => T):
  Promise<Result<T>> {
  try {
    const { rows } = await query(`SELECT service_private.${call} AS answer`, values);
    const answer = rows[0]?.answer as Answer | undefined;
    if (answer?.outcome === "ok") return { ok: true, value: pick(answer) };
    if (answer?.outcome === "invalid") return invalid(answer.fields as Errors);
    if (typeof answer?.outcome !== "string" || !Object.hasOwn(statuses, answer.outcome)) return refuse("unavailable");
    return {
      ok: false, code: answer.outcome as Failure,
      ...(typeof answer.revision === "string" && { revision: answer.revision }),
    };
  } catch (error) {
    return refuse(isCommitUnknown(error) ? "unconfirmed" : "unavailable");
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

const headers = { "Cache-Control": "no-store" };
const empty = (status: number, extra?: Record<string, string>) =>
  new Response(null, { status, headers: { ...headers, ...extra } });

function reply(result: Result<unknown>) {
  if (result.ok) return Response.json({ result: result.value }, { headers });
  if (result.code === "invalid")
    return Response.json({ error: result.code, fields: result.errors }, { status: 400, headers });
  return Response.json({ error: result.code, ...(result.revision && { revision: result.revision }) },
    { status: statuses[result.code], headers });
}

const bodyLimit = 65536;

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

/** `takes` names what the request may carry: the search part of a GET, the body of a POST. */
export type Task<A> = Readonly<{
  takes?: readonly string[];
  run(who: A, input: Record<string, unknown>): Promise<Result<unknown>>;
}>;

/** `who` picks the person, member or staff from the checked session. Without a database: 404. */
export async function serve<A>(app: App | null, request: Request, who: (app: App) => Promise<A | null>,
  tasks: Readonly<{ GET?: Task<A>; POST?: Task<A> }>): Promise<Response> {
  if (!app) return empty(404);
  const task = request.method === "GET" || request.method === "POST" ? tasks[request.method] : undefined;
  if (!task) return empty(405, { Allow: Object.keys(tasks).join(", ") });
  const write = request.method === "POST";
  const sent = request.headers.get("origin");
  if (request.headers.get("host") !== new URL(app.origin).host || ((write || sent !== null) && sent !== app.origin))
    return empty(403);

  try {
    const actor = await who(app);
    if (!actor) return empty(401);
    const search = [...new URL(request.url).searchParams];
    let input: Record<string, unknown> | null = Object.fromEntries(search);
    if (write) {
      if (search.length) return empty(400);
      if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
        return empty(415);
      input = await readJson(request);
    } else if (Object.keys(input).length !== search.length) return empty(400);
    if (!input) return empty(400);
    const extra = Object.keys(input).filter(key => !task.takes?.includes(key));
    if (extra.length) return reply(invalid(Object.fromEntries(extra.map(key => [key, "not_supported" as const]))));
    return reply(await task.run(actor, input));
  } catch {
    return empty(503);
  }
}
