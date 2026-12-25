// SIMULATED money: what a store earned, what is on its way, what it may withdraw, and asking for it.
// No bank and no payment company. The rules are in db/migrations/2026-12-25-money.sql. Server only.
import { permits, staffPermits } from "../membership.ts";
import { isCommitUnknown, type Query } from "./db.ts";
import { isOrderId } from "./orders.ts";
import type { Accounts, Member, Staff } from "./request.ts";
import { failed, readJson, refuse as refuseRequest, send, stop } from "./route.ts";
import { deviceOf } from "./security.ts";

export type StoreKind = "vendor" | "supplier";
export type Actor = Pick<Member, "accountId" | "merchantId" | "memberships" | "query">;

export type FieldError =
  | "required" | "invalid" | "too_long" | "too_small" | "too_much" | "not_supported"
  // A whole account number is never taken: only its last four characters.
  | "full_number";

type Failure = "denied" | "missing" | "stale" | "conflict" | "no_destination" | "too_long"
  | "unavailable" | "unconfirmed"
  // Nobody withdraws or changes the bank account until it is settled who the one owner of the store is.
  | "several_owners" | "no_owner" | "no_record" | "owner_not_active";
export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; code: "invalid"; errors: Record<string, FieldError> }
  | { ok: false; code: Failure; revision?: string };

const failures: ReadonlySet<string> = new Set(["denied", "missing", "stale", "conflict", "no_destination", "too_long",
  "several_owners", "no_owner", "no_record", "owner_not_active"]);

export const invalid = (errors: Record<string, FieldError>) => ({ ok: false, code: "invalid", errors }) as const;
export const refuse = (code: Failure) => ({ ok: false, code }) as const;

/** One database function of the money migration. It answers `{ outcome, ... }`. */
export async function call<T>(query: Query, sql: string, params: unknown[],
  pick: (answer: Record<string, unknown>) => T): Promise<Result<T>> {
  try {
    const { rows } = await query(sql, params);
    const answer = rows[0]?.answer as Record<string, unknown> | undefined;
    if (rows.length !== 1 || !answer) return refuse("unavailable");
    if (answer.outcome === "ok") return { ok: true, value: pick(answer) };
    if (answer.outcome === "too_small" || answer.outcome === "too_much") return invalid({ amountMinor: answer.outcome });
    if (answer.outcome === "unknown_plan") return invalid({ planId: "invalid" });
    if (typeof answer.outcome !== "string" || !failures.has(answer.outcome)) return refuse("unavailable");
    return {
      ok: false, code: answer.outcome as Failure,
      ...(typeof answer.revision === "string" && { revision: answer.revision }),
    };
  } catch (error) {
    if (isCommitUnknown(error)) return refuse("unconfirmed");
    // The text of a database error can quote what a person typed, so only its code is logged.
    console.error("Money: database error", (error as { code?: unknown } | null)?.code ?? "without a code");
    return refuse("unavailable");
  }
}

/** Reading never includes withdrawing. The database checks again, with the kind of the store. */
function may({ accountId, merchantId, memberships }: Actor, step: "read" | "withdraw") {
  return (["vendor", "supplier"] as const).some(kind =>
    permits({ userId: accountId, merchantId }, memberships, `${kind}.money.${step}`, merchantId));
}

// ------------------------------------------------------------------------------------------------ Input

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const revisionText = /^(0|[1-9][0-9]{0,17})$/;
const riyadhDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" });

function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

const daysBefore = (day: string, days: number) => new Date(Date.parse(day) - days * 86_400_000).toISOString().slice(0, 10);
const periods: Readonly<Record<string, number | null>> = { today: 1, week: 7, month: 30, year: 365, all: null };

