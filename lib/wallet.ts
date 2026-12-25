// The wallet of a store (V018, V020, S012), taking money out of it (V019, S013) and the investor's plan (I004): what
// stands in the address, what the server answers and what the pages ask of it. Amounts are whole halalas.
// The money is SIMULATED: lib/server/ledger.ts and lib/server/plans.ts.
import type { Locale } from "./catalog.ts";
import { money as written } from "./supplier-orders.ts";
import { minorOf } from "./supplier-quotes.ts";
import { call, type Answer, type Send } from "./vendor-documents.ts";

export type WalletKind = "vendor" | "supplier";
export const periods = ["all", "today", "week", "month", "year"] as const;
export type Period = (typeof periods)[number];
export const lineKinds = ["sale", "fee", "refund", "withdrawal", "withdrawal_cancelled"] as const;
export type LineKind = (typeof lineKinds)[number];
/** An earning is on the way or available. In transfer, paid and cancelled belong to withdrawals only. */
export const lineStates = ["on_the_way", "available", "in_transfer", "paid", "cancelled"] as const;
export type LineState = (typeof lineStates)[number];

export type Line = { id: string; kind: LineKind; state: LineState; source: string | null; orderId: string | null; number: string | null;
  withdrawalId: string | null; amountMinor: number; at: string };
export type History = { page: number; size: number; total: number; states: Partial<Record<LineState, number>>; lines: Line[] };
export type Day = { day: string; amountMinor: number };
export type Overview = { asOf: string; availableMinor: number; onTheWayMinor: number; inTransferMinor: number; earnedMinor: number;
  earnedTodayMinor: number; changePercent: number | null; last30: Day[]; previous30: Day[] };
/** Only the last four characters of an account number are ever taken or shown. `revision` is "0" before the first account. */
export type Destination = { label: string; bankName: string; lastFour: string; revision: string };
export type Withdrawal = { id: string; amountMinor: number; feeMinor: number; receiveMinor: number; state: "in_transfer" | "paid" | "cancelled";
  label: string; bankName: string; lastFour: string; requestedAt: string };
/** Why this person may not take money out: only the one owner of the store may. */
export type WithdrawClosed = "no_right" | "owner_only" | "several_owners" | "no_owner" | "no_record" | "owner_not_active";
export type Wallet = { availableMinor: number; feeMinor: number; releaseDays: number; destination: Destination | null; withdrawals: Withdrawal[];
  withdrawClosed: WithdrawClosed | null };
export type Preview = { amountMinor: number; feeMinor: number; receiveMinor: number; availableMinor: number };

// ------------------------------------------------------------------------------------------------ The address

export type WalletAddress = { period: Period; state: LineState | ""; kind: LineKind | ""; month: string; page: string; size: string };
export const sizes = ["10", "20", "50"];
const start: WalletAddress = { period: "all", state: "", kind: "", month: "", page: "1", size: "10" };

/** Anything the server would refuse counts as not written. */
export function readWalletAddress(params: URLSearchParams): WalletAddress {
  const among = <T extends string>(name: string, allowed: readonly T[]) => allowed.find(value => value === params.get(name));
  const month = params.get("month") ?? "", page = params.get("page") ?? "";
  return { period: among("period", periods) ?? "all", state: among("state", lineStates) ?? "", kind: among("kind", lineKinds) ?? "",
    month: /^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(month) ? month : "", page: /^[1-9][0-9]{0,4}$/.test(page) ? page : "1", size: among("size", sizes) ?? "10" };
}

/** Another choice begins at the first page. */
export function walletAddress(kind: WalletKind, store: string, address: WalletAddress = start, change: Partial<WalletAddress> = {}): string {
  const next = { ...address, page: "1", ...change }, params = new URLSearchParams();
  if (store) params.set("store", store);
  for (const name of Object.keys(start) as (keyof WalletAddress)[]) if (next[name] !== start[name]) params.set(name, next[name]);
  return `/${kind}/wallet` + (params.size ? "?" + params : "");
}

export const historyQuestion = ({ state, kind, month, page, size }: WalletAddress) =>
  ({ page, size, ...(state && { state }), ...(kind && { kind }), ...(month && { month }) });

