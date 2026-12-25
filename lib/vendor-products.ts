// The vendor's product list (V056): its address, the calls that change a product, and what the person reads.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";
import { categories } from "./labels.ts";
import type { Action, ListedProduct } from "./server/products.ts";

export type ListAddress = { search: string; category: string; status: string; stock: string; page: string; size: string };
const names = ["search", "category", "status", "stock", "page", "size"] as const;
export const pageSizes = ["10", "20", "50"];

/** Reads the address. A value that the list does not know counts as not chosen, so an old link still opens. */
export function readAddress(params: URLSearchParams, stocks = /^(in|out)$/): ListAddress {
  const [search, category, status, stock, page, size] = names.map(name => params.get(name)?.trim() ?? "");
  const known = (value: string, pattern: RegExp) => pattern.test(value) ? value : "";
  return {
    search: search!.replace(/[\p{Cc}\p{Cs}\uFFFD]/gu, "").slice(0, 200).replace(/\p{Cs}$/u, ""), // half an emoji at the end
    category: category!.length <= 80 ? known(category!, /^[a-z0-9]+(?:-[a-z0-9]+)*$/) : "",
    status: known(status!, /^(published|waiting|draft|archived)$/),
    stock: known(stock!, stocks),
    page: known(page!, /^[1-9][0-9]{0,5}$/) || "1",
    size: pageSizes.includes(size!) ? size! : pageSizes[0]!,
  };
}

/** The address of the list after a change. Every change but a page number starts again at page 1. */
export function listAddress(store: string, now: ListAddress, change: Partial<ListAddress>, base = "/vendor/products"): string {
  const next = { ...now, page: "1", ...change };
  const params = new URLSearchParams({ store });
  for (const name of names)
    if (next[name] && !(name === "page" && next.page === "1") && !(name === "size" && next.size === pageSizes[0]))
      params.set(name, next[name]);
  return base + "?" + params;
}

export type Shown = "published" | "waiting" | "draft" | "archived" | "out" | "low";

/** The word in the status column. As approved, an empty stock is said there first. */
export function shownStatus({ status, stock, low }: Pick<ListedProduct, "status" | "stock" | "low">): Shown {
  if (status !== "published" && status !== "draft") return status;
  return stock === 0 ? "out" : low ? "low" : status;
}

export const statusWords: Record<Shown, readonly [ar: string, en: string]> = {
  published: ["منشور", "Published"],
  draft: ["غير منشور", "Not published"],
  out: ["نفد المخزون", "Out of stock"],
  low: ["منخفض", "Low"],
  waiting: ["بانتظار الموافقة", "Waiting for approval"],
  archived: ["مؤرشف", "Archived"],
};

export function categoryName(slug: string, lang: Locale): string {
  if (slug === "uncategorized") return lang === "ar" ? "بدون فئة" : "No category";
  if (slug === "kitchen") return lang === "ar" ? "أدوات المطبخ" : "Kitchenware";
  return categories.find(category => category.slug === slug)?.[lang] ?? slug;
}

/** "Edit" waits for its own page (V059). */
export type Change = Extract<Action, "publish" | "unpublish" | "delete">;

/** Whether asking makes sense for this product. The server decides again. */
export function can(change: Change, { status }: Pick<ListedProduct, "status">): boolean {
  if (change === "publish") return status === "draft";
  if (change === "unpublish") return status === "published" || status === "waiting";
  // The server deletes a product only while it is not in the shop.
  return status === "draft";
}

export type Refusal = "denied" | "missing" | "stale" | "bought" | "unconfirmed" | "signed_out" | "other_account" | "failed";
const refusals: ReadonlySet<string> = new Set(["denied", "missing", "stale", "bought", "unconfirmed", "signed_out", "other_account"]);
const known: ReadonlySet<string> = new Set<ListedProduct["status"]>(["draft", "waiting", "published", "archived"]);
type Send = (address: string, init: RequestInit) => Promise<Response>;

/** One change of one product, for the account that the page was opened for. Null once it is saved; `saved` then gets the new status, if the product is still there. */
export async function changeOne(account: string, store: string, { id, revision }: Pick<ListedProduct, "id" | "revision">, change: Change,
  send: Send = fetch, saved?: (status: ListedProduct["status"]) => void): Promise<Refusal | null> {
  let response: Response;
  try {
    response = await send(`/api/vendor/products/${store}/${id}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...forAccount(account) },
      body: JSON.stringify({ action: change, revision }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    // The connection broke or nothing came for too long: the server may have saved it.
    return "unconfirmed";
  }
  if (response.ok) {
    const result = (await response.json().catch(() => null) as { result?: Partial<ListedProduct> | null } | null)?.result;
    // A deleted product is answered with null, every other change with this product. Anything else is not our server's
    // answer, as from the sign-in page of a hotel: nobody has said that it is saved.
    if (change === "delete") return result === null ? null : "unconfirmed";
    if (result?.id !== id || !result.status || !known.has(result.status)) return "unconfirmed";
    saved?.(result.status);
    return null;
  }
  const error = (await response.json().catch(() => null) as { error?: unknown } | null)?.error;
  if (typeof error === "string" && refusals.has(error)) return error as Refusal;
  // Somebody else was faster: it is already published, hidden or archived.
  if (response.status === 409) return "stale";
  // Without an answer of ours, as from a proxy (502, 504), nobody knows whether it was saved.
  return response.status >= 500 && !error ? "unconfirmed" : "failed";
}

export function refusalWords(refusal: Refusal, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (refusal) {
    case "denied": return t("ليست لديك صلاحية لهذا التغيير.", "You do not have the right to do this.");
    case "missing": return t("لم يعد هذا المنتج موجودًا.", "This product no longer exists.");
    case "stale": return t("غيّره شخص آخر قبلك. راجع القائمة ثم حاول مرة أخرى.", "Somebody else changed it first. Look at the list, then try again.");
    case "bought": return t("طلبه أحد العملاء من قبل، فلا يمكن حذفه.", "A customer has ordered it before, so it cannot be deleted.");
    case "unconfirmed": return t("انقطع الاتصال، وقد يكون التغيير حُفظ. راجع القائمة قبل المحاولة مرة أخرى.",
      "The connection broke, so the change may have been saved. Look at the list before you try again.");
    case "signed_out": return t("انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", "Your session has ended. Sign in, then try again.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "Another account is signed in on this browser now.");
    case "failed": return t("تعذّر الحفظ الآن، ولم يتغير شيء. حاول مرة أخرى.", "This could not be saved just now. Nothing changed. Try again.");
  }
}
