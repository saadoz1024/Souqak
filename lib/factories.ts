// S014 and S015, the supplier's list of factories and one factory: their addresses, their words and the heart. Used by the pages
// and in the browser.
import type { Locale } from "./catalog.ts";
import type { Label } from "./server/business-profile.ts";
import { pageSizes } from "./supplier-orders.ts";
import { call, type Answer, type Send } from "./vendor-documents.ts";

export type { Partner, Partners } from "./server/business-profile.ts";

/** The names of the pages. Here and not beside the components: a page on the server gets only a reference out of a browser file, not the words. */
export const factoriesTitle = { ar: "المصانع", en: "Factories" };
export const factoryTitle = { ar: "تفاصيل المصنع", en: "Factory details" };

export type FactoriesAddress = { search: string; page: string; size: string };

/** What stands in an address may come from anywhere: control signs and half an emoji are taken out, and the server refuses more
 * than 100 characters. */
export const searchWords = (value: string | null) =>
  (value ?? "").replace(/[\p{Cc}\p{Cs}\uFFFD]/gu, "").trim().slice(0, 100).replace(/\p{Cs}$/u, "").trim();
export const pageNumber = (value: string | null) => /^[1-9][0-9]{0,4}$/.test(value ?? "") ? value! : "1";

export function readFactories(params: URLSearchParams): FactoriesAddress {
  const size = params.get("size") ?? "";
  return { search: searchWords(params.get("search")), page: pageNumber(params.get("page")), size: pageSizes.includes(size) ? size : pageSizes[0]! };
}

/** The address of the list after a change. Every change but one of the page number starts again at page 1. */
export function factoriesAddress(store: string, now: FactoriesAddress, change: Partial<FactoriesAddress> = {}): string {
  const { search, page, size } = { ...now, page: "1", ...change };
  return "/supplier/factories?" + new URLSearchParams({ store, ...(search && { search }), ...(page !== "1" && { page }), ...(size !== pageSizes[0] && { size }) });
}

export const factoryAddress = (store: string, factory: string) => `/supplier/factories/${encodeURIComponent(factory)}?` + new URLSearchParams({ store });

/** A new request, with a factory already chosen when it starts on the page of one. */
export const newRequestAddress = (store: string, factory = "") => "/supplier/manufacturing/new?" + new URLSearchParams({ store, ...(factory && { factory }) });

/** One language is enough for a name: the other one stands in for a missing one. */
export const shown = (label: Partial<Label> | null | undefined, lang: Locale): string =>
  label?.[lang]?.trim() || label?.[lang === "ar" ? "en" : "ar"]?.trim() || "";

/** The Arabic word changes with the number: one, two, 3 to 10, and from 11 on. */
function counted(count: number, lang: Locale, ar: readonly [string, string, string, string], en: readonly [string, string]): string {
  const number = count.toLocaleString("en-US");
  if (lang === "en") return number + " " + en[count === 1 ? 0 : 1];
  if (count === 1 || count === 2) return ar[count - 1]!;
  const rest = count % 100;
  return number + " " + (rest >= 3 && rest <= 10 ? ar[2] : rest >= 11 ? ar[3] : ar[0].split(" ")[0]);
}
export const countDays = (count: number, lang: Locale) => counted(count, lang, ["يوم واحد", "يومان", "أيام", "يومًا"], ["day", "days"]);
export const countFactories = (count: number, lang: Locale) => counted(count, lang, ["مصنع واحد", "مصنعان", "مصانع", "مصنعًا"], ["factory", "factories"]);
export const countUnits = (count: number, lang: Locale) => counted(count, lang, ["قطعة واحدة", "قطعتان", "قطع", "قطعة"], ["piece", "pieces"]);

/** Keeps a factory among the favourites or takes it out. The request names the wanted state, so after a lost answer the same
 * request is sent once more, and its answer is certain. */
export async function setHeart(account: string, store: string, factory: string, favorite: boolean, send: Send = fetch): Promise<Answer<unknown>> {
  const ask = () => call<unknown>(send, account, `/api/supplier/favorite-factories/${encodeURIComponent(store)}`, "POST", { factory, favorite });
  const first = await ask();
  return !first.ok && first.code === "unconfirmed" ? ask() : first;
}

export function heartWords(code: string, lang: Locale): string {
  const [ar, en] = {
    signed_out: ["انتهت جلستك. سجّل الدخول لحفظ المصنع.", "You are signed out. Sign in to keep the factory."],
    denied: ["ليست لديك صلاحية لحفظ المصانع.", "You do not have the right to keep factories."],
    missing: ["لم يعد هذا المصنع في القائمة.", "This factory is no longer in the list."],
    unconfirmed: ["لا نعرف إن حُفظ التغيير. حمّل الصفحة من جديد لترى الحالة.", "We do not know whether this was saved. Load the page again to see it."],
  }[code] ?? ["لم يُحفظ التغيير. حاول مرة أخرى.", "This was not saved. Try again."];
  return lang === "ar" ? ar! : en!;
}
