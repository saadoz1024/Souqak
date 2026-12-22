// What the address book, the profile and the saved lists share: one signed-in person, one database
// call per request, and the same answers over HTTP.
import { isCommitUnknown, type Query } from "./db.ts";
import type { Person } from "./request.ts";

/** The person from lib/server/request.ts, or the same person with the query of an open transaction. */
export type Shopper = Pick<Person, "accountId" | "query">;

export type FieldError = "required" | "invalid" | "too_long" | "not_supported" | "choose_another"
  | "confirm_first" | "unchanged" | "expired";
export type Errors = Record<string, FieldError>;

const statuses = {
  denied: 403, missing: 404, stale: 409, used: 409, full: 409, too_many: 429,
  // Maybe saved, maybe not: the person must look again before trying again.
  unconfirmed: 503,
  unavailable: 503,
} as const;
export type Failure = keyof typeof statuses;

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; code: "invalid"; errors: Errors }
  | { ok: false; code: Failure; revision?: string; field?: string; retryAfterMs?: number };

export const invalid = (errors: Errors) => ({ ok: false, code: "invalid", errors }) as const;
export const refuse = (code: Failure) => ({ ok: false, code }) as const;

type Answer = Record<string, unknown>;

/** Runs one `SELECT souqak.<function>(...) AS answer`. */
export async function call<T>(query: Query, sql: string, values: unknown[],
  pick: (answer: Answer) => T): Promise<Result<T>> {
  let answer: Answer | undefined;
  try {
    const { rows } = await query(sql, values);
    if (rows.length === 1) answer = rows[0].answer as Answer | undefined;
  } catch (error) {
    if (isCommitUnknown(error)) return refuse("unconfirmed");
    // Only the code: the text of a database error can quote what the person typed.
    console.error("Own records: database error", (error as { code?: unknown } | null)?.code ?? "without a code");
  }
  if (answer?.outcome === "ok") return { ok: true, value: pick(answer) };
  if (answer?.outcome === "invalid") return invalid({ [String(answer.field)]: answer.error as FieldError });
  if (typeof answer?.outcome !== "string" || !Object.hasOwn(statuses, answer.outcome)) return refuse("unavailable");
  return {
    ok: false, code: answer.outcome as Failure,
    ...(typeof answer.revision === "string" && { revision: answer.revision }),
    ...(typeof answer.field === "string" && { field: answer.field }),
    ...(typeof answer.retryAfterMs === "number" && { retryAfterMs: answer.retryAfterMs }),
  };
}

export function isKey(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
}

export function isRevision(value: unknown): value is string {
  return typeof value === "string" && /^[1-9][0-9]{0,17}$/.test(value);
}

/** The error of a value that must be there and have a given form. */
export const wrong = (value: unknown): FieldError =>
  value === undefined || value === null || value === "" ? "required" : "invalid";

export function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** Refuses fields that are not expected, instead of dropping them silently. */
export function unexpected(input: Record<string, unknown>, expected: readonly string[]): [string, FieldError][] {
  return Object.keys(input).filter(key => !expected.includes(key)).map(key => [key, "not_supported"]);
}

/** Trimmed text of one line, or of several. A line break pasted into a one-line field becomes a space. */
export function text(raw: unknown, limit: number, lines = false): { value: string } | { error: FieldError } {
  if (typeof raw !== "string") return { error: wrong(raw) };
  // Direction overrides can reverse the words on a delivery label.
  const plain = raw.replace(/[\u202A-\u202E\u2066-\u2069]/g, "");
  const value = (lines ? plain.replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ") : plain.replace(/\s+/g, " ")).trim();
  // Marks that nobody sees are not words. The joiners inside a word stay.
  if (!value.replace(/[\p{Cf}\s]/gu, "")) return { error: "required" };
  if (/[\p{Cc}\p{Cs}\uFFFD]/u.test(lines ? value.replaceAll("\n", " ") : value)) return { error: "invalid" };
  return value.length > limit ? { error: "too_long" } : { value };
}

// Arabic and Persian digits become 0-9. Copied numbers can carry invisible direction marks.
function digits(value: string) {
  return value.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, digit => String(digit.charCodeAt(0) & 15))
    .replace(/[\p{Cf}\s()-]/gu, "");
}

/** A Saudi mobile number as +9665########, however the person wrote it. */
export function saudiMobile(value: unknown): string | null {
  const match = typeof value === "string" && value.length <= 40
    && /^(?:(?:\+|00)?966)?0?(5\d{8})$/.exec(digits(value));
  return match ? "+966" + match[1] : null;
}

/** Exactly this many digits, such as the code from a message. */
export function exactDigits(value: unknown, count: number): string | null {
  const read = typeof value === "string" && value.length <= 40 ? digits(value) : "";
  return /^\d+$/.test(read) && read.length === count ? read : null;
}

export const saudiPostalCode = (value: unknown) => exactDigits(value, 5);

const headers = { "Cache-Control": "no-store" };
const bodyLimit = 65536;

function reply(result: Result<object>) {
  if (result.ok) return Response.json({ result: result.value }, { headers });
  if (result.code === "invalid")
    return Response.json({ error: result.code, fields: result.errors }, { status: 400, headers });
  const { ok: _, code, retryAfterMs, ...more } = result;
  return Response.json({ error: code, ...more, ...(retryAfterMs !== undefined && { retryAfterMs }) }, {
    status: statuses[code],
    headers: { ...headers, ...(retryAfterMs !== undefined && { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) }) },
  });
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
    return record(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export type Route = (request: Request, id?: string) => Promise<Response>;
/** Turns the request's trusted session into the person and their database query. */
export type Resolve<Actor extends Shopper = Shopper> = (headers: Headers) => Actor | null | Promise<Actor | null>;

/** `origin` comes from the settings, never from a request header. */
export function createRoute<Actor extends Shopper>(resolve: Resolve<Actor>, origin: string,
  work: {
    read?: (actor: Actor, search: URLSearchParams, id?: string) => Promise<Result<object>>;
    write?: (actor: Actor, input: Record<string, unknown>, id?: string) => Promise<Result<object>>;
  }): Route {
  const { host } = new URL(origin);
  return async function ownRecords(request, id) {
    const failure = (status: number, extra?: Record<string, string>) =>
      new Response(null, { status, headers: { ...headers, ...extra } });
    const { read, write } = work;
    const writing = request.method === "POST";
    if (writing ? !write : request.method !== "GET" || !read)
      return failure(405, { Allow: [read && "GET", write && "POST"].filter(Boolean).join(", ") });
    const sent = request.headers.get("origin");
    if (request.headers.get("host") !== host || ((writing || sent !== null) && sent !== origin)) return failure(403);

    try {
      const actor = await resolve(request.headers);
      if (!actor) return failure(401);
      const { searchParams } = new URL(request.url);
      if (!writing) return reply(await read!(actor, searchParams, id));
      if (searchParams.size) return failure(400);
      if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
        return failure(415);
      const input = await readJson(request);
      if (!input) return failure(400);
      // The body can arrive slowly. The person must still be signed in.
      const current = await resolve(request.headers);
      return current?.accountId === actor.accountId ? reply(await write!(current, input, id)) : failure(401);
    } catch {
      return failure(503);
    }
  };
}
