// The payment (W041 to W044) as the browser sees it: one try, its calls and what the person reads.
// A card is never typed or kept here. That happens on the page of the payment company.
import type { Locale } from "./catalog.ts";
import { problemWords, regions, whyNot, type Service } from "./checkout.ts";
import { forAccount } from "./for-account.ts";
import { price } from "./price.ts";
import type { Address } from "./server/addresses.ts";
import type { Review, TickedLine } from "./server/checkout-submission.ts";
import type { Order, PaymentMethod } from "./server/orders.ts";

type Send = (address: string, init?: RequestInit) => Promise<Response>;
type Words = readonly [ar: string, en: string];
export type Answer = { status: number; body: Record<string, unknown> } | null;

/** `account` is the one that the page was opened for: every read and write here says so. Null: no answer, or one that is not ours. */
export async function call(send: Send, account: string, path: string, input?: unknown): Promise<Answer> {
  try {
    const response = await send(path, {
      credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(20_000),
      headers: { ...forAccount(account), ...(input !== undefined && { "Content-Type": "application/json" }) },
      ...(input !== undefined && { method: "POST", body: JSON.stringify(input) }),
    });
    const body = await response.json();
    return body && typeof body === "object" ? { status: response.status, body } : null;
  } catch {
    return null;
  }
}

/** In the order of the approved page. */
export const methods = ["google_pay", "apple_pay", "paypal", "card"] as const satisfies readonly PaymentMethod[];
// "Bank card" and not "Credit card", because a mada card is a debit card.
export const methodWords: Record<PaymentMethod, Words> = {
  google_pay: ["جوجل باي", "Google Pay"], apple_pay: ["أبل باي", "Apple Pay"], paypal: ["باي بال", "PayPal"], card: ["بطاقة بنكية", "Bank card"],
};
/** What was chosen on the payment step. It stays in this tab together with the rest of the choice. */
export type PaymentChoice = {
  method: PaymentMethod;
  /** An address of the book. Null: the bill goes where the order goes. */
  billing: string | null;
  /** The code in the sum. Empty: none. */
  coupon: string;
};

// One key for one try. It is kept until its order is known, so that a repeated request never makes a second order.
// In this tab's storage because of a reload, and here because a browser may have closed that storage.
const place = "souqak.payment";
let tried: { owner: string; key: string } | null = null;
export function tryKey(owner: string): string {
  try { tried = JSON.parse(sessionStorage.getItem(place) ?? "null") ?? tried; } catch { /* Not ours, or storage is closed. */ }
  if (tried?.owner !== owner || typeof tried.key !== "string") tried = { owner, key: crypto.randomUUID() };
  try { sessionStorage.setItem(place, JSON.stringify(tried)); } catch { /* Then a reload forgets it, and the server names the open order. */ }
  return tried.key;
}
/** The order of this try is known, so the next one needs its own key. */
export function endTry() {
  tried = null;
  try { sessionStorage.removeItem(place); } catch { /* It was never kept there. */ }
}

const refusals = ["changed", "open", "empty", "stale", "missing", "cannot_order", "too_many", "signed_out", "other_account", "denied", "payment_closed", "conflict", "unavailable"] as const;
/**
 * Why there is no order. `order` is the one that is in the way, `review` what this one costs now.
 * not_placed: the answer was lost, and the server has no such order. unconfirmed: nobody knows yet.
 */
export type PayProblem = { code: typeof refusals[number] | "not_placed" | "unconfirmed"; order?: Order; review?: Review; field?: string };
export type Placed = { order: Order } | { problem: PayProblem };

const isOrder = (value: unknown): value is Order => typeof (value as Order | null)?.id === "string" && Array.isArray((value as Order).stores);
function readPlaced(answer: Answer): Placed {
  const { result, error, order, review, field } = answer?.body ?? {};
  if (answer?.status === 200 && isOrder(result)) return { order: result };
  const code = refusals.find(code => code === error);
  // Only a refusal of our own server says that nothing was saved.
  if (!code) return { problem: { code: "unconfirmed" } };
  return { problem: { code, ...(isOrder(order) && { order }), ...(!!review && { review: review as Review }), ...(typeof field === "string" && { field }) } };
}

