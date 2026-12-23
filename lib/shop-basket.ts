// The basket of the account, as the browser sees it: the calls, the sums and what the person reads.
import type { Locale, Product } from "./catalog.ts";
import type { Basket, Listing } from "./server/shopper-basket.ts";

export type Change =
  | { type: "quantity"; slug: string; quantity: number | null }
  | { type: "save"; slug: string; saved: boolean }
  | { type: "clear" }
  | { type: "merge"; id: string; items: { slug: string; quantity: number | null; saved: boolean; selection: { productId: string; merchantId: string } }[] };

const codes = ["stale", "not_for_sale", "choose_option", "conflict", "used", "denied", "signed_out", "unconfirmed", "unavailable"] as const;
/** `device` is this browser's own storage, for a guest. */
export type Refused = typeof codes[number] | "device";

type Send = (address: string, init?: RequestInit) => Promise<Response>;
const address = "/api/shopper/basket";

async function ask<T>(send: Send, path: string, lost: Refused, init?: RequestInit): Promise<{ value: T } | { refused: Refused }> {
  try {
    const response = await send(path, { credentials: "same-origin", cache: "no-store", ...init });
    const { result, error } = await response.json();
    if (response.ok && result) return { value: result };
    return { refused: codes.find(code => code === error) ?? "unavailable" };
  } catch {
    // No answer, or one that is not ours.
    return { refused: lost };
  }
}

export const readStored = (send: Send = fetch) => ask<Basket>(send, address, "unavailable");

export const changeStored = (revision: string, change: Change, send: Send = fetch) =>
  ask<Basket>(send, address, "unconfirmed", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision, change }),
  });

export const readListings = (slugs: string[], send: Send = fetch) =>
  ask<{ listings: Listing[] }>(send, `${address}/listings?` + new URLSearchParams(slugs.map(slug => ["slug", slug])), "unavailable");

export function refusedWords(refused: Refused, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (refused) {
    case "stale": return t("تغيّرت سلتك في مكان آخر. هذه هي السلة الآن، حاول مرة أخرى.", "Your basket changed elsewhere. This is how it is now. Try again.");
    case "not_for_sale": return t("لم يعد هذا المنتج معروضًا للبيع.", "This product is no longer for sale.");
    case "choose_option": return t("لهذا المنتج خيارات مثل اللون أو المقاس، واختيارها غير متاح هنا بعد.", "This product comes in options, such as colour or size. Choosing them is not available here yet.");
    case "conflict": return t("في سلتك نسخة أقدم من هذا المنتج. أزلها أولًا ثم أضفه.", "Your basket holds an older version of this product. Remove it first, then add it.");
    case "used": return t("أُضيفت هذه المنتجات من قبل.", "These products were added before.");
    case "denied": return t("لا يمكن لهذا الحساب استخدام السلة.", "This account cannot use the basket.");
    case "signed_out": return t("انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", "Your session has ended. Sign in, then try again.");
    case "unconfirmed": return t("انقطع الاتصال، وقد يكون التغيير حُفظ. راجع السلة قبل المحاولة مرة أخرى.",
      "The connection broke, so the change may have been saved. Look at the basket before you try again.");
    case "unavailable": return t("تعذّر الوصول إلى السلة الآن. حاول مرة أخرى.", "The basket cannot be reached just now. Try again.");
    case "device": return t("تعذّر الحفظ على هذا الجهاز.", "This could not be saved on this device.");
  }
}

/** One product in the basket. Names, store and prices are null when it is no longer for sale. */
export type Line = {
  slug: string; name: { ar: string; en: string } | null; store: string | null; image: string | null;
  quantity: number; priceMinor: number | null; originalMinor: number | null; short: "some" | "all" | null;
};

export function storedLines(basket: Basket): Line[] {
  return basket.items.flatMap(item => item.quantity === null ? [] : [{
    slug: item.slug, name: item.nameAr === null || item.nameEn === null ? null : { ar: item.nameAr, en: item.nameEn },
    store: item.storeName, image: item.image, quantity: item.quantity,
    priceMinor: item.priceMinor, originalMinor: item.originalPriceMinor,
    short: item.availability === "insufficient" ? "some" as const : item.availability === "out-of-stock" ? "all" as const : null,
  }]);
}

/** A guest's basket knows only the products of the public list, and nothing about stock. */
export function deviceLines(items: Record<string, number>, products: Product[], pictures: Record<string, string | null>, storeName: (slug: string) => string): Line[] {
  return products.flatMap(product => items[product.slug] ? [{
    slug: product.slug, name: product.name, store: storeName(product.store), image: pictures[product.slug] ?? null,
    quantity: items[product.slug]!, priceMinor: product.priceHalalas,
    originalMinor: Math.max(product.originalHalalas, product.priceHalalas), short: null,
  }] : []);
}

/** What the chosen products cost, in halalas. Something that is no longer for sale costs nothing. */
export function sums(lines: Line[]) {
  let count = 0, total = 0, saving = 0;
  for (const { quantity, priceMinor, originalMinor } of lines) {
    if (priceMinor === null) continue;
    count += quantity;
    total += quantity * priceMinor;
    saving += quantity * ((originalMinor ?? priceMinor) - priceMinor);
  }
  return { count, total, saving };
}

/** "3 عناصر", "11 عنصرًا" and "1 item". */
export function countItems(count: number, lang: Locale): string {
  const digits = count.toLocaleString("en-US");
  if (lang === "en") return `${digits} ${count === 1 ? "item" : "items"}`;
  if (count === 1) return "عنصر واحد";
  if (count === 2) return "عنصران";
  const last = count % 100;
  return `${digits} ${last >= 3 && last <= 10 ? "عناصر" : last >= 11 ? "عنصرًا" : "عنصر"}`;
}
