// The checkout (W039, W040) as the browser sees it: what was chosen, the calls and what the person reads.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";
import type { Address, AddressFields } from "./server/addresses.ts";
import type { Review, TickedLine } from "./server/checkout-submission.ts";
import type { Order, PaymentMethod } from "./server/orders.ts";

type Send = (address: string, init?: RequestInit) => Promise<Response>;
type Words = readonly [ar: string, en: string];

export const services = ["standard", "express", "same-day"] as const;
export type Service = typeof services[number];
/** In the order of the approved page (W041). */
export const methods = ["google_pay", "apple_pay", "paypal", "card"] as const satisfies readonly PaymentMethod[];
/** What the person chose so far. It stays in this tab only, for the way from the basket to the payment. */
export type Choice = {
  lines: TickedLine[]; delivery: Service; address: string | null;
  method: PaymentMethod;
  /** An address of the book. Null: the bill goes where the order goes. */
  billing: string | null;
  /** The code in the sum. Empty: none. */
  coupon: string;
};

const place = "souqak.checkout";
/** It names its account: what one person chose is never asked about for the next one in this tab. */
export function keepChoice(owner: string, choice: Pick<Choice, "lines"> & Partial<Choice>) {
  try { sessionStorage.setItem(place, JSON.stringify({ ...choice, owner })); } catch { /* Then the checkout starts with everything in the basket. */ }
}
/** `all`: everything in the basket that can be ordered, for a person who did not come from there. */
export function readChoice(owner: string | null, all: TickedLine[]): Choice {
  let kept: Partial<Choice> & { owner?: string } | null = null;
  try { kept = JSON.parse(sessionStorage.getItem(place) ?? "null"); } catch { /* Not ours, or storage is closed. */ }
  if (kept?.owner !== owner) kept = null;
  const lines = Array.isArray(kept?.lines) ? kept.lines.flatMap(line =>
    typeof line?.slug === "string" ? [{ slug: line.slug, optionId: typeof line.optionId === "string" ? line.optionId : null }] : []) : [];
  return {
    lines: lines.length ? lines : all,
    delivery: services.find(service => service === kept?.delivery) ?? "standard",
    address: typeof kept?.address === "string" ? kept.address : null,
    method: methods.find(method => method === kept?.method) ?? "card",
    billing: typeof kept?.billing === "string" ? kept.billing : null,
    coupon: typeof kept?.coupon === "string" ? kept.coupon : "",
  };
}

const problems = ["open", "empty", "stale", "missing", "cannot_order", "too_many", "signed_out", "other_account", "denied"] as const;
/** Why there is no review. `order` is the earlier order that is not paid yet. short_address: this server needs one, and the chosen address was saved without it. */
export type Problem = { code: typeof problems[number] | "short_address" | "unavailable"; order?: Order };

export type Reply = { status: number; body: Record<string, unknown> } | null;
/** `account` is the one that the page was opened for: every read and write here says so. */
export async function call(send: Send, account: string, path: string, input?: unknown): Promise<Reply> {
  try {
    const response = await send(path, {
      credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(20_000),
      headers: { ...forAccount(account), ...(input !== undefined && { "Content-Type": "application/json" }) },
      ...(input !== undefined && { method: "POST", body: JSON.stringify(input) }),
    });
    const body = await response.json();
    return body && typeof body === "object" ? { status: response.status, body } : null;
  } catch {
    // No answer, or one that is not ours.
    return null;
  }
}

/** What the chosen lines cost with this delivery. It changes nothing on the server. */
export async function askReview(account: string, { lines, delivery, coupon }: Choice, address: Address | null, send: Send = fetch): Promise<{ review: Review } | { problem: Problem }> {
  const answer = await call(send, account, "/api/shopper/checkout", {
    lines, delivery, ...(address && { address: { id: address.id, revision: address.revision } }), ...(coupon && { coupon }),
  });
  const result = answer?.body.result as Partial<Review> | null | undefined;
  // A 200 that is not a review is not our server's answer.
  if (answer?.status === 200 && Array.isArray(result?.lines) && Array.isArray(result.deliveries)) return { review: result as Review };
  const { error, fields, order } = (answer?.body ?? {}) as { error?: unknown; fields?: FieldErrors; order?: Order };
  return { problem: { code: fields?.["address.shortAddress"] ? "short_address" : problems.find(code => code === error) ?? "unavailable", order } };
}

const books = ["stale", "used", "missing", "full", "invalid", "signed_out", "other_account", "denied"] as const;
export type BookProblem = typeof books[number] | "unconfirmed" | "failed";
export type FieldErrors = Record<string, string>;
export type BookAnswer = { addresses: Address[] } | { problem: BookProblem; fields?: FieldErrors };