/** What the person agreed to. `review` is the fingerprint of the sum on the screen. */
export type Placing = {
  review: string; lines: TickedLine[]; delivery: Service; method: PaymentMethod; coupon?: string;
  address: Pick<Address, "id" | "revision">; billing?: Pick<Address, "id" | "revision">;
};

/** Makes the order and holds its products. Nothing is paid yet. */
export async function placeOrder(account: string, { address, billing, ...what }: Placing, send: Send = fetch): Promise<Placed> {
  const book = ({ id, revision }: Pick<Address, "id" | "revision">) => ({ id, revision });
  const answer = readPlaced(await call(send, account, "/api/shopper/orders",
    { key: tryKey(account), ...what, address: book(address), ...(billing && { billing: book(billing) }) }));
  if ("problem" in answer && answer.problem.code === "unconfirmed") return findOrder(account, send);
  // conflict: this key already belongs to another choice.
  if ("order" in answer || answer.problem.code === "conflict") endTry();
  return answer;
}

/** After a lost answer: did this try make an order? */
export async function findOrder(account: string, send: Send = fetch): Promise<Placed> {
  const answer = readPlaced(await call(send, account, "/api/shopper/checkout/" + tryKey(account)));
  if ("order" in answer) endTry();
  else if (answer.problem.code === "missing") return { problem: { code: "not_placed" } };
  else if (!["signed_out", "other_account", "denied"].includes(answer.problem.code)) return { problem: { code: "unconfirmed" } };
  return answer;
}

const orderAt = (id: string) => "/api/shopper/orders/" + encodeURIComponent(id);
export const readOrder = async (account: string, id: string, send: Send = fetch) => readPlaced(await call(send, account, orderAt(id)));

