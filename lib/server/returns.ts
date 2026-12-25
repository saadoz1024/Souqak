// The buyer cancels or asks to give things back; the store decides and writes down what arrived. The
// buyer works only on an own order, a store only on its own returns. Stock, money and notices move in
// db/migrations/2026-12-26-returns.sql, in the transaction of the step. The refund is SIMULATED.
import { permits, shopperPermits } from "../membership.ts";
import { isOpen } from "./access-switches.ts";
import { isCommitUnknown, type Query } from "./db.ts";
import { createFulfilmentDoor } from "./fulfilment.ts";
import { shownOrder } from "./orders.ts";
import { isKey, isRevision, record, unexpected, wrong, type Errors, type FieldError } from "./own-records.ts";
import type { Member, Person } from "./request.ts";
import type { Result } from "./route.ts";

export const returnReasons = ["damaged", "wrong_item", "not_as_described", "not_needed", "other"] as const;
export const returnStates = ["asked", "approved", "refused", "received", "closed", "withdrawn"] as const;

type Row = Record<string, unknown>;
type Failure = "denied" | "missing" | "stale" | "state" | "conflict" | "too_late" | "unavailable" | "unconfirmed";
export type Answer<T = unknown> = Result<T, Failure>;

const refuse = (code: Failure) => ({ ok: false, code }) as const;
const invalid = (errors: Errors) => ({ ok: false, code: "invalid", errors }) as const;

const isShopOrder = (id: unknown): id is string =>
  typeof id === "string" && /^ord-[0-9]{6}-[0-9a-hjkmnp-tv-z]{8}$/.test(id);
const isReturn = (id: unknown): id is string =>
  typeof id === "string" && /^ret-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
const isStoreId = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id);
const isFile = (id: unknown): id is string =>
  typeof id === "string" && /^f-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);

/** Runs one `SELECT souqak.<function>(...) AS answer`. */
async function ask(query: Query, sql: string, values: unknown[]): Promise<Answer> {
  let answer: Row | undefined;
  try {
    answer = (await query(sql, values)).rows[0]?.answer as Row | undefined;
  } catch (error) {
    if (isCommitUnknown(error)) return refuse("unconfirmed");
    // Only the code: the text of a database error can quote what a person typed.
    console.error("Return request failed", (error as { code?: unknown } | null)?.code ?? "no code");
    return refuse("unavailable");
  }
  switch (answer?.outcome) {
    case "ok": return { ok: true, value: answer.result };
    case "invalid": return invalid(answer.errors as Errors);
    case "stale": return { ok: false, code: "stale", revision: String(answer.revision) };
    case "denied": case "missing": case "state": case "conflict": case "too_late": return refuse(answer.outcome);
    default: return refuse("unavailable");
  }
}

const found = (errors: [string, FieldError][]) => errors.length ? invalid(Object.fromEntries(errors)) : null;

const shopper = (person: Pick<Person, "accountId">, action: string) => shopperPermits(person.accountId, action);
const may = ({ accountId, merchantId, memberships }: Member, action: string) =>
  permits({ userId: accountId, merchantId }, memberships, action, merchantId);

type Buyer = Pick<Person, "accountId" | "query">;

/** Cancels one store's part (`merchantId` with the `revision` that was seen), or every part that still can. */
export async function cancelOrder(person: Buyer, id: unknown, input: Row): Promise<Answer> {
  if (!shopper(person, "shopper.order.cancel")) return refuse("denied");
  if (!isShopOrder(id)) return refuse("missing");
  const one = input.merchantId !== undefined;
  const errors: [string, FieldError][] = unexpected(input, one ? ["merchantId", "revision"] : []);
  if (one && !isStoreId(input.merchantId)) errors.push(["merchantId", "invalid"]);
  if (one && !isRevision(input.revision)) errors.push(["revision", wrong(input.revision)]);
  const done = found(errors) ?? await ask(person.query, "SELECT souqak.cancel_order($1,$2,$3) AS answer",
    [id, one ? input.merchantId : null, one ? input.revision : null]);
  if (!done.ok) return done;
  // As every other read of an order: only pictures that open, and no logo while the pages of the stores are closed.
  const { order, ...rest } = done.value as Row;
  return { ok: true, value: { ...rest, order: shownOrder(order as Row) } };
}

const whole = (n: unknown, least: number) => Number.isInteger(n) && (n as number) >= least && (n as number) <= 1_000_000;

/** [{ line, ...counts }], every line number once, or null. */
function readLines(value: unknown, counts: readonly string[], least: number): Row[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 200) return null;
  const lines = value.map(record);
  const good = lines.every(line => line && !unexpected(line, ["line", ...counts]).length
    && whole(line.line, 1) && counts.every(name => whole(line[name], least)));
  return good && new Set(lines.map(line => line!.line)).size === lines.length ? lines as Row[] : null;
}

export async function requestReturn(person: Buyer, id: unknown, input: Row): Promise<Answer> {
  if (!shopper(person, "shopper.return.request")) return refuse("denied");
  if (!isShopOrder(id)) return refuse("missing");
  const { key, merchantId, reason, words = null, pictures = null } = input;
  const errors: [string, FieldError][] = unexpected(input, ["key", "merchantId", "lines", "reason", "words", "pictures"]);
  if (!isKey(key)) errors.push(["key", wrong(key)]);
  if (!isStoreId(merchantId)) errors.push(["merchantId", wrong(merchantId)]);
  const lines = readLines(input.lines, ["quantity"], 1);
  if (!lines) errors.push(["lines", wrong(input.lines)]);
  if (!(returnReasons as readonly unknown[]).includes(reason)) errors.push(["reason", wrong(reason)]);
  const text = typeof words === "string" ? words.trim() || null : words;
  if (text !== null && typeof text !== "string") errors.push(["words", "invalid"]);
  else if (text && text.length > 1000) errors.push(["words", "too_long"]);
  if (pictures !== null && !(Array.isArray(pictures) && pictures.length <= 5 && pictures.every(isFile)
    && new Set(pictures).size === pictures.length)) errors.push(["pictures", "invalid"]);
  return found(errors) ?? ask(person.query, "SELECT souqak.request_return($1,$2,$3,$4::jsonb) AS answer",
    [id, merchantId, key, JSON.stringify({ lines, reason, words: text, pictures })]);
}

