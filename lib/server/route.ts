// What every route repeats: allowed methods, our own origin, a limited JSON body, and the form
// of the answers. Server only. Use it in this order:
//   const stopped = stop(request, origin, ["POST"]);
//   if (stopped) return stopped;
//   try { who is asking, readJson, then send(the answer of your own function) }
//   catch (error) { return failed(error); }
import { isCommitUnknown } from "./db.ts";

type Extra = Record<string, string>;

function reply(body: unknown, status: number, headers?: Extra) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/** `{ result }` */
export function answer(result: unknown, status = 200, headers?: Extra): Response {
  return reply({ result }, status, headers);
}

/** `{ error }`, a code that the screens translate, with more detail beside it when there is some. */
export function refuse(status: number, error: string, more?: Record<string, unknown>, headers?: Extra): Response {
  return reply({ error, ...more }, status, headers);
}

/** What a server function of any piece answers. */
export type Result<T, Code extends string = string> =
  | { ok: true; value: T }
  | { ok: false; code: "invalid"; errors: Record<string, string> }
  | { ok: false; code: Code; revision?: string; field?: string };

// Every other code is a conflict with what is stored, such as stale, used or archived.
const statuses = new Map([
  ["invalid", 400], ["denied", 403], ["own", 403], ["beyond", 403], ["missing", 404],
  ["unavailable", 503], ["unconfirmed", 503],
  // lib/server/access-switches.ts
  ["stores_closed", 503], ["sales_closed", 503], ["customers_closed", 503],
]);

/** `{ result }`, or `{ error }` with `fields`, `revision` or `field` beside it. */
export function send(result: Result<unknown>, status = 200): Response {
  if (result.ok) return answer(result.value, status);
  if ("errors" in result) return refuse(400, result.code, { fields: result.errors });
  const { code, revision, field } = result;
  return refuse(statuses.get(code) ?? 409, code, { revision, field });
}

/** The account that the page was drawn for. Somebody else may have signed in since, in another tab of the same browser. */
export const accountHeader = "X-Souqak-Account";
/** Null when the request may go on. Without the header nothing is checked. */
export function otherAccount(request: Request, person: { accountId: string }): Response | null {
  const meant = request.headers.get(accountHeader);
  return meant === null || meant === person.accountId ? null : refuse(409, "other_account");
}

/** Null when the request may go on. A write must come from our own pages. */
export function stop(request: Request, origin: string, methods: readonly string[]): Response | null {
  if (!methods.includes(request.method)) {
    return refuse(405, "method", undefined, { Allow: methods.join(", ") });
  }
  const sent = request.headers.get("origin");
  const reads = request.method === "GET" || request.method === "HEAD";
  if (request.headers.get("host") !== new URL(origin).host || (sent === null ? !reads : sent !== origin)) {
    return refuse(403, "denied");
  }
  return null;
}

/** The body as an object, or the refusal to send back. */
export async function readJson(request: Request, limit = 65_536): Promise<Record<string, unknown> | Response> {
  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") return refuse(415, "not_json");
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    const reader = request.body?.getReader();
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) {
        void reader.cancel().catch(() => {});
        return refuse(413, "too_large");
      }
      chunks.push(value);
    }
    const input: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    if (input && typeof input === "object" && !Array.isArray(input)) return input as Record<string, unknown>;
  } catch {
    // A broken connection, broken text and broken JSON get the same answer.
  }
  return refuse(400, "not_json");
}

/** What request.ts throws when a page was opened for another account than the one signed in now. */
export class WrongAccount extends Error {
  readonly unnamed: boolean;
  constructor(unnamed: boolean) {
    super(unnamed ? "The request does not say for which account" : "Another account is signed in");
    this.unnamed = unnamed;
  }
}

/** For the last catch of a route. `unconfirmed` means saved or not: look before trying again. */
export function failed(error: unknown): Response {
  if (error instanceof WrongAccount)
    return error.unnamed ? refuse(400, "invalid", { fields: { account: "required" } }) : refuse(409, "other_account");
  if (isCommitUnknown(error)) return refuse(503, "unconfirmed");
  // The text of a database error can quote what a person typed, so only its code is logged.
  const { code, name } = (error ?? {}) as { code?: unknown; name?: unknown };
  console.error("A route failed:", code ?? name);
  return refuse(503, "unavailable");
}