/** The page of the payment company. Null: nothing is left to pay. Asked again, it is still the same payment. */
export async function startPayment(account: string, id: string, send: Send = fetch): Promise<{ url: string | null } | { problem: PayProblem }> {
  const answer = await call(send, account, orderAt(id) + "/payment/start", {});
  const url = (answer?.body.result as { url?: unknown } | null | undefined)?.url;
  if (answer?.status === 200 && (url === null || typeof url === "string" && /^https?:\/\//.test(url))) return { url };
  const refused = readPlaced(answer);
  return "problem" in refused ? refused : { problem: { code: "unconfirmed" } };
}

export type TestResult = "succeeded" | "failed" | "abandoned";
/** SIMULATED: ends the payment without any money. */
export const endTestPayment = async (account: string, id: string, result: TestResult, send: Send = fetch) =>
  readPlaced(await call(send, account, orderAt(id) + "/payment", { result }));

// Who was sent to the payment company from this tab may just have come back from there.
const away = "souqak.paying";
export function noteAway(id: string) { try { sessionStorage.setItem(away, id); } catch { /* Then the page offers the way there again. */ } }
export function wasAway(id: string): boolean { try { return sessionStorage.getItem(away) === id; } catch { return false; } }

export type PaymentState = "waiting" | "paid" | "failed" | "abandoned" | "expired";
/** Only the server says that an order is paid. */
export function stateOf({ status, paidAt }: Pick<Order, "status" | "paidAt">): PaymentState {
  if (paidAt !== null) return "paid";
  return status === "awaiting_payment" ? "waiting" : status === "payment_failed" ? "failed" : status === "expired" ? "expired" : "abandoned";
}

/** How long to wait before the order is read again: soon at first, later not so often. */
export const pauseBefore = (look: number) => look < 5 ? 2_000 : look < 15 ? 5_000 : 15_000;

/** The time in Riyadh, the same on the server and in the browser. */
export const clock = (moment: string) => new Date(moment).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Riyadh" });

type Sums = { [K in "itemsMinor" | "savingsMinor" | "discountMinor" | "shippingMinor" | "taxMinor"]: number | null };
export type SumRow = { name: "items" | "savings" | "coupon" | "shipping" | "tax"; minor: number | null };
/** What the total is made of. Together the rows are the total. Null is a charge that is missing, never one that is free. */
export function sumRows({ itemsMinor, savingsMinor, discountMinor, shippingMinor, taxMinor }: Sums): SumRow[] {
  return [
    { name: "items", minor: itemsMinor === null || savingsMinor === null ? null : itemsMinor + savingsMinor },
    ...(savingsMinor ? [{ name: "savings" as const, minor: -savingsMinor }] : []),
    ...(discountMinor ? [{ name: "coupon" as const, minor: -discountMinor }] : []),
    { name: "shipping", minor: shippingMinor },
    ...(taxMinor ? [{ name: "tax" as const, minor: taxMinor }] : []),
  ];
}
export const sumWords: Record<SumRow["name"] | "total", Words> = {
  items: ["المجموع الفرعي", "Subtotal"], savings: ["التوفير", "Savings"], coupon: ["كود الخصم", "Promo code"],
  shipping: ["الشحن", "Shipping"], tax: ["الضريبة", "Tax"], total: ["الإجمالي", "Total"],
};

/** A payment that moves no money. The page says so wherever it speaks of paying. */
export const isTest = (provider: string) => provider === "simulated" || provider === "test";
/** "Apple Pay". The company tells no card number, so there is none to show. */
export const paidWith = ({ provider, method }: { provider: string; method: PaymentMethod }, lang: Locale) =>
  provider === "none" ? lang === "ar" ? "لا شيء للدفع" : "Nothing to pay" : methodWords[method][lang === "ar" ? 0 : 1];

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
/** "Al Olaya, Riyadh, Eastern Province": where an order goes, in one line. */
export function townWords({ district, city, region }: Record<string, unknown>, lang: Locale): string {
  const area = regions[region as keyof typeof regions]?.[lang === "ar" ? 0 : 1] ?? "";
  return [text(district), text(city), area].filter((part, n, all) => part && all.indexOf(part) === n).join(lang === "ar" ? "، " : ", ");
}

/** "MacBook Air and 2 others" */
export function nameOrder({ stores }: { stores: { lines: { nameAr: string; nameEn: string }[] }[] }, lang: Locale): string {
  const [first, ...others] = stores.flatMap(({ lines }) => lines);
  if (!first) return "";
  const count = others.length;
  // A name nobody translated comes as "".
  if (lang === "en") return (first.nameEn || first.nameAr) + (count ? ` and ${count} ${count === 1 ? "other" : "others"}` : "");
  const last = count % 100;
  return (first.nameAr || first.nameEn) + (!count ? "" : count === 1 ? " ومنتج آخر" : count === 2 ? " ومنتجان آخران" : ` و${count} ${last >= 3 && last <= 10 ? "منتجات أخرى" : last >= 11 ? "منتجًا آخر" : "منتج آخر"}`);
}

export function couponWords(coupon: NonNullable<Review["coupon"]>, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (coupon.outcome) {
    case "ok": return coupon.discountMinor ? t(`الكود صالح، وفّرت ${price(coupon.discountMinor)}.`, `The code works. You save ${price(coupon.discountMinor)}.`) : t("الكود صالح.", "The code works.");
    case "below_minimum": return coupon.minimumMinor === undefined || coupon.basketMinor === undefined
      ? t("قيمة منتجاتك أقل من الحد الأدنى لهذا الكود.", "Your products cost less than this code asks for.")
      : t(`يعمل هذا الكود ابتداءً من ${price(coupon.minimumMinor)}، وقيمة منتجاتك المشمولة به ${price(coupon.basketMinor)}.`,
        `This code works from ${price(coupon.minimumMinor)}. The products it covers cost ${price(coupon.basketMinor)}.`);
    case "not_applicable": return t("لا يشمل هذا الكود المنتجات التي اخترتها.", "This code does not cover the products you chose.");
    case "not_started": return t("لم يبدأ العمل بهذا الكود بعد.", "This code does not work yet.");
    case "used_by_you": return t("سبق أن استخدمت هذا الكود.", "You have already used this code.");
    case "used_up": return t("استُخدم هذا الكود بالعدد المتاح كله.", "This code has been used as often as it can be.");
    case "ended": case "stopped": return t("انتهى العمل بهذا الكود.", "This code has ended.");
    case "unknown": case "invalid": return t("لا نعرف هذا الكود. تأكد من كتابته.", "We do not know this code. Check how it is written.");
    case "too_many": return t("أكواد كثيرة في وقت قصير. انتظر قليلًا ثم حاول مرة أخرى.", "Too many codes in a short time. Wait a little, then try again.");
    case "denied": return t("لا يمكن لهذا الحساب استخدام الأكواد.", "This account cannot use codes.");
    default: return t("تعذّر التحقق من الكود لهذا الطلب الآن.", "The code cannot be checked for this order just now.");
  }
}

/** The first reason why this order cannot be made now. Null: it can. */
export function whyNotPay(review: Review, lang: Locale): string | null {
  if (review.payment === null) return lang === "ar" ? "الدفع غير متاح هنا بعد." : "Payment is not available here yet.";
  if (review.review) return null;
  return review.coupon && review.coupon.outcome !== "ok" ? couponWords(review.coupon, lang) : whyNot(review, true, lang);
}

/** Until the order is made nothing is paid, so every one of these may be tried again. */
export function payWords({ code, order }: PayProblem, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (code) {
    case "changed": return t("تغيّر شيء في طلبك منذ أن رأيته. راجع الإجمالي الجديد ثم أكّد. لم يُطلب شيء بعد.",
      "Something in your order changed since you saw it. Look at the new total, then confirm. Nothing was ordered yet.");
    case "payment_closed": return t("الدفع غير متاح هنا بعد. لم يُطلب شيء.", "Payment is not available here yet. Nothing was ordered.");
    case "conflict": return t("تغيّر اختيارك أثناء الإرسال. لم يُطلب شيء جديد. حاول مرة أخرى.", "Your choice changed while it was being sent. Nothing new was ordered. Try again.");
    case "not_placed": return t("انقطع الاتصال قبل إتمام الطلب. لم يُطلب شيء ولم يُدفع شيء. حاول مرة أخرى.",
      "The connection broke before the order was made. Nothing was ordered and nothing was paid. Try again.");
    case "unconfirmed": return t("انقطع الاتصال، ولا نعرف بعد هل سُجّل طلبك. لم يُدفع شيء. تحقق قبل أن تحاول مرة أخرى.",
      "The connection broke, and we do not know yet whether your order was made. Nothing was paid. Look first, before you try again.");
    default: return problemWords({ code, order }, lang);
  }
}

/** W043: why a press did not open or end the payment. payment_closed: nobody can pay on this server, so it never says "try again". */
export function stuckWords(code: PayProblem["code"], what: "company" | TestResult, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (code === "payment_closed") return t("الدفع غير متاح هنا بعد.", "Payment is not available here yet.");
  return what === "company"
    ? t("تعذّر فتح صفحة الدفع الآن. حاول مرة أخرى: تبقى العملية نفسها، فلا تدفع مرتين.", "The payment page could not be opened just now. Try again: it stays the same payment, so you never pay twice.")
    : t("لم تُسجَّل النتيجة. حاول مرة أخرى.", "The result was not saved. Try again.");
}

/** W043: what became of the payment, in a title and a sentence. */
export function stateWords(state: PaymentState, order: Pick<Order, "number"> & Partial<Pick<Order, "payment">>, lang: Locale): { title: string; text: string } {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (state) {
    case "waiting": return { title: t("لحظة واحدة!", "One moment!"), text: t("ننتظر نتيجة الدفع. من فضلك لا تغلق هذه الصفحة.", "We are waiting for the result of your payment. Please do not close this page.") };
    case "paid": return { title: t("تم الدفع بنجاح!", "Payment successful!"), text: t("شكرًا لشرائك. تم استلام طلبك.", "Thank you for your purchase. Your order has been placed.") };
    case "failed": return { title: t("لم تنجح عملية الدفع", "The payment did not go through"),
      text: t(`لم يُدفع ثمن الطلب ${order.number}، ولم يعد قائمًا. سلتك كما هي، ويمكنك المحاولة مرة أخرى.`, `Order ${order.number} was not paid, so it is over. Your basket is as it was, and you can try again.`) };
    case "abandoned": return { title: t("توقفت عملية الدفع", "The payment was stopped"),
      text: t(`لم يُدفع ثمن الطلب ${order.number}، ولم يعد قائمًا. سلتك كما هي.`, `Order ${order.number} was not paid, so it is over. Your basket is as it was.`) };
    case "expired": return { title: t("انتهى وقت الدفع", "The time to pay is over"),
      text: t(`لم يصلنا دفع للطلب ${order.number} في الوقت المحدد، ولم تعد منتجاته محجوزة لك. سلتك كما هي.`, `No payment for order ${order.number} reached us in time, and its products are not kept for you any more. Your basket is as it was.`)
        // Real money can still arrive after that. The server sends it back. A test payment takes none.
        + (isTest(order.payment?.provider ?? "") ? "" : t(" وإذا خُصم منك مبلغ فسيعود إليك.", " If money was taken, it goes back to you.")) };
  }
}

/**
 * W043 while the result is not known. test: this page ends the payment itself. start: not paid yet.
 * away: just back from the payment company. late: that was a while ago.
 */
export type Wait = "test" | "start" | "away" | "late";
export function waitWords(wait: Wait, order: Pick<Order, "number" | "heldUntil">, lang: Locale): { title: string; text: string } {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const until = clock(order.heldUntil);
  switch (wait) {
    case "test": return { title: t("دفعة تجريبية", "Test payment"),
      text: t("تحل هذه الصفحة محل شركة الدفع، ولن يُدفع أي مبلغ. اختر كيف تنتهي العملية.", "This page stands in for a payment company, and no money is taken. Choose how the payment ends.") };
    case "start": return { title: t("لم يُدفع ثمن هذا الطلب بعد", "This order is not paid yet"),
      text: t(`منتجات الطلب ${order.number} محجوزة لك حتى ${until}.`, `The products of order ${order.number} are kept for you until ${until}.`) };
    case "away": return stateWords("waiting", order, lang);
    case "late": return { title: t("لم تصل نتيجة الدفع بعد", "No result has come yet"),
      text: t(`إذا دفعت فلا تدفع مرة أخرى، فهذه الصفحة تواصل التحقق. وإذا لم تدفع بعد فأكمل الدفع قبل ${until}.`, `If you have paid, do not pay again: this page keeps looking. If you have not paid yet, go on to payment before ${until}.`) };
  }
}

/** Why a page of one order has no order to show. closed: this app runs without accounts. */
export type NoOrder = "closed" | "missing" | "denied" | "unavailable" | "signed_out" | "other_account";
export function noOrderWords(why: NoOrder, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (why) {
    case "closed": return t("الطلبات غير متاحة هنا بعد.", "Orders are not available here yet.");
    // Somebody else's order and one that never existed are the same to this person.
    case "missing": return t("لا نجد هذا الطلب في حسابك.", "We cannot find this order in your account.");
    case "denied": return t("لا يمكن لهذا الحساب رؤية الطلبات.", "This account cannot see orders.");
    case "unavailable": return t("تعذّر تحميل هذا الطلب الآن. لم يتغيّر فيه شيء.", "This order cannot be loaded just now. Nothing about it has changed.");
    case "signed_out": return t("انتهت جلستك. سجّل الدخول لترى طلبك.", "Your session has ended. Sign in to see your order.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح، فأخفينا الطلب.", "Another account is signed in on this browser now, so the order is hidden.");
  }
}