/** `period` is today, week, month, year or all (the start value), or `from` and `to` are two days. */
function periodOf(input: Record<string, unknown>, now = Date.now()):
  { from: string | null; to: string | null } | { errors: Record<string, FieldError> } {
  const { period, from, to } = input;
  if (from !== undefined || to !== undefined) {
    if (period !== undefined) return { errors: { period: "not_supported" } };
    if (!isDay(from)) return { errors: { from: from === undefined ? "required" : "invalid" } };
    if (!isDay(to)) return { errors: { to: to === undefined ? "required" : "invalid" } };
    if (to < from) return { errors: { to: "too_small" } };
    if (Date.parse(to) - Date.parse(from) > 366 * 86_400_000) return { errors: { to: "too_much" } };
    return { from, to };
  }
  const name = period ?? "all";
  if (typeof name !== "string" || !Object.hasOwn(periods, name)) return { errors: { period: "invalid" } };
  const days = periods[name];
  const today = riyadhDay.format(now);
  return days === null ? { from: null, to: null } : { from: daysBefore(today, days - 1), to: today };
}

function unknownKeys(input: Record<string, unknown>, known: readonly string[]) {
  // The names are not repeated back: a whole account number could be typed as one.
  return Object.keys(input).every(key => known.includes(key)) ? null : invalid({ body: "not_supported" });
}

const westernDigits = (text: string) => text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g,
  digit => String(digit.charCodeAt(0) & 0xf));

/** Five digits in a row, however they are spaced, or the start of a Saudi IBAN. */
function looksLikeAccountNumber(text: string) {
  const bare = westernDigits(text).replace(/[^0-9A-Za-z]/g, "");
  return /[0-9]{5}|SA[0-9]{2}/i.test(bare);
}

export type Destination = { label: string; bankName: string; lastFour: string; revision: string };

/** The only part of an account number that is taken is its last four characters. */
export function validateDestination(input: Record<string, unknown>):
  { fields: { label: string; bankName: string; lastFour: string } } | { errors: Record<string, FieldError> } {
  const errors: Record<string, FieldError> = {};
  const fields = { label: "", bankName: "", lastFour: "" };
  for (const [name, limit] of [["label", 60], ["bankName", 80]] as const) {
    const raw = input[name];
    const value = typeof raw === "string" ? raw.trim() : raw;
    if (value === undefined || value === "") errors[name] = "required";
    else if (typeof value !== "string" || /[\p{Cc}\p{Cs}]/u.test(value)) errors[name] = "invalid";
    else if (looksLikeAccountNumber(value)) errors[name] = "full_number";
    else if (value.length > limit) errors[name] = "too_long";
    else fields[name] = value;
  }
  const raw = input.lastFour;
  const last = typeof raw === "string" ? westernDigits(raw.trim()).toUpperCase() : raw;
  if (last === undefined || last === "") errors.lastFour = "required";
  else if (typeof last !== "string") errors.lastFour = "invalid";
  else if (last.length > 4) errors.lastFour = "full_number";
  else if (!/^[0-9A-Z]{4}$/.test(last)) errors.lastFour = "invalid";
  else fields.lastFour = last;
  return Object.keys(errors).length ? { errors } : { fields };
}

const isAmount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

// ------------------------------------------------------------------------------------------------ Reading

/** Balances, the figures of a period and the period before it, and 30 days beside the 30 before. */
export async function readOverview(actor: Actor, input: Record<string, unknown> = {}) {
  const period = periodOf(input);
  const extra = unknownKeys(input, ["period", "from", "to"]);
  if (extra) return extra;
  if ("errors" in period) return invalid(period.errors);
  if (!may(actor, "read")) return refuse("denied");
  return call(actor.query, "SELECT souqak.money_overview($1::date,$2::date) AS answer", [period.from, period.to],
    answer => {
      const overview = answer.overview as Record<string, number | null>;
      const [now, before] = [overview.earnedMinor as number, overview.previousEarnedMinor];
      // A change against nothing has no percentage.
      return { ...overview, changePercent: before ? Math.round((now - before) * 100 / Math.abs(before)) : null };
    });
}

