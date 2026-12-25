// The supplier's quotes (S002 to S007): the address of the list, the form of an offer, the calls, and what the person reads.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";
import { pageSizes } from "./supplier-orders.ts";

export const statuses = ["draft", "requested", "offered", "expired", "accepted", "declined"] as const;
export type Status = typeof statuses[number];
/** The four tabs as drawn, made of the six states that the server knows. */
export const tabs = {
  new: { words: ["جديد", "New"], holds: ["requested", "draft"] },
  progress: { words: ["قيد التنفيذ", "In progress"], holds: ["offered"] },
  done: { words: ["مكتمل", "Completed"], holds: ["accepted"] },
  ended: { words: ["ملغي", "Cancelled"], holds: ["expired", "declined"] },
} as const satisfies Record<string, { words: readonly [string, string]; holds: readonly Status[] }>;
export type Tab = keyof typeof tabs;
export const tabNames = Object.keys(tabs) as Tab[];
export const tabOf = (status: Status) => tabNames.find(tab => (tabs[tab].holds as readonly Status[]).includes(status))!;

export const statusWords: Record<Status, readonly [ar: string, en: string]> = {
  draft: ["مسودة", "Draft"],
  requested: ["بانتظار عرضك", "Waiting for your quote"],
  offered: ["بانتظار الرد", "Waiting for a reply"],
  expired: ["انتهت الصلاحية", "Expired"],
  accepted: ["تم التحويل لطلب", "Turned into an order"],
  declined: ["مرفوض", "Declined"],
};

type Name = { ar: string; en: string };
export type Trader = { id: string; name: Name };
export type QuoteLine = {
  productId: string; optionId: string | null; nameAr: string; nameEn: string; optionAr?: string; optionEn?: string;
  quantity: number; unitPriceMinor: number | null; totalMinor: number | null;
};
export type Request = { version: number; sentAt: string | null; notes: string; lines: QuoteLine[]; totalMinor: number | null; wantedBy: string | null; deliveryAddress: string };
export type Offer = {
  version: number; sentAt: string | null; notes: string; lines: QuoteLine[]; totalMinor: number | null; validUntil: string | null;
  deliveryDaysMin: number | null; deliveryDaysMax: number | null; subtotalMinor: number | null; discountMinor: number | null; shippingMinor: number | null;
};
/** One quote as lib/server/quotes.ts answers it to the supplier. */
export type Quote = {
  id: string; number: string; status: Status; revision: string; startedBy: "vendor" | "supplier"; partner: Trader | null;
  createdAt: string; closedAt: string | null; closedBy: "vendor" | "supplier" | null; orderId: string | null;
  request: Request | null; offers: Offer[]; draft: Offer | null;
};
export type QuoteRow = { id: string; number: string; status: Status; startedBy: string; partner: Trader; totalMinor: number | null; createdAt: string; sentAt: string | null; validUntil: string | null };
export type QuotePage = { page: number; size: number; total: number; counts: Partial<Record<Status, number>>; quotes: QuoteRow[] };
export type TraderPage = { page: number; size: number; total: number; traders: Trader[] };
export type Option = { id: string; labelAr: string; labelEn: string; unitPriceMinor: number; available: number };
export type Product = { id: string; nameAr: string; nameEn: string; category: string; unitPriceMinor: number; minimum: number; pictureId: string | null; available: number | null; options?: Option[] };
export type ProductPage = { page: number; size: number; total: number; categories: string[]; products: Product[] };

/** `quote` is the one whose details are open. */
export type QuoteAddress = { search: string; tab: Tab; status: string; month: string; page: string; size: string; quote: string };
const names = ["search", "tab", "status", "month", "page", "size", "quote"] as const;
export const isQuoteId = (value: string) => /^q-[0-9]{4}-[0-9]{5,12}$/.test(value);