// ------------------------------------------------------------------------------------------------ Days and figures

const riyadh = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" });
export const riyadhDay = (at: number | string) => riyadh.format(new Date(at));

/** This month and the eleven before it, newest first. */
export function lastMonths(now: number): string[] {
  const [year, month] = riyadhDay(now).split("-").map(Number) as [number, number];
  return Array.from({ length: 12 }, (_, back) => new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 7));
}

/** An amount on the wallet's page, which can be less than nothing. In Arabic a browser draws a bare minus behind the number. Set apart
 * (U+2066 to U+2069) the two stay together, and the currency stands on the same side as for every other amount. */
export const amount = (minor: number, lang: Locale) => lang === "ar" ? written(minor, lang).replace(/-[\d.,]+/, "\u2066$&\u2069") : written(minor, lang);

export const monthName = (month: string, lang: Locale) => new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB",
  { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(month + "-01"));

const total = (days: readonly { amountMinor: number }[]) => days.reduce((sum, { amountMinor }) => sum + amountMinor, 0);

/** The last 30 days beside the 30 before. Against nothing there is no percentage. */
export function compareDays(last: readonly Day[], before: readonly Day[]) {
  const [now, then] = [total(last), total(before)];
  return { sum: now, percent: then ? Math.round((now - then) * 100 / Math.abs(then)) : null };
}

/** Asked for today and still in transfer. The server gives the last 100 requests: null when they may not hold the whole day. */
export function movedToday(withdrawals: readonly Withdrawal[], now: number): number | null {
  const today = withdrawals.filter(({ requestedAt }) => riyadhDay(requestedAt) === riyadhDay(now));
  if (today.length >= 100) return null;
  return total(today.filter(({ state }) => state === "in_transfer"));
}

/** Round lines for a chart, lowest first. A day of refunds lies below nothing, so the scale can begin under 0. */
export function chartLines(amounts: readonly number[]): number[] {
  const high = Math.max(0, ...amounts), low = Math.min(0, ...amounts), rough = Math.max(high - low, 100) / 5;
  const power = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 5, 10].map(n => n * power).find(size => size >= rough)!;
  const first = Math.floor(low / step), last = Math.ceil(high / step);
  return Array.from({ length: last - first + 1 }, (_, n) => (first + n) * step);
}

// ------------------------------------------------------------------------------------------------ Taking money out

export type AmountError = "empty" | "invalid" | "too_small" | "too_much";
/** The server checks again. Here it is for an answer while a person types. */
export function amountError(typed: string, { availableMinor, feeMinor }: Pick<Wallet, "availableMinor" | "feeMinor">): AmountError | null {
  const minor = minorOf(typed);
  return !typed.trim() ? "empty" : minor === null ? "invalid" : minor <= feeMinor ? "too_small" : minor > availableMinor ? "too_much" : null;
}

const round = [100, 200, 500, 1_000, 2_000, 5_000, 10_000, 20_000, 50_000, 100_000, 200_000, 500_000].map(riyals => riyals * 100);
/** At most four round amounts below what is there, and all of it. */
export function suggestions({ availableMinor, feeMinor }: Pick<Wallet, "availableMinor" | "feeMinor">): number[] {
  if (availableMinor <= feeMinor) return [];
  return [...round.filter(minor => minor > feeMinor && minor < availableMinor).slice(-4), availableMinor];
}

const money = (kind: WalletKind, store: string, part: string) => `/api/${kind}/money/${store}/${part}`;
export const statementHref = (kind: WalletKind, store: string, from: string, to: string) => money(kind, store, `statement?from=${from}&to=${to}`);

export const readWalletNow = (account: string, kind: WalletKind, store: string, send: Send = fetch) =>
  call<Wallet>(send, account, money(kind, store, "withdrawals"), "GET");
/** Amount, fee and what arrives, as the server works them out. Nothing moves. */
export const previewWithdrawal = (account: string, kind: WalletKind, store: string, amountMinor: number, send: Send = fetch) =>
  call<Preview>(send, account, money(kind, store, "withdrawals?amount=" + amountMinor), "GET");
/** Asked right before money moves. `null`: the server still works with the figures the person sees. Otherwise its own figures. Nothing moves.
 *  For a request in doubt the balance does not count: its own money may be missing from it already. */
