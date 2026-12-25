// The customers of a store as its pages use them (V013 to V015): the address, the calls and the words. Browser and server.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";
import type { Blocked, CustomerDetail } from "./server/customers.ts";
import { pageSizes } from "./supplier-orders.ts";

export const states = ["active", "inactive", "blocked"] as const;
export type Shown = typeof states[number];
export const stateWords: Record<Shown, readonly [ar: string, en: string]> = {
  active: ["نشط", "Active"], inactive: ["غير نشط", "Inactive"], blocked: ["محظور", "Blocked"],
};
/** Blocked goes before active: that is what the store must see. */
export const stateOf = ({ state, blocked }: { state: "active" | "inactive"; blocked: boolean }): Shown => blocked ? "blocked" : state;

/** What the address of the list says. `customer`: the open one, a part of the path. */
export type CustomerAddress = { search: string; city: string; state: string; page: string; size: string; customer: string };
const names = ["search", "city", "state", "page", "size"] as const;
export const path = "/vendor/customers";
const plain = (value: string) => value.replace(/[\p{Cc}\p{Cs}\uFFFD]/gu, "").slice(0, 100).trim();

/** A value that is not one of ours counts as not chosen, so that the page still opens. */
export function readAddress(params: URLSearchParams, customer = ""): CustomerAddress {
  const [search, city, state, page, size] = names.map(name => params.get(name)?.trim() ?? "") as [string, string, string, string, string];
  return {
    search: plain(search), city: plain(city),
    state: (states as readonly string[]).includes(state) ? state : "",
    page: /^[1-9][0-9]{0,4}$/.test(page) ? page : "1",
    size: pageSizes.includes(size) ? size : pageSizes[0]!,
    customer: /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(customer) ? customer : "",
  };
}
/** Another choice starts again at page 1. */
export function listAddress(store: string, now: CustomerAddress, change: Partial<CustomerAddress>): string {
  const next = { ...now, page: "1", ...change };
  const params = new URLSearchParams({ store });
  for (const name of names)
    if (next[name] && !(name === "page" && next.page === "1") && !(name === "size" && next.size === pageSizes[0])) params.set(name, next[name]);
  return path + (next.customer && "/" + next.customer) + "?" + params;
}

const orderWords: Record<string, readonly [ar: string, en: string]> = {
  new: ["جديد", "New"], accepted: ["قيد التنفيذ", "Processing"], shipped: ["تم الشحن", "Shipped"], completed: ["مكتمل", "Completed"], cancelled: ["ملغى", "Cancelled"],
};
export const orderWord = (status: string, lang: Locale) => (orderWords[status] ?? ["حالة غير معروفة", "Unknown status"])[lang === "ar" ? 0 : 1];
/** The month in Riyadh. */
export const month = (at: string, lang: Locale) => new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB",
  { month: "long", year: "numeric", timeZone: "Asia/Riyadh" }).format(new Date(at));

export type Refusal = "denied" | "missing" | "stale" | "invalid" | "unconfirmed" | "signed_out" | "other_account" | "closed" | "failed";
const refusals: ReadonlySet<string> = new Set(["denied", "missing", "stale", "invalid", "unconfirmed", "signed_out", "other_account"]);
export const refusal = (code: unknown): Refusal => code === "customers_closed" ? "closed" : typeof code === "string" && refusals.has(code) ? code as Refusal : "failed";

type Send = (address: string, init: RequestInit) => Promise<Response>;
/** `write`: without an answer of ours, as from a proxy (502, 504), nobody knows whether it was saved. */
async function call<T>(send: Send, account: string, address: string, body: object | null, write: boolean, fits: (value: Partial<T>) => boolean): Promise<T | Refusal> {
  const lost = write ? "unconfirmed" : "failed";
  try {
    const response = await send(address, {
      credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(30_000),
      headers: { ...forAccount(account), ...(body && { "Content-Type": "application/json" }) }, ...(body && { method: "POST", body: JSON.stringify(body) }),
    });
    const said = await response.json().catch(() => null) as { result?: T; error?: unknown } | null;
    if (response.ok) return said?.result && fits(said.result) ? said.result : lost;
    return said?.error ? refusal(said.error) : response.status >= 500 ? lost : "failed";
  } catch {
    return lost;
  }
}
const at = (store: string, rest: string) => `/api/vendor/customers/${store}/${rest}`;

/** One page of the customer's orders comes with it. */
export const readCustomer = (account: string, store: string, id: string, page: number, size: string, send: Send = fetch) =>
  call<CustomerDetail>(send, account, at(store, `${id}?page=${page}&size=${size}`), null, false, value => value.id === id && Array.isArray(value.orderList));

/** The same block again changes nothing, so a lost answer may be asked for again. */
export type Attempt = { action: "block"; reason: string; revision: string } | { action: "unblock"; revision: string };
export const setBlock = (account: string, store: string, id: string, attempt: Attempt, send: Send = fetch) =>
  call<Blocked>(send, account, at(store, id), attempt, true, value => value.id === id && value.blocked === (attempt.action === "block") && typeof value.revision === "string");

export type CustomerFile = { filename: string; csv: string; rows: number; limited: boolean };
export function exportCustomers(account: string, store: string, lang: Locale, { search, city, state }: Pick<CustomerAddress, "search" | "city" | "state">, send: Send = fetch) {
  const body = { language: lang, ...(search && { search }), ...(city && { city }), ...(state && { state }) };
  return call<CustomerFile>(send, account, at(store, "export"), body, false, value => typeof value.csv === "string" && typeof value.filename === "string");
}

export function refusalWords(code: Refusal, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (code) {
    case "denied": return t("ليست لديك صلاحية لهذا الإجراء. اطلبها من مالك المتجر.", "You do not have the right to do this. Ask the store's owner for it.");
    case "missing": return t("لم نجد هذا العميل في متجرك.", "We could not find this customer in your store.");
    case "stale": return t("تغيّرت حالة العميل قبل أن تحفظ. هذه حالته الآن.", "The customer changed before you saved. This is how it stands now.");
    case "invalid": return t("لم يقبل النظام هذا التغيير. راجع ما كتبته ثم حاول مرة أخرى.", "This change was not accepted. Check what you wrote, then try again.");
    case "unconfirmed": return t("انقطع الاتصال، وقد يكون التغيير حُفظ. أعد المحاولة: لن يُنفّذ مرتين.", "The connection broke, so the change may have been saved. Try again: it will not be done twice.");
    case "signed_out": return t("انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", "Your session has ended. Sign in, then try again.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح. حمّل الصفحة من جديد.", "Another account is signed in on this browser now. Load the page again.");
    case "closed": return t("قائمة العملاء غير متاحة هنا بعد.", "The customer list is not available here yet.");
    case "failed": return t("تعذّر تنفيذ ذلك الآن، ولم يتغير شيء. حاول مرة أخرى.", "This did not work just now. Nothing changed. Try again.");
  }
}
