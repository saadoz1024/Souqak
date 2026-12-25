// What the investor's pages share: their addresses, their words and the calls to the server.
// A store shows a figure only when it agreed, so a figure may be missing. It then says why and is never shown as zero.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";
import type { Access, Enquiry, Measure, StoreList, StoreView } from "./server/investor.ts";
import { money } from "./supplier-orders.ts";

type Name = { ar: string; en: string };
/** One language is enough for a name. */
export const nameOf = ({ ar, en }: Name, lang: Locale) => lang === "ar" ? ar || en : en || ar;

// ---- Addresses. `store` is always the investor's own business; the store that is looked at stands in the path.

export const pageSizes = ["10", "20", "50"];
export const sorts = ["newest", "sales", "growth", "name"] as const;
/** The server knows these three periods only, and counts whole weeks in them. */
export const periods = ["30", "7", "90"] as const;
export type Period = typeof periods[number];
export const readPeriod = (asked: string | null): Period => periods.find(days => days === asked) ?? "30";

export type StoresAddress = { search: string; category: string; city: string; watched: string; sort: string; page: string; size: string };

export function readStoresAddress(params: URLSearchParams): StoresAddress {
  const words = (name: string) => (params.get(name) ?? "").trim().slice(0, 100);
  const page = params.get("page") ?? "", size = params.get("size") ?? "", sort = params.get("sort") ?? "";
  return {
    search: words("search"), category: words("category"), city: words("city"), watched: params.get("watched") === "1" ? "1" : "",
    sort: (sorts as readonly string[]).includes(sort) ? sort : "newest",
    page: /^[1-9]\d{0,5}$/.test(page) ? page : "1", size: pageSizes.includes(size) ? size : "10",
  };
}

const withStore = (path: string, store: string, more: Record<string, string> = {}) => {
  const params = new URLSearchParams(Object.entries({ store, ...more }).filter(([, value]) => value));
  return params.size ? path + "?" + params : path;
};

/** Every change but one of the page number itself starts again at page 1. */
export function storesAddress(store: string, now: StoresAddress, change: Partial<StoresAddress> = {}): string {
  const { sort, page, size, ...rest } = { ...now, page: "1", ...change };
  return withStore("/investor/stores", store, { ...rest, ...(sort !== "newest" && { sort }), ...(size !== "10" && { size }), ...(page !== "1" && { page }) });
}

/** What the server is asked for: only what was chosen. */
export const storesQuestion = ({ search, category, city, watched, sort, page, size }: StoresAddress) =>
  ({ sort, page, size, ...(search && { search }), ...(category && { category }), ...(city && { city }), ...(watched && { watched }) });

export const homeAddress = (store: string) => withStore("/investor/home", store);
export const storeAddress = (store: string, target: string, days: Period = "30") =>
  withStore("/investor/stores/" + target, store, days === "30" ? {} : { days });
/** The chat with the owner of a store. `chat` comes from the server and is no number anybody can guess. */
export const chatAddress = (store: string, chat: string) => withStore("/investor/conversations", store, { about: "investment", id: chat });

export const messagesAddress = (store: string) => withStore("/investor/conversations", store);

export const mostStores = 4;
/** The stores in `stores=a,b`: each once, at most four, and only what can be the id of a store. */
export function readChosen(asked: string | null): string[] {
  const chosen = (asked ?? "").split(",").filter(id => id.length <= 128 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id));
  return [...new Set(chosen)].slice(0, mostStores);
}
export const compareAddress = (store: string, chosen: readonly string[], days: Period = "30") =>
  withStore("/investor/compare", store, { stores: chosen.join(","), ...(days !== "30" && { days }) }).replaceAll("%2C", ",");

// ---- Words

export const sortWords = (sort: string, lang: Locale) => ({
  newest: ["الأحدث", "Newest"], sales: ["الأعلى إيرادات", "Highest revenue"], growth: ["الأعلى نمواً", "Highest growth"], name: ["الاسم", "Name"],
}[sort] ?? ["", ""])[lang === "ar" ? 0 : 1]!;

export const periodWords = (days: Period, lang: Locale) => ({
  "7": ["آخر 7 أيام", "Last 7 days"], "30": ["آخر 30 يوم", "Last 30 days"], "90": ["آخر 90 يوم", "Last 90 days"],
}[days])[lang === "ar" ? 0 : 1]!;

/** Why a figure is not there. */
export function reasonWords(reason: Measure["reason"], lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (reason) {
    case "closed": return t("لم يشاركه المتجر", "Not shared by the store");
    case "locked": return t("غير متاح في باقتك", "Not in your plan");
    case "no_period_before": return t("لا توجد فترة سابقة", "No earlier period");
    case "not_counted": return t("لا يُحسب بعد", "Not counted yet");
    case "too_few_stores": return t("عدد المتاجر غير كافٍ", "Too few stores");
    case "too_few_orders": return t("عدد الطلبات غير كافٍ", "Too few orders");
    default: return t("لا توجد بيانات", "No data");
  }
}