/** Reads the address. A value that the list does not know counts as not chosen, so an old link still opens. */
export function readQuotes(params: URLSearchParams): QuoteAddress {
  const [search, tab, status, month, page, size, quote] = names.map(name => params.get(name)?.trim() ?? "") as [string, string, string, string, string, string, string];
  const one = (statuses as readonly string[]).includes(status) ? status as Status : "";
  return {
    search: search.replace(/[\p{Cc}\p{Cs}\uFFFD]/gu, "").slice(0, 100).trim(),
    tab: one ? tabOf(one) : Object.hasOwn(tabs, tab) ? tab as Tab : "new", status: one,
    month: /^2[0-9]{3}-(?:0[1-9]|1[0-2])$/.test(month) ? month : "",
    page: /^[1-9][0-9]{0,3}$/.test(page) ? page : "1", size: pageSizes.includes(size) ? size : pageSizes[0]!,
    quote: isQuoteId(quote) ? quote : "",
  };
}

/** The address after a change. Every change of the list but a page number starts again at page 1. */
export function quotesAddress(store: string, now: QuoteAddress, change: Partial<QuoteAddress>): string {
  const next = { ...now, page: "1", ...change }, params = new URLSearchParams({ store });
  const usual: Partial<QuoteAddress> = { tab: "new", page: "1", size: pageSizes[0]! };
  for (const name of names) if (next[name] && next[name] !== usual[name] && !(name === "tab" && next.status)) params.set(name, next[name]);
  return "/supplier/quotes?" + params;
}
export const formAddress = (store: string, quote = "") => "/supplier/quotes/new?" + new URLSearchParams({ store, ...(quote && { quote }) });
export const askedStates = ({ tab, status }: Pick<QuoteAddress, "tab" | "status">) => status || tabs[tab].holds.join();

/** Today in Riyadh, where the last day of an offer is counted. */
export const today = (now = Date.now()) => new Date(now + 3 * 3_600_000).toISOString().slice(0, 10);
/** This month and the eleven before it. */
export function months(now = Date.now()): string[] {
  const [year, month] = today(now).split("-").map(Number) as [number, number];
  return Array.from({ length: 12 }, (_, back) => new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 7));
}
export const monthWords = (month: string, lang: Locale) => new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(month + "-01T00:00:00Z"));

// The form.
/** One line as the person fills it in. `available` and `minimum` are missing for a product that was not found any more. */
export type FormLine = { productId: string; optionId: string | null; nameAr: string; nameEn: string; optionAr?: string; optionEn?: string; quantity: string; price: string; available?: number | null; minimum?: number; pictureId?: string | null };
export type Terms = { validUntil: string; days: string; shipping: string; discount: string; notes: string };
export type Form = { lines: FormLine[]; terms: Terms };
export const lineKey = ({ productId, optionId }: { productId: string; optionId?: string | null }) => productId + "/" + (optionId ?? "");
export const lineLimit = 100;
export const dayChoices = ["1-2", "3-5", "5-7", "7-14", "14-21", "21-30"];

/** Arabic digits and the Arabic decimal sign count too. */
const latin = (text: string) => text.trim().replace(/[٠-٩]/g, one => String(one.charCodeAt(0) - 0x660)).replace(/٫/g, ".").replace(/[,٬\s]/g, "");
/** "24.5" is 2450. Null when it is not an amount. */
export function minorOf(text: string): number | null {
  const [, whole, part = ""] = /^([0-9]{1,10})(?:\.([0-9]{1,2}))?$/.exec(latin(text)) ?? [];
  return whole === undefined ? null : Number(whole) * 100 + Number(part.padEnd(2, "0"));
}
export const amountText = (minor: number | null) => minor === null ? "" : minor % 100 ? (minor / 100).toFixed(2) : String(minor / 100);
export function countOf(text: string): number | null {
  const clean = latin(text), count = /^[0-9]{1,7}$/.test(clean) ? Number(clean) : 0;
  return count >= 1 && count <= 1_000_000 ? count : null;
}