const kinds = ["sale", "fee", "refund", "withdrawal", "withdrawal_cancelled"];
const states = ["on_the_way", "available", "in_transfer", "paid", "cancelled"];

export async function listTransactions(actor: Actor, input: Record<string, unknown> = {}) {
  const extra = unknownKeys(input, ["kind", "state", "month", "page", "size"]);
  if (extra) return extra;
  const { kind, state, month, page = "1", size = "10" } = input;
  const errors: Record<string, FieldError> = {};
  if (kind !== undefined && !kinds.includes(kind as string)) errors.kind = "invalid";
  if (state !== undefined && !states.includes(state as string)) errors.state = "invalid";
  if (month !== undefined && !isDay(`${month}-01`)) errors.month = "invalid";
  if (typeof page !== "string" || !/^[1-9][0-9]{0,5}$/.test(page)) errors.page = "invalid";
  if (typeof size !== "string" || !/^([1-9]|[1-4][0-9]|50)$/.test(size)) errors.size = "invalid";
  if (Object.keys(errors).length) return invalid(errors);
  if (!may(actor, "read")) return refuse("denied");
  return call(actor.query, "SELECT souqak.money_history($1,$2,$3::date,$4::integer,$5::integer) AS answer",
    [kind ?? null, state ?? null, month ? `${month}-01` : null, page, size], answer => answer.history);
}

export async function readTransaction(actor: Actor, id: unknown) {
  if (!may(actor, "read")) return refuse("denied");
  if (typeof id !== "string" || !/^[1-9][0-9]{0,17}$/.test(id)) return refuse("missing");
  return call(actor.query, "SELECT souqak.money_line($1::bigint) AS answer", [id], answer => answer.line);
}

type StatementLine = { day: string; at: string; kind: string; state: string; number: string | null;
  withdrawalId: string | null; amountMinor: number };

/** Halalas as riyals, worked out in whole numbers. */
const riyals = (minor: number) => {
  const whole = Math.abs(minor);
  return `${minor < 0 ? "-" : ""}${Math.trunc(whole / 100)}.${String(whole % 100).padStart(2, "0")}`;
};

