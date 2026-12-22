// Messages between two sides about one subject. Server only. Who the sides are and how a subject
// joins is written at the top of db/migrations/2026-12-24-messages.sql.
import { permits, shopperPermits } from "../membership.ts";
import { isCommitUnknown } from "./db.ts";
import type { Member, Person, Who } from "./request.ts";

/** A person for themselves, or a member for one business. Only lib/server/request.ts makes one. */
export type Actor = Pick<Person, "accountId" | "query"> & Partial<Pick<Member, "merchantId" | "memberships">>;

export type Label = { ar: string | null; en: string | null };
export type Direction = "incoming" | "outgoing";
/** Without a name the page says what the other side is: a customer, a business. */
export type OtherSide = { kind: "person" | "business"; name: Label | null };
export type Subject = { kind: string; id: string; title: Label | null };

export type Message = {
  /** 1, 2, 3 without a gap. */
  number: number;
  direction: Direction;
  text: string;
  /** Exactly what the files piece says about each file, its state included. Never the content. */
  files: Record<string, unknown>[];
  at: string;
};

export type Conversation = {
  id: string;
  subject: Subject;
  counterparty: OtherSide;
  /** For this person, not for the whole business. */
  unread: number;
  favorite: boolean;
  last: { text: string; files: number; direction: Direction; at: string };
};

export type List = {
  conversations: Conversation[];
  /** Give it back as `before` for the next page. Null on the last page. */
  next: string | null;
  counts: { all: number; unread: number; favorite: number; messages: number };
};
export type Page = {
  conversation: Conversation;
  messages: Message[];
  more: boolean;
  canSend: boolean;
  online: boolean;
  typing: boolean;
};
export type Opening = { conversation: string | null; subject: Subject; counterparty: OtherSide; canSend: boolean };
export type Sent = { conversation: string; message: Message; repeated: boolean };

export type FieldError = "required" | "invalid" | "too_long" | "too_many" | "not_supported"
  // From the files piece: not this person's draft, stopped by the virus scan, or no room.
  | "missing" | "refused" | "full";
type Failure = "denied" | "missing" | "closed" | "conflict" | "uncertain" | "unavailable";
type Errors = [field: string, error: FieldError][];
type Input = Record<string, unknown>;

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; code: "invalid"; errors: Record<string, FieldError> }
  | { ok: false; code: Failure };

const statuses: Record<Failure, number> = {
  denied: 403, missing: 404, closed: 409, conflict: 409, uncertain: 503, unavailable: 503,
};

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const idForm = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Half a character, or a control character other than a new line and a tab.
const unusable = /\p{Cs}|(?![\n\t])\p{Cc}/u;
const visible = /[^\s\p{Cf}]/u;

const conversationsPerPage = 30;
const messagesPerPage = 50;

const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 128 && idForm.test(value);
const isUuid = (value: unknown): value is string => typeof value === "string" && uuid.test(value);
const isKind = (value: unknown): value is string => typeof value === "string" && /^[a-z]{1,30}$/.test(value);
// The records of other pieces: their numbers may hold capital letters.
const isReference = (value: unknown): value is string => typeof value === "string" && isId(value.toLowerCase());
// Small enough for the database's integer.
const isNumber = (value: unknown): value is string => typeof value === "string" && /^[0-9]{1,9}$/.test(value);
const isSearch = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 100 && !unusable.test(value);

const invalid = (errors: Errors) =>
  ({ ok: false, code: "invalid", errors: Object.fromEntries(errors) }) as const;
const refuse = (code: Failure) => ({ ok: false, code }) as const;
const unexpected = (rest: Input): Errors => Object.keys(rest).map(field => [field, "not_supported"]);

function may(actor: Actor, action: "read" | "send") {
  return actor.merchantId === undefined
    ? shopperPermits(actor.accountId, `shopper.message.${action}`)
    : permits({ userId: actor.accountId, merchantId: actor.merchantId }, actor.memberships ?? [],
      `business.message.${action}`, actor.merchantId);
}