function readBook(answer: Reply, lost: BookProblem): BookAnswer {
  if (!answer) return { problem: lost };
  const { result, error, fields } = answer.body as { result?: { addresses?: Address[] }; error?: unknown; fields?: FieldErrors };
  if (answer.status === 200 && Array.isArray(result?.addresses)) return { addresses: result.addresses };
  return { problem: books.find(code => code === error) ?? (answer.status >= 500 && error !== "unavailable" ? lost : "failed"), fields };
}
const book = "/api/account/addresses";
export const readAddresses = async (account: string, send: Send = fetch) => readBook(await call(send, account, book), "failed");
/** `key` becomes the id, so that a repeated request adds one address. */
export const addAddress = async (account: string, key: string, address: Draft, send: Send = fetch) =>
  readBook(await call(send, account, book, { key, address }), "unconfirmed");
export const editAddress = async (account: string, { id, revision }: Pick<Address, "id" | "revision">, address: Draft, send: Send = fetch) =>
  readBook(await call(send, account, `${book}/${id}`, { action: "edit", revision, address }), "unconfirmed");

/** The form as it is typed. */
export type Draft = Record<Exclude<keyof AddressFields, "country">, string> & { country: "SA"; isDefault: boolean };
export const draftOf = (address?: Address): Draft => ({
  country: "SA", firstName: address?.firstName ?? "", lastName: address?.lastName ?? "", region: address?.region ?? "", city: address?.city ?? "",
  // Not drawn in W040, so it only comes back as it was.
  district: address?.district ?? "",
  building: address?.building ?? "", buildingType: address?.buildingType ?? "", postalCode: address?.postalCode ?? "",
  phone: address?.phone.replace(/^\+966/, "") ?? "", fullAddress: address?.fullAddress ?? "", shortAddress: address?.shortAddress ?? "", isDefault: address?.isDefault ?? false,
});

export const regions: Record<AddressFields["region"], Words> = {
  riyadh: ["الرياض", "Riyadh"], makkah: ["مكة المكرمة", "Makkah"], madinah: ["المدينة المنورة", "Madinah"], eastern: ["المنطقة الشرقية", "Eastern Province"],
  qassim: ["القصيم", "Qassim"], hail: ["حائل", "Hail"], tabuk: ["تبوك", "Tabuk"], "northern-borders": ["الحدود الشمالية", "Northern Borders"],
  jazan: ["جازان", "Jazan"], najran: ["نجران", "Najran"], bahah: ["الباحة", "Al Bahah"], jawf: ["الجوف", "Al Jawf"], asir: ["عسير", "Asir"],
};
export const buildingTypes: Record<AddressFields["buildingType"], Words> = {
  villa: ["فيلا", "Villa"], apartment: ["شقة", "Apartment"], office: ["مكتب", "Office"], other: ["غير ذلك", "Other"],
};

/** "+966 50 123 4567" */
export const shownPhone = (phone: string) => phone.replace(/^(\+966)(\d\d)(\d{3})(\d{4})$/, "$1 $2 $3 $4");

export const serviceWords: Record<Service, Words> = {
  standard: ["شحن قياسي", "Standard shipping"], express: ["شحن سريع", "Express shipping"], "same-day": ["توصيل في نفس اليوم", "Same-day delivery"],
};
type Delivery = Review["deliveries"][number];
/** "5–7 business days", or until when the order must come in. */
export function whenWords({ daysMin, daysMax, businessDays, orderBefore }: Delivery, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (orderBefore) return t(`الطلبات قبل ${orderBefore}`, `Orders before ${orderBefore}`);
  const days = daysMin === daysMax ? String(daysMax) : `${daysMin}–${daysMax}`;
  const one = daysMax === 1;
  if (businessDays) return t(one ? "يوم عمل واحد" : `${days} أيام عمل`, one ? "1 business day" : `${days} business days`);
  return t(one ? "يوم واحد" : `${days} أيام`, one ? "1 day" : `${days} days`);
}

/** The first reason why the payment cannot start. Null: it can. A code that does not work is taken out on the payment step. */
export function whyNot(review: Review, address: boolean, lang: Locale): string | null {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (!address) return t("أضف عنوانًا أولًا.", "Add an address first.");
  if (review.lines.some(({ availability }) => availability !== "sufficient"))
    return t("لا يمكن طلب بعض المنتجات الآن. عدّل سلتك أولًا.", "Some products cannot be ordered just now. Change your basket first.");
  if (review.shippingMinor === null) return t("اختر نوع شحن آخر.", "Choose another shipping type.");
  return review.payment === null ? t("الدفع غير متاح هنا بعد.", "Payment is not available here yet.") : null;
}