export type Kind = "money" | "growth" | "rate" | "count";
/** A figure as it is read. Null for one that is missing: then `reasonWords` says why. Growth shows its sign, a rate has none. */
export function figure({ value }: Measure, kind: Kind, lang: Locale): string | null {
  if (value === null) return null;
  if (kind === "money") return money(value, lang);
  const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value);
  return kind === "count" ? number : (kind === "growth" && value > 0 ? "+" : "") + number + "%";
}

/** A sum holds only the weeks that are shown themselves. Empty when none was left out. */
export function leftOutWords(weeks: number | undefined, lang: Locale): string {
  if (!weeks) return "";
  if (lang === "en") return weeks === 1 ? "Without 1 week that had too few orders" : `Without ${weeks} weeks that had too few orders`;
  return weeks === 1 ? "دون أسبوع واحد كانت طلباته قليلة" : weeks === 2 ? "دون أسبوعين كانت طلباتهما قليلة"
    : weeks <= 10 ? `دون ${weeks} أسابيع كانت طلباتها قليلة` : `دون ${weeks} أسبوعاً كانت طلباتها قليلة`;
}

// ---- The chart of weeks. The server gives every store the same whole weeks, so a week has the same place in each list.

type Week = StoreView["weeks"][number];

/** The runs of weeks that have a figure, as places in the list. A missing week ends a run, so no line is drawn over it. */
export function runs(values: readonly (number | null)[]): number[][] {
  const found: number[][] = [];
  values.forEach((value, i) => {
    if (value === null) return;
    if (i && values[i - 1] !== null) found.at(-1)!.push(i); else found.push([i]);
  });
  return found;
}

/** The amounts that get a line across the chart: from zero to a round one that holds the highest. In halalas, like the server's. */
export function amountLines(highest: number): number[] {
  const most = Math.max(highest / 100, 4), power = 10 ** Math.floor(Math.log10(most / 4));
  const step = [1, 2, 2.5, 5, 10].map(part => part * power).find(part => part * 4 >= most)!;
  return Array.from({ length: Math.ceil(most / step) + 1 }, (_, i) => i * step * 100);
}

export const shortMoney = (minor: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(minor / 100);
export const shortDay = (at: string, lang: Locale) => new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB",
  { day: "numeric", month: "short", timeZone: "Asia/Riyadh" }).format(new Date(at));

/** How many weeks have no revenue, and why. Empty when every week has one. */
export function gapWords(weeks: readonly Pick<Week, "salesMinor">[], lang: Locale): string {
  const missing = weeks.filter(week => week.salesMinor.value === null), count = missing.length;
  if (!count) return "";
  const why = [...new Set(missing.map(week => reasonWords(week.salesMinor.reason, lang)))].join(lang === "ar" ? "، " : ", ");
  if (count === weeks.length) return why;
  if (lang === "en") return (count === 1 ? "1 week has no figure: " : count + " weeks have no figure: ") + why;
  return (count === 1 ? "أسبوع واحد بلا رقم: " : count === 2 ? "أسبوعان بلا رقم: " : count <= 10 ? count + " أسابيع بلا رقم: " : count + " أسبوعاً بلا رقم: ") + why;
}

/** What a store or the plan keeps closed, for the line on its card. */
export const nothingOpen = (access: Access) => Object.values(access).every(state => state !== "open");
export const anythingLocked = (access: Access) => Object.values(access).includes("locked");

export const interests = ["partnership", "growth", "operating", "other"] as const;
export type Interest = typeof interests[number];
export const interestWords = (interest: string, lang: Locale) => ({
  partnership: ["شراكة", "Partnership"], growth: ["تمويل النمو", "Growth funding"], operating: ["تمويل التشغيل", "Operating funding"], other: ["غير ذلك", "Something else"],
}[interest] ?? ["غير ذلك", "Something else"])[lang === "ar" ? 0 : 1]!;

export const enquiryWords = (state: string, lang: Locale) => ({
  new: ["جديد", "New"], read: ["مقروء", "Read"], answered: ["تم الرد", "Answered"], declined: ["مرفوض", "Declined"], withdrawn: ["مسحوب", "Withdrawn"],
}[state] ?? ["", ""])[lang === "ar" ? 0 : 1]!;

// ---- Calls. Each answers with what was read, or with the reason it did not work.

const known = ["denied", "missing", "stale", "state", "invalid", "used", "unconfirmed", "signed_out", "other_account",
  "messages_closed", "investors_closed"] as const;
export type Refusal = typeof known[number] | "failed";
type Send = (address: string, init: RequestInit) => Promise<Response>;