export async function changedFigures(account: string, kind: WalletKind, store: string, { amountMinor, lost }: Pick<Attempt, "amountMinor" | "lost">,
  seen: Pick<Preview, "feeMinor" | "receiveMinor" | "availableMinor">, send: Send = fetch): Promise<Answer<Preview | null>> {
  const answer = await previewWithdrawal(account, kind, store, amountMinor, send);
  return answer.ok && answer.value.feeMinor === seen.feeMinor && answer.value.receiveMinor === seen.receiveMinor && (lost || answer.value.availableMinor === seen.availableMinor)
    ? { ok: true, value: null } : answer;
}
/** The same `key` with the same amount answers the request that was already made: asking again never takes the money twice.
 *  `seen` is the newest withdrawal the person had before them. When the store has a newer one, such as from a second tab, the server takes nothing and says `stale`. */
export const askWithdrawal = (account: string, kind: WalletKind, store: string, { key, amountMinor, known }: Pick<Attempt, "key" | "amountMinor" | "known">, password: string, send: Send = fetch) =>
  call<Withdrawal>(send, account, money(kind, store, "withdrawals"), "POST", { key, amountMinor, password, seen: known[0] ?? null });

/** One request for money. `known`: the requests that stood in the store's list before it, the newest first. They stay what they were when it is sent again:
 *  with a newer one it could take the money a second time. `lost`: it was sent, and nobody knows whether it was made.
 *  `sentAt`: when it was sent the last time. */
export type Attempt = { key: string; amountMinor: number; known: string[]; lost: boolean; sentAt: number };
/** A new withdrawal of the same amount. It can come from another device too, so it never proves that this request was made: only its key does. */
const alikeOf = ({ amountMinor, known }: Attempt, withdrawals: readonly Withdrawal[]) =>
  withdrawals.find(one => one.amountMinor === amountMinor && !known.includes(one.id));

/** The store's newest withdrawal, when it was not in the list the person had before them. */
export const newerThan = ({ known }: Pick<Attempt, "known">, { withdrawals: [newest] }: Pick<Wallet, "withdrawals">) => newest && !known.includes(newest.id) ? newest : null;

const place = (account: string, kind: WalletKind, store: string) => ["souqak.withdrawal", account, kind, store].join(".");
function keep(where: string, attempt: Attempt | null) {
  try {
    if (attempt) sessionStorage.setItem(where, JSON.stringify(attempt)); else sessionStorage.removeItem(where);
  } catch { /* Storage is closed: then the key lives as long as the window. */ }
}
/** For this long after it was sent a request may still arrive. The browser itself gives up after 20 seconds. */
const onItsWay = 10 * 60_000;

/** The request still in doubt, also after the window was closed or the page was loaded again. It ends by itself only when the request can no
 *  longer arrive and the list has a withdrawal of its amount: whether that one is this request or another device's, nothing more will come. */
export function readLost(account: string, kind: WalletKind, store: string, withdrawals: readonly Withdrawal[]): Attempt | null {
  let kept: Partial<Attempt> | null = null;
  try { kept = JSON.parse(sessionStorage.getItem(place(account, kind, store)) ?? "null"); } catch { /* Not ours, or storage is closed. */ }
  if (typeof kept?.key !== "string" || !Number.isSafeInteger(kept.amountMinor) || !Array.isArray(kept.known)) return null;
  const attempt = { ...kept, sentAt: kept.sentAt ?? Date.now(), lost: true } as Attempt;
  return alikeOf(attempt, withdrawals) && Date.now() >= attempt.sentAt + onItsWay ? null : attempt;
}

/** While a request is in doubt neither its key nor its amount changes. */
export const attemptFor = (kept: Attempt | null, amountMinor: number, withdrawals: readonly Withdrawal[]): Attempt =>
  kept && (kept.lost || kept.amountMinor === amountMinor) ? kept
    : { key: crypto.randomUUID(), amountMinor, known: withdrawals.map(({ id }) => id), lost: false, sentAt: 0 };

/** Asks for the money once, however often it is called with one attempt. After a lost answer the same request is sent once more: by its key the
 *  server answers the one it made, or makes it now. Afterwards `attempt.lost` says whether it is still in doubt. */