export function totals({ lines, terms }: Form) {
  const amounts = lines.map(line => { const price = minorOf(line.price), count = countOf(line.quantity); return price === null || count === null ? null : price * count; });
  const subtotal = amounts.reduce<number>((sum, one) => sum + (one ?? 0), 0);
  const discount = minorOf(terms.discount) ?? 0, shipping = minorOf(terms.shipping);
  return { subtotal, discount, shipping, total: subtotal - discount + (shipping ?? 0), open: amounts.includes(null) };
}

export type Errors = Record<string, string>;
/** The server's own rules, in its own words, so that the person reads them before a request. It checks again. */
export function checkForm({ lines, terms }: Form, send: boolean): Errors {
  const errors: Errors = {};
  if (!lines.length) errors.lines = "required";
  lines.forEach((line, n) => {
    if (countOf(line.quantity) === null) errors[`lines.${n}.quantity`] = "invalid";
    if (!line.price.trim() ? send : minorOf(line.price) === null) errors[`lines.${n}.unitPriceMinor`] = line.price.trim() ? "invalid" : "required";
  });
  if (terms.discount.trim() && minorOf(terms.discount) === null) errors.discountMinor = "invalid";
  else if (!Object.keys(errors).length && totals({ lines, terms }).discount > totals({ lines, terms }).subtotal && !totals({ lines, terms }).open) errors.discountMinor = "above_subtotal";
  if (terms.shipping.trim() ? minorOf(terms.shipping) === null : send) errors.shippingMinor = terms.shipping.trim() ? "invalid" : "required";
  if (send && !terms.validUntil) errors.validUntil = "required";
  if (send && terms.validUntil && terms.validUntil < today()) errors.validUntil = "in_past";
  if (send && !terms.days) errors.deliveryDaysMin = "required";
  if (terms.notes.trim().length > 2000) errors.notes = "too_long";
  return errors;
}

export function offerOf({ lines, terms }: Form) {
  const [min, max] = terms.days ? terms.days.split("-").map(Number) : [null, null];
  return {
    lines: lines.map(line => ({ productId: line.productId, ...(line.optionId && { optionId: line.optionId }), quantity: countOf(line.quantity), unitPriceMinor: line.price.trim() ? minorOf(line.price) : null })),
    currency: "SAR", discountMinor: minorOf(terms.discount) ?? 0, shippingMinor: terms.shipping.trim() ? minorOf(terms.shipping) : null,
    validUntil: terms.validUntil || null, deliveryDaysMin: min, deliveryDaysMax: max, notes: terms.notes.trim(),
  };
}

/** What the form starts with: the unsent draft, else the last offer, else what the trader asked for. */
export function formOf(quote: Quote | null, products: readonly Product[]): Form {
  const offer = quote?.draft ?? quote?.offers[0], from = offer ?? quote?.request;
  return {
    lines: (from?.lines ?? []).map(line => {
      const product = products.find(({ id }) => id === line.productId), option = product?.options?.find(({ id }) => id === line.optionId);
      return {
        productId: line.productId, optionId: line.optionId, nameAr: line.nameAr, nameEn: line.nameEn, ...(line.optionId && { optionAr: line.optionAr, optionEn: line.optionEn }),
        quantity: String(line.quantity), price: amountText(line.unitPriceMinor),
        ...(product && { available: line.optionId ? option?.available ?? null : product.available, minimum: product.minimum, pictureId: product.pictureId }),
      };
    }),
    terms: {
      // A day that is over would only be refused.
      validUntil: offer?.validUntil && offer.validUntil >= today() ? offer.validUntil : "",
      days: offer?.deliveryDaysMin != null && offer.deliveryDaysMax != null ? `${offer.deliveryDaysMin}-${offer.deliveryDaysMax}` : "",
      shipping: amountText(offer?.shippingMinor ?? null), discount: offer?.discountMinor ? amountText(offer.discountMinor) : "", notes: offer?.notes ?? "",
    },
  };
}

