// V030, the vendor's list of suppliers: its address, its words and the heart. Used by the page and in the browser.
import type { Locale } from "./catalog.ts";
import type { Label } from "./server/business-profile.ts";
import { call, type Answer, type Send } from "./vendor-documents.ts";

export type { Partner, Partners } from "./server/business-profile.ts";

/** The name of the page. It stands here, because the server reads it for the tab: out of a "use client" file it gets no more than a reference. */
export const title = { ar: "الموردين", en: "Suppliers" };

export type SuppliersAddress = { search: string; page: string; size: string };
/** The server gives at most 50 at once. */
export const pageSizes = ["10", "20", "50"];

export function readAddress(params: URLSearchParams): SuppliersAddress {
  const [search, page, size] = ["search", "page", "size"].map(name => params.get(name)?.trim() ?? "");
  return {
    // The server refuses a search of more than 100 characters.
    search: search!.replace(/[\p{Cc}\p{Cs}\uFFFD]/gu, "").slice(0, 100).replace(/\p{Cs}$/u, "").trim(), // half an emoji at the end
    page: /^[1-9][0-9]{0,5}$/.test(page!) ? page! : "1",
    size: pageSizes.includes(size!) ? size! : pageSizes[0]!,
  };
}

/** The address of the list after a change. Every change but a page number starts again at page 1. */
export function listAddress(store: string, now: SuppliersAddress, change: Partial<SuppliersAddress> = {}): string {
  const next = { ...now, page: "1", ...change };
  const params = new URLSearchParams({ store });
  if (next.search) params.set("search", next.search);
  if (next.page !== "1") params.set("page", next.page);
  if (next.size !== pageSizes[0]) params.set("size", next.size);
  return "/vendor/suppliers?" + params;
}

/** V031, and V032 with `quote`. */
export const supplierAddress = (store: string, id: string, quote = false) =>
  `/vendor/suppliers/${encodeURIComponent(id)}${quote ? "/quote" : ""}?` + new URLSearchParams({ store });

/** One language is enough for a name: the other one stands in for a missing one. */
export const shown = (label: Partial<Label> | undefined, lang: Locale): string =>
  label?.[lang]?.trim() || label?.[lang === "ar" ? "en" : "ar"]?.trim() || "";

/** The first names of a supplier's products, and how many there are besides. */
export function productLine(products: Label[], lang: Locale, most = 3): { names: string[]; more: number } {
  const names = products.map(product => shown(product, lang)).filter(Boolean);
  return { names: names.slice(0, most), more: Math.max(0, names.length - most) };
}

/** Whole riyals without decimals, as drawn. */
export const money = (halalas: number) =>
  (halalas / 100).toLocaleString("en-US", { minimumFractionDigits: halalas % 100 ? 2 : 0 });

/** The page numbers as drawn: the first, the last and the ones around the open page. 0 stands for a gap. */
export function pageNumbers(page: number, pages: number): number[] {
  const all: number[] = [];
  for (const n of new Set([1, page - 1, page, page + 1, pages].filter(n => n >= 1 && n <= pages).sort((a, b) => a - b))) {
    const missing = n - (all.at(-1) ?? n) - 1;
    // One missing number takes no more room than the dots.
    if (missing > 0) all.push(missing === 1 ? n - 1 : 0);
    all.push(n);
  }
  return all;
}

/** Keeps a supplier among the favourites or takes it out. The request names the wanted state, so
 * after a lost answer the same request is sent once more, and its answer is certain. */
export async function setHeart(account: string, store: string, supplier: string, favorite: boolean, send: Send = fetch): Promise<Answer<unknown>> {
  const ask = () => call<unknown>(send, account, `/api/vendor/favorite-suppliers/${encodeURIComponent(store)}`, "POST", { supplier, favorite });
  const first = await ask();
  return !first.ok && first.code === "unconfirmed" ? ask() : first;
}

export function heartWords(code: string, lang: Locale): string {
  const [ar, en] = {
    signed_out: ["انتهت جلستك. سجّل الدخول لحفظ المورد.", "You are signed out. Sign in to keep the supplier."],
    denied: ["ليست لديك صلاحية لحفظ الموردين.", "You do not have the right to keep suppliers."],
    missing: ["لم يعد هذا المورد في القائمة.", "This supplier is no longer in the list."],
    unconfirmed: ["لا نعرف إن حُفظ التغيير. حمّل الصفحة من جديد لترى الحالة.", "We do not know whether this was saved. Load the page again to see it."],
  }[code] ?? ["لم يُحفظ التغيير. حاول مرة أخرى.", "This was not saved. Try again."];
  return lang === "ar" ? ar! : en!;
}