async function ask<T>(send: Send, account: string, address: string, body: object | null, good: (found: unknown) => found is T): Promise<T | Refusal> {
  // A read that got lost changed nothing. A write may have been saved.
  const lost: Refusal = body ? "unconfirmed" : "failed";
  try {
    const response = await send(address, {
      credentials: "same-origin", signal: AbortSignal.timeout(20_000),
      ...(body ? { method: "POST", headers: { "Content-Type": "application/json", ...forAccount(account) }, body: JSON.stringify(body) }
        : { cache: "no-store", headers: forAccount(account) }),
    });
    const answer = await response.json().catch(() => null) as { result?: unknown; error?: unknown } | null;
    const result = answer?.result;
    if (response.ok) return good(result) ? result : lost;
    const code = known.find(name => name === answer?.error);
    // Without an answer of ours, as from a proxy (502, 504), nobody knows whether it was saved.
    return code ?? (response.status >= 500 && !answer?.error ? lost : "failed");
  } catch {
    return lost;
  }
}

const isObject = (found: unknown): found is object => typeof found === "object" && found !== null;
const isList = (found: unknown): found is StoreList => isObject(found) && Array.isArray((found as StoreList).stores);
const isEnquiry = (found: unknown): found is Enquiry => isObject(found) && typeof (found as Enquiry).id === "string" && enquiryWords((found as Enquiry).state, "en") !== "";

/** For the window that adds a store to a comparison. */
export const findStores = (account: string, store: string, search: string, send: Send = fetch) =>
  ask(send, account, `/api/investor/stores/${store}?` + new URLSearchParams({ size: "10", sort: "name", ...(search && { search }) }), null, isList);

export const setWatched = (account: string, store: string, target: string, watched: boolean, send: Send = fetch) =>
  ask(send, account, `/api/investor/watchlist/${store}`, { store: target, watched }, isObject);

/** One per opened form. The same one sent again writes nothing twice: the server knows its key. */
export type Letter = { key: string; store: string; interest: Interest; amount: string; goal: string; message: string };
export const sendEnquiry = (account: string, store: string, letter: Letter, send: Send = fetch) =>
  ask(send, account, `/api/investor/enquiries/${store}`, letter, isEnquiry);

export const canWithdraw = ({ state }: Pick<Enquiry, "state">) => state === "new" || state === "read" || state === "answered";
export const withdraw = (account: string, store: string, { id, revision }: Pick<Enquiry, "id" | "revision">, send: Send = fetch) =>
  ask(send, account, `/api/investor/enquiries/${store}/${id}`, { action: "withdraw", revision }, isEnquiry);

export type ReportFile = { filename: string; csv: string };
const isFile = (found: unknown): found is ReportFile => isObject(found) && typeof (found as ReportFile).csv === "string";
/** Nothing is changed by it, so a lost answer is a failure and not a doubt. */
export async function exportComparison(account: string, store: string, chosen: readonly string[], days: Period, lang: Locale, send: Send = fetch): Promise<ReportFile | Refusal> {
  const answer = await ask(send, account, `/api/investor/compare/${store}/export`, { stores: chosen.join(","), days, language: lang }, isFile);
  return answer === "unconfirmed" ? "failed" : answer;
}

export const refused = (answer: unknown): answer is Refusal => typeof answer === "string";

export function refusalWords(refusal: Refusal, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (refusal) {
    case "denied": return t("ليست لديك صلاحية لهذا الإجراء. اطلبها من مالك حساب المستثمر.", "You do not have the right to do this. Ask the owner of the investor account for it.");
    case "missing": return t("لم يعد هذا المتجر متاحاً للمستثمرين.", "This store is no longer open to investors.");
    case "stale": case "state": return t("تغيّر الطلب قبل أن تحفظ. هذه حالته الآن.", "The enquiry changed before you saved. This is how it stands now.");
    case "invalid": return t("لم يقبل النظام ما كتبته. راجعه ثم حاول مرة أخرى.", "What you wrote was not accepted. Check it, then try again.");
    case "used": return t("أُرسلت رسالتك السابقة من هذه النافذة. أغلقها وافتحها من جديد لتكتب رسالة أخرى.", "Your earlier message from this window was sent. Close it and open it again to write another one.");
    case "unconfirmed": return t("انقطع الاتصال، وقد يكون الطلب وصل. أعد المحاولة: لن يُنفّذ مرتين.", "The connection broke, so it may have arrived. Try again: it will not be done twice.");
    case "signed_out": return t("انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", "Your session has ended. Sign in, then try again.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "Another account is signed in on this browser now.");
    case "messages_closed": return t("الرسائل غير متاحة على سوقك بعد.", "Messages are not open on Souqak yet.");
    case "investors_closed": return t("أرقام المتاجر غير متاحة للمستثمرين بعد.", "Stores' figures are not open to investors yet.");
    case "failed": return t("تعذّر تنفيذ ذلك الآن، ولم يتغير شيء. حاول مرة أخرى.", "This did not work just now. Nothing changed. Try again.");
  }
}