/** The buyer takes a return back, while the store has not answered. */
export async function withdrawReturn(person: Buyer, id: unknown, input: Row): Promise<Answer> {
  if (!shopper(person, "shopper.return.request")) return refuse("denied");
  if (!isReturn(id)) return refuse("missing");
  const errors: [string, FieldError][] = unexpected(input, ["revision"]);
  if (!isRevision(input.revision)) errors.push(["revision", wrong(input.revision)]);
  return found(errors) ?? ask(person.query, "SELECT souqak.withdraw_return($1,$2) AS answer", [id, input.revision]);
}

/** Each part of the own order: what can be cancelled or given back, and its returns. */
export async function readOrderReturns(person: Buyer, id: unknown): Promise<Answer> {
  if (!shopper(person, "shopper.order.read")) return refuse("denied");
  if (!isShopOrder(id)) return refuse("missing");
  return ask(person.query, "SELECT souqak.read_order_returns($1) AS answer", [id]);
}

export async function readReturn(person: Buyer, id: unknown): Promise<Answer> {
  if (!shopper(person, "shopper.order.read")) return refuse("denied");
  if (!isReturn(id)) return refuse("missing");
  return ask(person.query, "SELECT souqak.read_return($1) AS answer", [id]);
}

/** What a store gets. Without the photos while that is closed, but it learns how many there are. */
function forStore(answer: Answer): Answer {
  if (!answer.ok || isOpen("returnPhotos")) return answer;
  const hide = (one: Row) => ({ ...one, pictures: [], hiddenPictures: (one.pictures as unknown[]).length });
  const value = answer.value as Row;
  return { ok: true, value: Array.isArray(value.returns) ? { ...value, returns: value.returns.map(hide) } : hide(value) };
}

export async function listStoreReturns(member: Member, input: Row): Promise<Answer> {
  if (!may(member, "vendor.return.read")) return refuse("denied");
  const errors: [string, FieldError][] = unexpected(input, ["status", "page", "size"]);
  const number = (name: string, preset: number, most: number) => {
    const value = input[name] ?? String(preset);
    if (typeof value === "string" && /^[1-9][0-9]{0,5}$/.test(value) && Number(value) <= most) return Number(value);
    errors.push([name, "invalid"]);
    return preset;
  };
  const page = number("page", 1, 100_000);
  const size = number("size", 10, 50);
  const status = input.status ?? null;
  if (status !== null && !(returnStates as readonly unknown[]).includes(status)) errors.push(["status", "invalid"]);
  return found(errors)
    ?? forStore(await ask(member.query, "SELECT souqak.list_store_returns($1,$2,$3) AS answer", [status, page, size]));
}

export async function readStoreReturn(member: Member, id: unknown): Promise<Answer> {
  if (!may(member, "vendor.return.read")) return refuse("denied");
  if (!isReturn(id)) return refuse("missing");
  return forStore(await ask(member.query, "SELECT souqak.read_store_return($1) AS answer", [id]));
}

// Which fields each step of a store takes besides action and revision.
const fields = { approve: [], refuse: ["reason"], receive: ["lines"] } as const;

/** approve, refuse or receive, on the revision that the person saw. */
export async function changeStoreReturn(member: Member, id: unknown, input: Row): Promise<Answer> {
  const { action, revision } = input;
  if (typeof action !== "string" || !Object.hasOwn(fields, action)) return invalid({ action: wrong(action) });
  const step = action as keyof typeof fields;
  if (!may(member, `vendor.return.${step === "receive" ? "receive" : "decide"}`)) return refuse("denied");
  if (!isReturn(id)) return refuse("missing");
  const errors: [string, FieldError][] = unexpected(input, ["action", "revision", ...fields[step]]);
  if (!isRevision(revision)) errors.push(["revision", wrong(revision)]);
  if (step === "receive") {
    const lines = readLines(input.lines, ["good", "damaged"], 0);
    if (!lines) errors.push(["lines", wrong(input.lines)]);
    return found(errors) ?? forStore(await ask(member.query, "SELECT souqak.receive_return($1,$2,$3::jsonb) AS answer",
      [id, revision, JSON.stringify(lines)]));
  }
  const reason = step === "refuse" && typeof input.reason === "string" ? input.reason.trim() : "";
  if (step === "refuse" && !reason) errors.push(["reason", "required"]);
  else if (reason.length > 500) errors.push(["reason", "too_long"]);
  return found(errors) ?? forStore(await ask(member.query, "SELECT souqak.decide_return($1,$2,$3,$4) AS answer",
    [id, revision, step === "approve", reason || null]));
}

/** The same way in as for fulfilment, whose list of refusals does not know `too_late`. */
export function createReturnsDoor<Who extends { accountId: string }>(
  resolve: (headers: Headers) => Promise<Who | null>, origin: string,
) {
  const door = createFulfilmentDoor(resolve, origin);
  return (request: Request, methods: readonly ("GET" | "POST")[],
    work: (who: Who, input: Row, method: string) => Promise<Answer>) =>
    door(request, methods, work as Parameters<typeof door>[2]);
}
