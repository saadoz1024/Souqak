// The basket of the account, as the browser sees it: the calls, the sums and what the person reads.
import type { Locale, Product } from "./catalog.ts";
import { forAccount } from "./for-account.ts";
import { stores } from "./labels.ts";
import type { PublicProduct } from "./server/catalog-search.ts";
import type { Basket, Listing } from "./server/shopper-basket.ts";

export type Change =
  | { type: "quantity"; slug: string; optionId?: string; quantity: number | null }
  | { type: "save"; slug: string; saved: boolean }
  | { type: "clear" }
  | { type: "merge"; id: string; items: { slug: string; quantity: number | null; saved: boolean; selection: { productId: string; merchantId: string } }[] };

const codes = ["other_account", "stale", "not_for_sale", "choose_option", "conflict", "used", "denied", "signed_out", "unconfirmed", "unavailable"] as const;
/** `device` is this browser's own storage, for a guest. */
export type Refused = typeof codes[number] | "device" | "device_unread";
/** `field` is the product that was refused, when it is one of several. */
export type Refusal = { refused: Refused; field?: string };

type Send = (address: string, init?: RequestInit) => Promise<Response>;
const address = "/api/shopper/basket";

/** `account` is the one the page was drawn for. The server refuses when another one has signed in since. */
async function ask<T>(send: Send, path: string, real: (result: Partial<T>) => boolean, lost: Refused, account: string | null, init?: RequestInit): Promise<{ value: T } | Refusal> {
  try {
    const response = await send(path, { credentials: "same-origin", cache: "no-store", ...init,
      headers: { ...init?.headers, ...forAccount(account) } });
    const { result, error, field } = await response.json();
    // A 200 that is not what was asked for is not our server's answer.
    if (response.ok) return result && real(result) ? { value: result } : { refused: lost };
    return { refused: codes.find(code => code === error) ?? "unavailable", ...(typeof field === "string" && { field }) };
  } catch {
    // No answer, or one that is not ours.
    return { refused: lost };
  }
}

const basket = ({ revision, items }: Partial<Basket>) => typeof revision === "string" && /^\d+$/.test(revision) && Array.isArray(items);
export const readStored = (send: Send = fetch, account: string | null = null) => ask<Basket>(send, address, basket, "unavailable", account);

export const changeStored = (revision: string, change: Change, send: Send = fetch, account: string | null = null) =>
  ask<Basket>(send, address, basket, "unconfirmed", account, {
    // A press just before the page is left still arrives.
    method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision, change }),
  });

export const readListings = (slugs: string[], send: Send = fetch, account: string | null = null) =>
  ask<{ listings: Listing[] }>(send, `${address}/listings?` + new URLSearchParams(slugs.map(slug => ["slug", slug])), ({ listings }) => Array.isArray(listings), "unavailable", account);

export function refusedWords(refused: Refused, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (refused) {
    case "stale": return t("تغيّرت سلتك في مكان آخر. هذه هي السلة الآن، حاول مرة أخرى.", "Your basket changed elsewhere. This is how it is now. Try again.");
    case "not_for_sale": return t("لم يعد هذا المنتج معروضًا للبيع.", "This product is no longer for sale.");
    case "choose_option": return t("اختر أولًا اللون أو المقاس أو ما يشبههما. هذا الاختيار غير متاح هنا بعد.", "Choose an option first, such as colour or size. Choosing is not available here yet.");
    case "conflict": return t("في سلتك نسخة أقدم من هذا المنتج. أزلها أولًا ثم أضفه.", "Your basket holds an older version of this product. Remove it first, then add it.");
    case "used": return t("أُضيفت هذه المنتجات من قبل.", "These products were added before.");
    case "denied": return t("لا يمكن لهذا الحساب استخدام السلة.", "This account cannot use the basket.");
    case "signed_out": return t("انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", "Your session has ended. Sign in, then try again.");
    case "unconfirmed": return t("انقطع الاتصال، وقد يكون التغيير حُفظ. راجع السلة قبل المحاولة مرة أخرى.",
      "The connection broke, so the change may have been saved. Look at the basket before you try again.");
    case "unavailable": return t("تعذّر الوصول إلى السلة الآن. حاول مرة أخرى.", "The basket cannot be reached just now. Try again.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح. لم يتغير شيء.", "Another account is signed in on this browser now. Nothing was changed.");
    case "device_unread": return t("تعذّرت قراءة السلة المحفوظة على هذا الجهاز الآن.", "The basket on this device cannot be read just now.");
    case "device": return t("تعذّر الحفظ على هذا الجهاز.", "This could not be saved on this device.");
  }
}