export function lineOf(product: Product, option?: Option): FormLine {
  return {
    productId: product.id, optionId: option?.id ?? null, nameAr: product.nameAr, nameEn: product.nameEn, ...(option && { optionAr: option.labelAr, optionEn: option.labelEn }),
    quantity: String(product.minimum), price: amountText((option ?? product).unitPriceMinor), available: (option ?? product).available, minimum: product.minimum, pictureId: product.pictureId,
  };
}

// The calls.
const refusals = ["denied", "missing", "stale", "sent", "draft", "closed", "partner_inactive", "invalid", "unconfirmed", "signed_out", "other_account"] as const;
export type Refusal = typeof refusals[number] | "failed";
export type Step = "draft" | "send" | "delete" | "decline";
/** One click. Sent again as it is after a lost answer, it changes nothing twice: the server knows its key. */
export type Attempt = { id: string | null; body: { action: Step; key: string; revision?: string; traderId?: string; offer?: ReturnType<typeof offerOf> } };
export type Changed = { ok: true; quote: Quote | null } | { ok: false; refusal: Refusal; fields?: Errors };
type Send = (address: string, init: RequestInit) => Promise<Response>;

export async function changeQuote(account: string, store: string, { id, body }: Attempt, send: Send = fetch): Promise<Changed> {
  try {
    const response = await send(`/api/supplier/quotes/${store}${id ? "/" + id : ""}`, {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", ...forAccount(account) },
      body: JSON.stringify(body), signal: AbortSignal.timeout(20_000),
    });
    const answer = await response.json().catch(() => null) as { result?: { quote?: Quote | null }; error?: string; fields?: Errors } | null;
    if (response.ok) {
      const quote = answer?.result?.quote;
      if (body.action === "delete" ? quote === null : quote && quote.status in statusWords && (!id || quote.id === id)) return { ok: true, quote: quote ?? null };
      // The sign-in page of a hotel, for example. Nobody knows whether it was saved.
      return { ok: false, refusal: "unconfirmed" };
    }
    const known = refusals.find(one => one === answer?.error);
    // Without an answer of ours, as from a proxy (502, 504), nobody knows either.
    return { ok: false, refusal: known ?? (response.status >= 500 && !answer?.error ? "unconfirmed" : "failed"), ...(answer?.fields && { fields: answer.fields }) };
  } catch {
    return { ok: false, refusal: "unconfirmed" };
  }
}

async function read<T>(account: string, address: string, has: string, send: Send): Promise<T | "signed_out" | "other_account" | null> {
  try {
    const response = await send(address, { credentials: "same-origin", cache: "no-store", headers: forAccount(account), signal: AbortSignal.timeout(20_000) });
    const answer = await response.json() as { result?: Record<string, unknown>; error?: string };
    if (answer.error === "signed_out" || answer.error === "other_account") return answer.error;
    return response.ok && Array.isArray(answer.result?.[has]) ? answer.result as T : null;
  } catch {
    return null;
  }
}
const query = (given: Record<string, string>) => new URLSearchParams(Object.entries(given).filter(([, value]) => value));
/** Null when it cannot be read. */
export const readTraders = (account: string, store: string, search: string, page: number, send: Send = fetch) =>
  read<TraderPage>(account, `/api/supplier/quotes/${store}/traders?` + query({ search, page: String(page), size: "12" }), "traders", send);
export const readProducts = (account: string, store: string, search: string, category: string, page: number, send: Send = fetch) =>
  read<ProductPage>(account, `/api/supplier/quotes/${store}/products?` + query({ search, category, page: String(page), size: "12" }), "products", send);