async function call<T>(actor: Actor, sql: string, values: unknown[] = []): Promise<Result<T>> {
  try {
    const { rows } = await actor.query(`SELECT messaging.${sql} AS answer`, values);
    const { outcome, reason, ...value } = (rows[0]?.answer ?? {}) as Input;
    if (outcome === "ok") return { ok: true, value: value as T };
    if (outcome === "files") return invalid([["files", reason as FieldError]]);
    return refuse(typeof outcome === "string" && Object.hasOwn(statuses, outcome) ? outcome as Failure : "unavailable");
  } catch (error) {
    // Saved or not, nobody knows. The page looks first. Sending the same key again is then safe.
    return refuse(isCommitUnknown(error) ? "uncertain" : "unavailable");
  }
}

/** The values for the database, or what is wrong with them. */
function checkMessage({ key, text = "", files = [], ...rest }: Input): { errors: Errors; values: unknown[] } {
  const errors = unexpected(rest);
  if (!isUuid(key)) errors.push(["key", key === undefined ? "required" : "invalid"]);

  let body = typeof text === "string" ? text.replace(/\r\n?/g, "\n").trim() : null;
  if (body === null || unusable.test(body)) errors.push(["text", "invalid"]);
  else if ([...body].length > 4000) errors.push(["text", "too_long"]);
  else if (!visible.test(body)) {
    body = "";
    if (Array.isArray(files) && !files.length) errors.push(["text", "required"]);
  }

  if (!Array.isArray(files) || !files.every(isId) || new Set(files).size < files.length) errors.push(["files", "invalid"]);
  else if (files.length > 10) errors.push(["files", "too_many"]);
  return { errors, values: [key, body, files] };
}

/** The first message about a subject. A second click with the same key sends nothing new. */
export async function startConversation(actor: Actor, { subject, ...message }: Input): Promise<Result<Sent>> {
  if (!may(actor, "send")) return refuse("denied");
  const { errors, values } = checkMessage(message);
  const { kind, id, ...rest } = (subject ?? {}) as Input;
  if (subject === undefined) errors.push(["subject", "required"]);
  else if (!isKind(kind) || !isReference(id) || Object.keys(rest).length) errors.push(["subject", "invalid"]);
  if (errors.length) return invalid(errors);
  return call(actor, "start_conversation($1,$2,$3,$4,$5)", [kind, id, ...values]);
}

export async function sendMessage(actor: Actor, conversation: unknown, message: Input): Promise<Result<Sent>> {
  if (!may(actor, "send")) return refuse("denied");
  if (!isUuid(conversation)) return refuse("missing");
  const { errors, values } = checkMessage(message);
  if (errors.length) return invalid(errors);
  return call(actor, "send_message($1,$2,$3,$4)", [conversation, ...values]);
}

/** For a page that opens a chat from a button: the other side, and the conversation if there is one. */
export async function lookUp(actor: Actor, { kind, id, ...rest }: Input): Promise<Result<Opening>> {
  if (!may(actor, "read")) return refuse("denied");
  const errors = unexpected(rest);
  if (!isKind(kind)) errors.push(["kind", kind === undefined ? "required" : "invalid"]);
  if (!isReference(id)) errors.push(["id", id === undefined ? "required" : "invalid"]);
  if (errors.length) return invalid(errors);
  return call(actor, "look_up($1,$2)", [kind, id]);
}

/** Newest first. `find` looks in what the list shows: name, title and last message. */
export async function listConversations(actor: Actor, { show = "all", find, before, ...rest }: Input = {}):
  Promise<Result<List>> {
  if (!may(actor, "read")) return refuse("denied");
  const errors = unexpected(rest);
  if (show !== "all" && show !== "unread" && show !== "favorite") errors.push(["show", "invalid"]);
  if (find !== undefined && !isSearch(find)) errors.push(["find", "invalid"]);
  if (before !== undefined && !(typeof before === "string" && /^[0-9]{1,18}$/.test(before)))
    errors.push(["before", "invalid"]);
  if (errors.length) return invalid(errors);
  return call(actor, "list_conversations($1,$2,$3,$4)", [show, find ?? null, before ?? null, conversationsPerPage]);
}