/** Until the owner has chosen the pictures of these states: a plain message, and the page adds a way back. */
export function problemWords({ code, order }: Problem, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (code) {
    case "open": {
      if (!order) return t("لديك طلب لم يُدفع بعد. سلتك كما هي.", "You have an order that is not paid yet. Your basket is as it was.");
      const until = new Date(order.heldUntil).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
      return t(`لديك طلب لم يُدفع بعد: ${order.number}. منتجاته محجوزة لك حتى ${until}، وبعدها يمكنك إتمام طلب جديد. سلتك كما هي.`,
        `You have an order that is not paid yet: ${order.number}. Its products are kept for you until ${until}. After that you can make a new order. Your basket is as it was.`);
    }
    case "empty": return t("ما اخترته لم يعد في سلتك.", "What you chose is no longer in your basket.");
    case "stale": case "missing": return t("تغيّر العنوان المختار في مكان آخر. راجعه ثم حاول مرة أخرى.", "The chosen address changed elsewhere. Look at it, then try again.");
    case "short_address": return t("ينقص عنوان الشحن العنوان الوطني المختصر، وشركة التوصيل تحتاج إليه. أضفه إلى العنوان ثم تابع.", "The shipping address has no short National Address, and the delivery company needs it. Add it to the address, then go on.");
    case "cannot_order": return t("لا يستطيع هذا المتجر استقبال طلبك الآن.", "This store cannot take your order now.");
    case "too_many": return t("محاولات كثيرة في وقت قصير. انتظر قليلًا ثم حاول مرة أخرى.", "Too many tries in a short time. Wait a little, then try again.");
    case "signed_out": return t("انتهت جلستك. سجّل الدخول ثم تابع.", "Your session has ended. Sign in, then go on.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح. لم يُطلب شيء.", "Another account is signed in on this browser now. Nothing was ordered.");
    case "denied": return t("لا يمكن لهذا الحساب إتمام الطلبات.", "This account cannot place orders.");
    case "unavailable": return t("تعذّر الوصول إلى سوقك الآن. لم يُطلب شيء.", "Souqak cannot be reached just now. Nothing was ordered.");
  }
}

export function bookWords(problem: BookProblem, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (problem) {
    case "invalid": return t("راجع الحقول المحددة.", "Look at the marked fields.");
    case "stale": case "used": return t("هذا العنوان محفوظ بكلمات أخرى. ما كتبته ما زال هنا، احفظ مرة أخرى ليحل محلها.",
      "This address is saved with other words. What you typed is still here. Save again to replace them.");
    case "missing": return t("لم يعد هذا العنوان موجودًا. ما كتبته ما زال هنا، احفظ مرة أخرى لإضافته كعنوان جديد.",
      "This address no longer exists. What you typed is still here. Save again to add it as a new one.");
    case "full": return t("لديك 20 عنوانًا، وهذا هو الحد الأقصى. عدّل أحدها بدلًا من ذلك.", "You have 20 addresses, which is the most. Edit one of them instead.");
    case "signed_out": return t("انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", "Your session has ended. Sign in, then try again.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح. لم يُحفظ شيء.", "Another account is signed in on this browser now. Nothing was saved.");
    case "denied": return t("لا يمكن لهذا الحساب حفظ العناوين.", "This account cannot save addresses.");
    case "unconfirmed": return t("انقطع الاتصال، وقد يكون العنوان حُفظ. احفظ مرة أخرى، ولن يُضاف مرتين.",
      "The connection broke, so the address may have been saved. Save again: it is not added twice.");
    case "failed": return t("تعذّر الحفظ الآن. ما كتبته ما زال هنا، حاول مرة أخرى.", "This could not be saved just now. What you typed is still here. Try again.");
  }
}

export function fieldWords(name: string, error: string, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (error === "required") return ["region", "buildingType"].includes(name) ? t("اختر من القائمة.", "Choose from the list.") : t("هذا الحقل مطلوب.", "This field is required.");
  if (error === "too_long") return t("النص أطول من المسموح.", "This is too long.");
  if (name === "phone") return t("اكتب رقم جوال سعوديًا، مثل 50 123 4567.", "Enter a Saudi mobile number, such as 50 123 4567.");
  if (name === "shortAddress") return t("العنوان المختصر أربعة أحرف إنجليزية وأربعة أرقام، مثل ABCD1234.", "A short address has four letters and four digits, such as ABCD1234.");
  if (name === "postalCode") return t("الرمز البريدي خمسة أرقام.", "A postal code has five digits.");
  return t("راجع هذا الحقل.", "Check this field.");
}