export async function takeOut(account: string, kind: WalletKind, store: string, attempt: Attempt, password: string, send: Send = fetch): Promise<Answer<Withdrawal>> {
  const where = place(account, kind, store);
  const ask = () => {
    // Kept before it is sent: the page may be gone before the answer comes.
    attempt.sentAt = Date.now();
    keep(where, attempt);
    return askWithdrawal(account, kind, store, attempt, password, send);
  };
  let answer = await ask();
  if (!answer.ok && answer.code === "unconfirmed") {
    attempt.lost = true;
    answer = await ask();
  }
  // The server looks for the key before it looks at the list, the amount and the bank account, so a request refused for those was never made.
  // After `stale` this one can never be made any more, also when an earlier try is still on its way: the store keeps its newer withdrawal.
  // Every other refusal, such as a wrong password, comes before that and says nothing about an earlier try.
  if (answer.ok || answer.fields.amountMinor || answer.code === "no_destination" || answer.code === "stale") attempt.lost = false;
  if (!attempt.lost) keep(where, null);
  return answer;
}

/** Reads the store's list for somebody who wants to start again. Long after the request was sent it can no longer arrive: then a new one may begin, and
 *  `alike` is a withdrawal of its amount, from this request or from another device. Before that it stays in doubt until `waitUntil`. Nothing moves. */
export async function settleLost(account: string, kind: WalletKind, store: string, attempt: Attempt, send: Send = fetch): Promise<Answer<{ wallet: Wallet; alike: Withdrawal | null; waitUntil: number | null }>> {
  const arrivesUntil = attempt.sentAt + onItsWay, over = Date.now() >= arrivesUntil, read = await readWalletNow(account, kind, store, send);
  if (!read.ok) return read;
  const alike = alikeOf(attempt, read.value.withdrawals) ?? null;
  if (over) { attempt.lost = false; keep(place(account, kind, store), null); }
  return { ok: true, value: { wallet: read.value, alike, waitUntil: over ? null : arrivesUntil } };
}
export const saveDestination = (account: string, kind: WalletKind, store: string, revision: string,
  { label, bankName, lastFour }: Omit<Destination, "revision">, password: string, send: Send = fetch) =>
  call<Destination>(send, account, money(kind, store, "destination"), "POST", { revision, label, bankName, lastFour, password });

// ------------------------------------------------------------------------------------------------ The investor's plan

/** A price of 0 means that nobody has decided it, never that the plan is free. */
export type InvestorPlan = { id: string; nameAr: string; nameEn: string; featuresAr: string[]; featuresEn: string[]; monthlyMinor: number;
  yearlyMinor: number; recommended: boolean };
export type PlanPeriod = "month" | "year";
export type PlanPage = { revision: string; plans: InvestorPlan[]; current: { planId: string; period: PlanPeriod; renewsOn: string | null; endsOn: string | null;
  nextPlanId: string | null; nextPeriod: PlanPeriod | null } | null };

export type PlanChange = { action: "choose"; planId: string; period: PlanPeriod } | { action: "stop" };

const planPlace = (store: string) => "/api/business/plan/" + store;
export const readPlanNow = (account: string, store: string, send: Send = fetch) => call<PlanPage>(send, account, planPlace(store), "GET");

/** `now` is what the page shows from here on. Only the server's yes counts as one: after a lost or a late answer the plan is read again
 *  (`read_again`), and when that fails too nobody knows (`reload`). `stop` lets the plan run to its last day. */
export async function changePlan(account: string, store: string, now: PlanPage, change: PlanChange, send: Send = fetch): Promise<{ now: PlanPage; code: string | null }> {
  // The revision keeps one press from counting twice: the server refuses a second change of the same one.
  const answer = await call<PlanPage>(send, account, planPlace(store), "POST", { revision: now.revision, key: crypto.randomUUID(), ...change });
  if (answer.ok) return { now: answer.value, code: null };
  if (!["unconfirmed", "stale", "unknown_plan", "missing"].includes(answer.code)) return { now, code: answer.code };
  const read = await readPlanNow(account, store, send);
  return read.ok ? { now: read.value, code: "read_again" } : { now, code: "reload" };
}