/** One product in the basket. Names, store and prices are null when it is no longer for sale. */
export type Line = {
  /** Its place in the basket. A product that is sold in options has one line for each chosen option. */
  key: string; optionId: string | null;
  /** The words of the chosen option, such as "Blue, M". */
  option: string | null;
  slug: string; name: { ar: string; en: string } | null; store: string | null; image: string | null;
  quantity: number; priceMinor: number | null; originalMinor: number | null;
  /** Why it cannot be ordered like this: fewer in stock, none, it has options now, or anything else, such as no stock entered. */
  short: "some" | "all" | "options" | "unknown" | null;
};

// Only "sufficient" can be ordered. An answer that is not known here cannot.
const shortages: Record<string, Line["short"]> = { sufficient: null, insufficient: "some", "out-of-stock": "all", choose: "options" };

/** One line of the basket: a product, or one option of it. */
export const lineKey = (slug: string, optionId?: string | null) => optionId ? `${slug}/${optionId}` : slug;

/** The database answers the store's short label while nobody has entered its name. The one place that turns it into a name. */
const storeName = (name: string, lang: Locale) => stores.find(({ slug }) => slug === name)?.[lang] ?? name;

export function storedLines(basket: Basket, lang: Locale): Line[] {
  return basket.items.flatMap(item => {
    const store = lang === "ar" ? item.storeAr : item.storeEn;
    return item.quantity === null ? [] : [{
    key: lineKey(item.slug, item.optionId), optionId: item.optionId ?? null, option: (lang === "ar" ? item.optionAr || item.optionEn : item.optionEn || item.optionAr) || null,
    slug: item.slug, name: item.nameAr === null || item.nameEn === null ? null : { ar: item.nameAr, en: item.nameEn },
    store: store && storeName(store, lang), image: item.image, quantity: item.quantity,
    priceMinor: item.priceMinor, originalMinor: item.originalPriceMinor,
    short: item.priceMinor === null ? null : shortages[item.availability ?? ""] === undefined ? "unknown" : shortages[item.availability!]!,
    }];
  });
}

/** The public list. The basket page adds what only a guest's basket needs to know. */
export type ShopProduct = Product & Partial<Pick<PublicProduct, "storeAr" | "storeEn" | "soldOut" | "hasOptions">>
  /** The shop did not answer for this one. It stays in the basket, and cannot be ordered just now. */
  & { unsure?: true };

/** A guest's basket knows only the public list: whether a product is sold out, but not whether there are enough of it. */
export function deviceLines(items: Record<string, number>, products: ShopProduct[], pictures: Record<string, string | null>, lang: Locale, hidden: Record<string, number> = {}): Line[] {
  // What left the shop is shown as in the basket of an account: without a name or a price, and it can only leave.
  const gone = Object.entries(hidden).map(([slug, quantity]): Line => ({
    key: slug, optionId: null, option: null, slug, name: null, store: null, image: null, quantity, priceMinor: null, originalMinor: null, short: null }));
  return products.flatMap((product): Line[] => items[product.slug] ? [{
    key: product.slug, optionId: null, option: null, slug: product.slug, name: product.name, store: storeName((lang === "ar" ? product.storeAr : product.storeEn) ?? product.store, lang), image: pictures[product.slug] ?? null,
    quantity: items[product.slug]!, priceMinor: product.priceHalalas,
    originalMinor: Math.max(product.originalHalalas, product.priceHalalas), short: product.unsure ? "unknown" : product.soldOut ? "all" : null,
  }] : []).concat(gone);
}

/** Only this can be chosen and counts in the sums. The order has the same rule: review_checkout wants "sufficient" for every line. */
export const payable = ({ priceMinor, short }: Line) => priceMinor !== null && !short;

/** How many pieces lie in the basket, also those that cannot be ordered or are no longer for sale. */
export const pieces = (lines: Line[]) => lines.reduce((sum, { quantity }) => sum + quantity, 0);

export function shortWords(short: NonNullable<Line["short"]>, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (short) {
    case "all": return t("نفد من المخزون الآن، ولا يدخل في الإجمالي.", "Out of stock now. Not in the total.");
    case "some": return t("الكمية المتوفرة أقل من المطلوبة. قلّل الكمية ليدخل في الإجمالي.", "There are fewer in stock than you chose. Lower the quantity to have it in the total.");
    case "options": return t("لهذا المنتج خيارات الآن. أزله ثم اختره من جديد. لا يدخل في الإجمالي.", "This product now comes in options. Remove it and choose again. Not in the total.");
    case "unknown": return t("لا يمكن طلبه الآن، ولا يدخل في الإجمالي.", "It cannot be ordered just now. Not in the total.");
  }
}

/** What the chosen products cost, in halalas. Something that cannot be ordered costs nothing. */
export function sums(lines: Line[]) {
  let count = 0, total = 0, saving = 0;
  for (const line of lines.filter(payable)) {
    const { quantity, originalMinor } = line, priceMinor = line.priceMinor!;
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