export function refusalWords(refusal: Refusal, lang: Locale): string {
  const words: Record<Refusal, readonly [string, string]> = {
    denied: ["لم تعد لديك صلاحية لهذه الخطوة. اطلبها من مالك المتجر.", "You no longer have the right to do this. Ask the store's owner for it."],
    missing: ["لم نجد هذا العرض في متجرك.", "We could not find this quote in your store."],
    stale: ["تغيّر العرض قبل أن تحفظ. لم يُحفظ شيء.", "The quote changed before you saved. Nothing was saved."],
    sent: ["أُرسل هذا العرض من قبل، فلا يمكن حذفه.", "This quote was sent already, so it cannot be deleted."],
    draft: ["لم يُرسل هذا العرض بعد.", "This quote was not sent yet."],
    closed: ["أُغلق هذا العرض، فلا يمكن تغييره.", "This quote is closed and cannot change any more."],
    partner_inactive: ["متجر التاجر مغلق الآن، فلا يمكن إرسال العرض.", "The trader's store is closed now, so the quote cannot be sent."],
    invalid: ["لم يُحفظ شيء. صحّح الحقول المحددة.", "Nothing was saved. Correct the marked fields."],
    unconfirmed: ["لم يصلنا رد، وقد يكون الحفظ تم. أعد المحاولة: لن يُحفظ العرض مرتين.", "No answer came back, and it may be saved. Try again: the quote is not saved twice."],
    signed_out: ["انتهت جلستك. سجّل الدخول ثم أعد المحاولة. ما كتبته باقٍ هنا.", "Your session ended. Sign in, then try again. What you wrote stays here."],
    other_account: ["سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "Another account is signed in on this browser now."],
    failed: ["لم ينجح ذلك. حاول مرة أخرى بعد قليل.", "That did not work. Try again in a moment."],
  };
  return words[refusal][lang === "ar" ? 0 : 1];
}

/** What stands under a field. */
export function errorWords(field: string, code: string, lang: Locale): string {
  const name = field.split(".").at(-1)!, t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (field === "lines") return code === "required" ? t("أضف منتجًا واحدًا على الأقل.", "Add at least one product.") : t("المنتجات كثيرة أو المبلغ كبير جدًا.", "There are too many products, or the amount is too large.");
  if (name === "productId") return t("لم يعد هذا المنتج في متجرك. احذفه من العرض.", "This product is no longer in your store. Remove it from the quote.");
  if (name === "optionId") return t("لم يعد هذا الخيار متاحًا. احذفه ثم أضف خيارًا آخر.", "This option is gone. Remove it, then add another one.");
  if (name === "quantity") return t("اكتب عددًا من 1 إلى 1,000,000.", "Write a number from 1 to 1,000,000.");
  if (name === "unitPriceMinor") return code === "required" ? t("اكتب السعر.", "Write the price.") : t("اكتب السعر هكذا: 24.50", "Write the price like this: 24.50");
  if (name === "discountMinor") return code === "above_subtotal" ? t("الخصم أكبر من المجموع الفرعي.", "The discount is larger than the subtotal.") : t("اكتب المبلغ هكذا: 24.50", "Write the amount like this: 24.50");
  if (name === "shippingMinor") return code === "required" ? t("اكتب تكلفة الشحن. اكتب 0 إذا كان مجانيًا.", "Write the shipping cost. Write 0 if it is free.") : t("اكتب المبلغ هكذا: 24.50", "Write the amount like this: 24.50");
  if (name === "validUntil") return code === "in_past" ? t("هذا اليوم مضى. اختر اليوم أو يومًا بعده.", "This day is over. Choose today or a later day.") : t("اختر آخر يوم لصلاحية العرض.", "Choose the last day of the quote.");
  if (name.startsWith("deliveryDays")) return t("اختر مدة التسليم.", "Choose the delivery time.");
  if (name === "notes") return code === "too_long" ? t("الملاحظات أطول من 2000 حرف.", "The notes are longer than 2,000 characters.") : t("في الملاحظات رموز لا يمكن حفظها.", "The notes hold characters that cannot be saved.");
  if (name === "traderId") return t("لم يعد هذا التاجر متاحًا. اختر تاجرًا آخر.", "This trader is no longer available. Choose another one.");
  return t("هذا الحقل غير صحيح.", "This field is not right.");
}