/** A spreadsheet runs a cell that begins like a formula. Numbers of our own stay numbers. */
export function csvCell(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function statementCsv(lines: readonly StatementLine[]): string {
  const rows = lines.map(line => [csvCell(line.day), csvCell(line.at), csvCell(line.kind),
    csvCell(line.number ?? line.withdrawalId ?? ""), riyals(line.amountMinor), "SAR", csvCell(line.state), "yes"].join(","));
  // The mark at the start lets a spreadsheet read Arabic.
  return "\uFEFF" + ["date,time_utc,kind,reference,amount,currency,state,simulated", ...rows, ""].join("\r\n");
}

export async function readStatement(actor: Actor, input: Record<string, unknown>) {
  const extra = unknownKeys(input, ["from", "to"]);
  if (extra) return extra;
  if (input.from === undefined && input.to === undefined) return invalid({ from: "required", to: "required" });
  const period = periodOf(input);
  if ("errors" in period) return invalid(period.errors);
  if (!may(actor, "read")) return refuse("denied");
  return call(actor.query, "SELECT souqak.money_statement($1::date,$2::date) AS answer", [period.from, period.to],
    answer => ({ from: period.from!, to: period.to!, csv: statementCsv(answer.lines as StatementLine[]) }));
}

/**
 * The available amount, the chosen bank account and the last 100 requests. `withdrawClosed` says why this person may not
 * withdraw or change the account: no_right, owner_only, several_owners, no_owner, no_record, owner_not_active, or null.
 */
export async function readWallet(actor: Actor) {
  if (!may(actor, "read")) return refuse("denied");
  return call(actor.query, "SELECT souqak.money_wallet() AS answer", [], answer => answer.wallet);
}

/** Amount, fee and what arrives, worked out by the database. */
export async function previewWithdrawal(actor: Actor, amount: unknown) {
  if (!may(actor, "withdraw")) return refuse("denied");
  const value = typeof amount === "string" && /^[1-9][0-9]{0,15}$/.test(amount) ? Number(amount) : amount;
  if (!isAmount(value)) return invalid({ amountMinor: amount === undefined ? "required" : "invalid" });
  return call(actor.query, "SELECT souqak.money_preview($1::bigint) AS answer", [value], answer => answer.preview);
}

// ------------------------------------------------------------------------------------------------ Changing

/** Runs `work` in one transaction after the right password, as `security.withPassword` does. */
export type Confirm = <T>(password: string, work: (query: Query) => Promise<T>) => Promise<
  { ok: true; value: T } | { ok: false; code: string; errors?: Record<string, string>; field?: string; retryAfterMs?: number }>;

type Refused = { ok: false; code: string; errors?: Record<string, string>; field?: string; retryAfterMs?: number };

async function confirmed<T>(confirm: Confirm, password: unknown, work: (query: Query) => Promise<Result<T>>):
  Promise<Result<T> | Refused> {
  if (typeof password !== "string" || !password) return invalid({ password: "required" });
  const done = await confirm(password, work);
  return done.ok ? done.value : done;
}

export async function saveDestination(actor: Actor, confirm: Confirm, input: Record<string, unknown>) {
  const extra = unknownKeys(input, ["revision", "label", "bankName", "lastFour", "password"]);
  if (extra) return extra;
  const checked = validateDestination(input);
  const errors: Record<string, FieldError> = "errors" in checked ? checked.errors : {};
  const { revision } = input;
  if (typeof revision !== "string" || !revisionText.test(revision)) {
    errors.revision = revision === undefined ? "required" : "invalid";
  }
  if ("errors" in checked || errors.revision) return invalid(errors);
  if (!may(actor, "withdraw")) return refuse("denied");
  const { label, bankName, lastFour } = checked.fields;
  return confirmed(confirm, input.password, query => call(query,
    "SELECT souqak.money_destination($1::bigint,$2,$3,$4) AS answer", [revision, label, bankName, lastFour],
    answer => answer.destination as Destination));
}

/** `key` is a UUID that the page makes once for its form, so that a double click asks once. `seen` is the id of the newest
 *  withdrawal in the wallet that the page shows, null when it shows none. When there is a newer one the answer is `stale` and
 *  nothing is taken: the page reads the wallet again and asks with a new key. */
export async function requestWithdrawal(actor: Actor, confirm: Confirm, input: Record<string, unknown>) {
  const extra = unknownKeys(input, ["key", "amountMinor", "password", "seen"]);
  if (extra) return extra;
  const { key, amountMinor, seen } = input;
  const errors: Record<string, FieldError> = {};
  if (typeof key !== "string" || !uuid.test(key)) errors.key = key === undefined ? "required" : "invalid";
  if (!isAmount(amountMinor)) errors.amountMinor = amountMinor === undefined ? "required" : "invalid";
  if (seen !== null && (typeof seen !== "string" || !uuid.test(seen))) errors.seen = seen === undefined ? "required" : "invalid";
  if (Object.keys(errors).length) return invalid(errors);
  if (!may(actor, "withdraw")) return refuse("denied");
  return confirmed(confirm, input.password, query => call(query,
    "SELECT souqak.money_withdraw($1::uuid,$2::bigint,$3::uuid) AS answer", [key, amountMinor, seen], answer => answer.withdrawal));
}

// ------------------------------------------------------------------------------------------------ Staff

type Worker = Pick<Staff, "granted" | "query">;

function readList(input: Record<string, unknown>, states: string[]) {
  const extra = unknownKeys(input, ["state", "page", "size"]);
  if (extra) return extra;
  const { state, page = "1", size = "20" } = input;
  const errors: Record<string, FieldError> = {};
  if (state !== undefined && !states.includes(state as string)) errors.state = "invalid";
  if (typeof page !== "string" || !/^[1-9][0-9]{0,5}$/.test(page)) errors.page = "invalid";
  if (typeof size !== "string" || !/^([1-9]|[1-4][0-9]|50)$/.test(size)) errors.size = "invalid";
  return Object.keys(errors).length ? invalid(errors) : [state ?? null, page, size];
}

export async function listRequests(staff: Worker, input: Record<string, unknown> = {}) {
  const wanted = readList(input, ["in_transfer", "paid", "cancelled"]);
  if (!Array.isArray(wanted)) return wanted;
  if (!staffPermits(staff.granted, "staff.money.read")) return refuse("denied");
  return call(staff.query, "SELECT souqak.money_requests($1,$2::integer,$3::integer) AS answer",
    wanted, answer => answer.requests);
}

/** SIMULATED payments that succeeded after their order was over. No sale and no stock: they go back. */
export async function listLatePayments(staff: Worker, input: Record<string, unknown> = {}) {
  const wanted = readList(input, ["to_return", "returned"]);
  if (!Array.isArray(wanted)) return wanted;
  if (!staffPermits(staff.granted, "staff.money.read")) return refuse("denied");
  return call(staff.query, "SELECT souqak.money_late_payments($1,$2::integer,$3::integer) AS answer",
    wanted, answer => answer.latePayments);
}

/** Staff say that the money of this order went back. SIMULATED: no bank is asked. */
export async function returnLatePayment(staff: Worker, input: Record<string, unknown>) {
  const extra = unknownKeys(input, ["orderId", "revision"]);
  if (extra) return extra;
  const { orderId, revision } = input;
  const errors: Record<string, FieldError> = {};
  if (!isOrderId(orderId)) errors.orderId = orderId === undefined ? "required" : "invalid";
  if (typeof revision !== "string" || !revisionText.test(revision)) errors.revision = "invalid";
  if (Object.keys(errors).length) return invalid(errors);
  if (!staffPermits(staff.granted, "staff.money.manage")) return refuse("denied");
  return call(staff.query, "SELECT souqak.money_return_late($1,$2::bigint) AS answer", [orderId, revision],
    answer => answer.payment);
}

/** `state` is paid or cancelled. SIMULATED: no bank is asked whether the money arrived. */
export async function closeRequest(staff: Worker, input: Record<string, unknown>) {
  const extra = unknownKeys(input, ["id", "revision", "state"]);
  if (extra) return extra;
  const { id, revision, state } = input;
  const errors: Record<string, FieldError> = {};
  if (typeof id !== "string" || !uuid.test(id)) errors.id = id === undefined ? "required" : "invalid";
  if (typeof revision !== "string" || !revisionText.test(revision)) errors.revision = "invalid";
  if (state !== "paid" && state !== "cancelled") errors.state = "invalid";
  if (Object.keys(errors).length) return invalid(errors);
  if (!staffPermits(staff.granted, "staff.money.manage")) return refuse("denied");
  return call(staff.query, "SELECT souqak.money_close($1::uuid,$2::bigint,$3) AS answer", [id, revision, state],
    answer => answer.withdrawal);
}

/** Ledger against orders, with every difference by name. */
export async function checkLedger(staff: Worker) {
  if (!staffPermits(staff.granted, "staff.money.read")) return refuse("denied");
  return call(staff.query, "SELECT souqak.money_differences() AS answer", [], answer => answer.check);
}

// ------------------------------------------------------------------------------------------------ Routes

export function searchPart(request: Request): Record<string, unknown> {
  const params = new URL(request.url).searchParams;
  return Object.fromEntries([...new Set(params.keys())].map(key => {
    const values = params.getAll(key);
    return [key, values.length === 1 ? values[0] : values];
  }));
}

function respond(result: Result<unknown> | Refused): Response {
  if (result.ok) return send(result);
  if (result.code === "signed_out") return refuseRequest(401, "signed_out");
  const more = result as Refused;
  if (more.code === "wrong") return refuseRequest(403, "wrong", { field: more.field });
  if (more.code === "too_many") {
    return refuseRequest(429, "too_many", { retryAfterMs: more.retryAfterMs },
      { "Retry-After": String(Math.ceil(more.retryAfterMs! / 1000)) });
  }
  return send(result as Result<unknown>);
}

export type MoneyParts = Pick<Accounts, "who" | "origin" | "cookie" | "security" | "address">;

/** Under /api/vendor/money/{store} and /api/supplier/money/{store}. `path` is what follows the store. */
export function createMoney(parts: MoneyParts) {
  return async function money(request: Request, store: string, path: readonly string[] = []): Promise<Response> {
    const stopped = stop(request, parts.origin, ["GET", "POST"]);
    if (stopped) return stopped;
    try {
      const input = request.method === "POST" ? await readJson(request, 4096) : null;
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(store) || store.length > 80) return send(refuse("missing"));
      const member = await parts.who.member(request.headers, store);
      const session = parts.cookie.read(request.headers);
      if (!member || !session) return refuseRequest(401, "signed_out");
      if (input instanceof Response) return input;
      const [section, id, ...rest] = path;
      if (rest.length || (id !== undefined && section !== "transactions")) return send(refuse("missing"));

      if (input) {
        const confirm: Confirm = (password, work) => parts.security.withPassword(member, session,
          { password, step: "payout" }, { device: deviceOf(request.headers), from: parts.address(request.headers) }, work);
        if (section === "destination") return respond(await saveDestination(member, confirm, input));
        if (section === "withdrawals") return respond(await requestWithdrawal(member, confirm, input));
        return send(refuse("missing"));
      }
      const search = searchPart(request);
      if (section === undefined) return respond(await readOverview(member, search));
      if (section === "transactions") {
        return respond(id === undefined ? await listTransactions(member, search) : await readTransaction(member, id));
      }
      if (section === "statement") {
        const statement = await readStatement(member, search);
        if (!statement.ok) return respond(statement);
        const { from, to, csv } = statement.value;
        return new Response(csv, { headers: {
          "Cache-Control": "no-store", "Content-Type": "text/csv; charset=utf-8", "X-Content-Type-Options": "nosniff",
          "Content-Disposition": `attachment; filename="simulated-statement-${from}-${to}.csv"`,
        } });
      }
      if (section === "destination") {
        const wallet = await readWallet(member);
        if (!wallet.ok) return respond(wallet);
        const { destination } = wallet.value as { destination: Destination | null };
        return respond({ ok: true, value: { simulated: true, destination } });
      }
      if (section === "withdrawals") {
        const extra = unknownKeys(search, ["amount"]);
        if (extra) return respond(extra);
        return respond(search.amount === undefined ? await readWallet(member)
          : await previewWithdrawal(member, search.amount));
      }
      return send(refuse("missing"));
    } catch (error) {
      return failed(error);
    }
  };
}

type StaffParts = Pick<Accounts, "who" | "origin">;

/** Under /api/staff/money: the withdrawal requests, at /late the payments that came too late,
 *  and at /differences the check of the ledger. */
export function createStaffMoney(parts: StaffParts) {
  return async function staffMoney(request: Request, part: "requests" | "late" | "differences"): Promise<Response> {
    const stopped = stop(request, parts.origin, part === "differences" ? ["GET"] : ["GET", "POST"]);
    if (stopped) return stopped;
    try {
      const input = request.method === "POST" ? await readJson(request, 4096) : null;
      const staff = await parts.who.staff(request.headers);
      if (!staff) return refuseRequest(401, "signed_out");
      if (input instanceof Response) return input;
      if (part === "differences") return send(await checkLedger(staff));
      if (part === "late")
        return send(input ? await returnLatePayment(staff, input) : await listLatePayments(staff, searchPart(request)));
      return send(input ? await closeRequest(staff, input) : await listRequests(staff, searchPart(request)));
    } catch (error) {
      return failed(error);
    }
  };
}