/** The newest messages, those before a number, or with `after` everything new since the last look. */
export async function readConversation(actor: Actor, conversation: unknown,
  { before, after, find, ...rest }: Input = {}): Promise<Result<Page>> {
  if (!may(actor, "read")) return refuse("denied");
  if (!isUuid(conversation)) return refuse("missing");
  const errors = unexpected(rest);
  if (before !== undefined && !isNumber(before)) errors.push(["before", "invalid"]);
  if (after !== undefined && (!isNumber(after) || before !== undefined)) errors.push(["after", "invalid"]);
  if (find !== undefined && !isSearch(find)) errors.push(["find", "invalid"]);
  if (errors.length) return invalid(errors);
  return call(actor, "read_conversation($1,$2,$3,$4,$5)",
    [conversation, before ?? null, after ?? null, find ?? null, messagesPerPage]);
}

/** What this person has read, marked or is typing. Nobody else's marks change. */
export async function markConversation(actor: Actor, conversation: unknown,
  { read, favorite, typing, ...rest }: Input): Promise<Result<object>> {
  if (!may(actor, "read") || (typing === true && !may(actor, "send"))) return refuse("denied");
  if (!isUuid(conversation)) return refuse("missing");
  const errors = unexpected(rest);
  if (read !== undefined && !(Number.isInteger(read) && isNumber(String(read)))) errors.push(["read", "invalid"]);
  if (favorite !== undefined && typeof favorite !== "boolean") errors.push(["favorite", "invalid"]);
  if (typing !== undefined && typeof typing !== "boolean") errors.push(["typing", "invalid"]);
  if (errors.length) return invalid(errors);
  return call(actor, "mark_conversation($1,$2,$3,$4)", [conversation, read ?? null, favorite ?? null, typing ?? null]);
}

/** For the number in the side menu. */
export async function countUnread(actor: Actor): Promise<Result<{ conversations: number; messages: number }>> {
  return may(actor, "read") ? call(actor, "count_unread()") : refuse("denied");
}

const headers = { "Cache-Control": "no-store" };
const failure = (status: number, extra?: Record<string, string>) =>
  new Response(null, { status, headers: { ...headers, ...extra } });

function reply(result: Result<object>) {
  if (!result.ok)
    return Response.json({ error: result.code, ...("errors" in result && { fields: result.errors }) },
      { status: result.code === "invalid" ? 400 : statuses[result.code], headers });
  const saved = "repeated" in result.value && !result.value.repeated;
  return Response.json({ result: result.value }, { status: saved ? 201 : 200, headers });
}

// Room for 4000 characters and ten files, even with every character escaped.
const bodyLimit = 65536;

async function readJson(request: Request): Promise<Input | null> {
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

/** `/api/messages` lists and starts, `/api/messages/unread` counts, `/api/messages/<id>` reads, sends and marks.
 * With `?business=<store>` a member writes for that business, without it a person for themselves. The page
 * says it each time, so that a second tab with another business can never send from the wrong side. */
export function createMessages(who: Pick<Who, "person" | "member">, origin: string) {
  const { host } = new URL(origin);
  return async function messages(request: Request, id?: string): Promise<Response> {
    const { method } = request;
    const allowed = id === undefined ? ["GET", "POST"] : id === "unread" ? ["GET"] : ["GET", "POST", "PATCH"];
    if (!allowed.includes(method)) return failure(405, { Allow: allowed.join(", ") });
    const sent = request.headers.get("origin");
    if (request.headers.get("host") !== host || ((method !== "GET" || sent !== null) && sent !== origin))
      return failure(403);

    try {
      const { business, ...asked }: Input = Object.fromEntries(new URL(request.url).searchParams);
      if (business !== undefined && !isId(business)) return failure(400);
      const actor = await (business === undefined ? who.person(request.headers) : who.member(request.headers, business));
      if (!actor) return failure(401);
      if (method === "GET") {
        if (id === "unread") return reply(await countUnread(actor));
        if (id !== undefined) return reply(await readConversation(actor, id, asked));
        return reply(await ("kind" in asked || "id" in asked ? lookUp(actor, asked) : listConversations(actor, asked)));
      }
      if (Object.keys(asked).length) return failure(400);
      if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
        return failure(415);
      const input = await readJson(request);
      if (!input) return failure(400);
      if (id === undefined) return reply(await startConversation(actor, input));
      return reply(await (method === "POST" ? sendMessage : markConversation)(actor, id, input));
    } catch {
      return failure(503);
    }
  };
}
