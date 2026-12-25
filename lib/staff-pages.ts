// What the pages of Souqak's team read and send, apart from the store applications (staff-applications.ts) and the content
// (staff-content.ts): the places of the menu, the words, the addresses and the calls to our own routes.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";
import { staffPermits } from "./membership.ts";
import { price } from "./price.ts";

export type Pair = readonly [ar: string, en: string];
export const inWords = (pair: Pair, lang: Locale) => pair[lang === "ar" ? 0 : 1];

// ---------------------------------------------------------------- Places

type StaffPlace = { href: string; name: Pair; text: Pair; needs: readonly string[] };
/** Every page of the team, in the order of the menu. One of `needs` opens it. */
export const staffPlaces = {
  applications: { href: "/staff/applications", name: ["طلبات المتاجر", "Store applications"], needs: ["staff.application.read"],
    text: ["من يريد أن يبيع أو يورّد أو يصنع عبر سوقك", "Who wants to sell, supply or make goods through Souqak"] },
  listings: { href: "/staff/listings", name: ["مراجعة المنتجات", "Product checks"], needs: ["staff.listing.review", "staff.listing.manage"],
    text: ["المنتجات التي تنتظر الموافقة قبل ظهورها، والأقدم أولًا", "Products waiting for approval before they are shown, the oldest first"] },
  providers: { href: "/staff/providers", name: ["مقدمو الخدمات", "Service providers"], needs: ["staff.provider.write", "staff.provider.check"],
    text: ["شركات التسويق والموديلات والمؤثرون الذين تراهم المتاجر", "The marketing companies, models and influencers that stores see"] },
  bookings: { href: "/staff/bookings", name: ["حجوزات الموديلات", "Model bookings"], needs: ["staff.booking.decide"],
    text: ["المواعيد التي طلبتها المتاجر وتنتظر الرد", "The times that stores asked for and that wait for an answer"] },
  reviews: { href: "/staff/reviews", name: ["تقييمات المتسوقين", "Shopper reviews"], needs: ["staff.review.hide"],
    text: ["كل ما كتبه المشترون عن المنتجات، والأحدث أولًا", "Everything buyers wrote about products, the newest first"] },
  content: { href: "/staff/content", name: ["محتوى سوقك", "Souqak content"], needs: ["staff.content.write"],
    text: ["الصفحة الرئيسية والمساعدة وطرق التواصل", "The home page, the help and how to reach Souqak"] },
  people: { href: "/staff/people", name: ["أعضاء الفريق", "Team members"], needs: ["staff.rights.manage"],
    text: ["من يعمل في سوقك وما يحق له", "Who works for Souqak and what they may do"] },
  money: { href: "/staff/money", name: ["المال", "Money"], needs: ["staff.money.read"],
    text: ["طلبات السحب والدفعات المتأخرة ومشاكل الدفع ومطابقة الدفتر", "Withdrawal requests, late payments, payment problems and the check of the ledger"] },
} as const satisfies Record<string, StaffPlace>;
export type PlaceKey = keyof typeof staffPlaces;
export const placeKeys = Object.keys(staffPlaces) as PlaceKey[];
export const mayOpen = (granted: readonly string[], key: PlaceKey) => staffPlaces[key].needs.some(right => staffPermits(granted, right));
/** Where the team begins. Everybody with a staff right may open it, and sees only the places that are open to them. */
export const staffStart = { href: "/staff", name: ["البداية", "Start"], text: ["ما ينتظر عمل فريق سوقك الآن", "What waits for Souqak's team now"], needs: [] } as const satisfies StaffPlace;

const query = (values: Record<string, string | number | undefined>) => {
  const given = Object.entries(values).flatMap(([key, value]) => value === undefined ? [] : [[key, String(value)]]);
  return given.length ? "?" + new URLSearchParams(given) : "";
};
export const readPage = (value: unknown) => typeof value === "string" && /^[1-9][0-9]{0,5}$/.test(value) ? Number(value) : 1;
const pagePart = (page: number) => page > 1 ? page : undefined;

// ---------------------------------------------------------------- Calls

/** Why something was not done. "changed": somebody was faster. "unconfirmed": nobody knows whether it was saved. */
export type Trouble = "changed" | "not_ready" | "own" | "beyond" | "last" | "published" | "in_use" | "invalid" | "denied" | "signed_out"
  | "other_account" | "missing" | "unconfirmed" | "unavailable";
export type Refused = { ok: false; trouble: Trouble; fields: Record<string, string> };
export type Answer<T> = { ok: true; value: T } | Refused;
export type Send = (address: string, init?: RequestInit) => Promise<Response>;

const known: Record<string, Trouble> = { stale: "changed", closed: "changed", conflict: "changed", not_ready: "not_ready", own: "own", beyond: "beyond", last: "last", published: "published",
  in_use: "in_use", invalid: "invalid", denied: "denied", signed_out: "signed_out", other_account: "other_account", missing: "missing", unconfirmed: "unconfirmed" };

/** What one of our own routes answered. `wrote`: it was asked to save something. */
export async function answerOf<T>(response: Promise<Response>, wrote: boolean): Promise<Answer<T>> {
  try {
    const found = await response, { result, error, fields = {} } = await found.json();
    return found.ok ? { ok: true, value: result } : { ok: false, trouble: known[error] ?? "unavailable", fields };
  } catch {
    // The connection broke, before or after the server saved it.
    return { ok: false, trouble: wrote ? "unconfirmed" : "unavailable", fields: {} };
  }
}
/** One call to our own routes. Without `body` it only reads. */
export const ask = <T>(address: string, account: string, body?: object, send: Send = fetch): Promise<Answer<T>> => answerOf<T>(send(address, body
  ? { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", ...forAccount(account) }, body: JSON.stringify(body) }
  : { credentials: "same-origin", headers: forAccount(account) }), !!body);

/** A route may answer the same press twice without doing it twice, so sending again after "unconfirmed" is safe on all of these pages. */
const troubles: Record<Trouble, Pair> = {
  changed: ["لم يُحفظ شيء، لأن هذا تغيّر بعد أن فتحت الصفحة. حدّث القائمة لترى آخر حالة.", "Nothing was saved, because this changed after you opened the page. Refresh the list to see how it stands."],
  not_ready: ["لم يُحفظ شيء، لأن صورة واحدة على الأقل ما زالت قيد الفحص من الفيروسات. حدّث القائمة بعد قليل.", "Nothing was saved, because at least one picture is still being scanned for viruses. Refresh the list in a moment."],
  own: ["لا يمكنك أن تقرر في هذا، لأنه يخصك. يقرّر عضو آخر من الفريق.", "You cannot decide this one, because it is your own. Another member of the team has to."],
  beyond: ["لا يمكنك منح صلاحية ليست لديك.", "You cannot give a right that you do not have."],
  last: ["لم يُحفظ شيء. يجب أن يبقى عضو واحد على الأقل يملك هذه الصلاحية ويستطيع منحها.", "Nothing was saved. At least one member who can give this right has to keep it."],
  published: ["أوقف النشر أولًا، ثم احذف.", "Take it off the site first, then delete it."],
  in_use: ["لا يمكن حذفه، لأن مقالات تنتمي إليه. احذفها أو انقلها أولًا.", "It cannot be deleted, because articles belong to it. Delete or move them first."],
  invalid: ["لم يُحفظ شيء. صحّح الخانات المحددة.", "Nothing was saved. Correct the marked fields."],
  denied: ["لم يُحفظ شيء. لم تعد لديك هذه الصلاحية.", "Nothing was saved. You no longer have this right."],
  signed_out: ["انتهت جلستك. سجّل الدخول من جديد.", "Your session has ended. Sign in again."],
  other_account: ["سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "Another account is signed in on this browser now."],
  missing: ["لم يعد هذا موجودًا.", "This is no longer there."],
  unconfirmed: ["لا نعرف إن حُفظ هذا. أرسله مرة أخرى، ولن يُحفظ مرتين.", "We do not know whether this was saved. Send it again: it is never saved twice."],
  unavailable: ["لم ينجح ذلك. حاول مرة أخرى بعد قليل.", "That did not work. Try again in a moment."],
};
export const troubleText = (trouble: Trouble, lang: Locale) => inWords(troubles[trouble], lang);
/** After these the list on the page is old, so the way to read it again belongs beside the words. */
export const needsRefresh = (trouble: Trouble) => trouble === "changed" || trouble === "not_ready" || trouble === "missing" || trouble === "unconfirmed";

// ---------------------------------------------------------------- Names

type Named = { nameAr: string | null; nameEn: string | null };
/** In the reader's language, or in the one language there is. */
export const nameIn = ({ nameAr, nameEn }: Named, lang: Locale) => (lang === "ar" ? nameAr || nameEn : nameEn || nameAr) ?? "";
/** The name in the other language, when there is one and it is not the same. */
export function otherName(named: Named, lang: Locale): string | null {
  const other = lang === "ar" ? named.nameEn : named.nameAr;
  return other && other !== nameIn(named, lang) ? other : null;
}

// ---------------------------------------------------------------- Products to check

/** As lib/server/listings.ts answers it: what the vendor wrote, without the name of the store. `pictures` stand in the store's order, and `scanning` is how many
 * more the virus scan has not finished. Both are missing while the server does not send them. */
export type Listing = Named & {
  id: string; slug: string; number: number | string | null; revision: string; category: string;
  descriptionAr: string | null; descriptionEn: string | null; priceMinor: number | null; originalPriceMinor: number | null;
  storeId: string; sentAt: string; own: boolean; pictures?: { id: string; width: number; height: number }[]; scanning?: number;
};
export type ListingPage = { isOn: boolean; products: Listing[] };
export const listingsAtOnce = 50;
export const mostRefusal = 1000;

/** A yes names the pictures that the page showed. The server refuses it when there is another one by now. */
export const decideListing = (account: string, { id, revision, pictures }: Listing, action: "approve" | "refuse", reason: string, send?: Send) =>
  ask(`/api/staff/listings/${encodeURIComponent(id)}`, account, { action, revision, ...(action === "refuse" ? { reason } : pictures && { pictures: pictures.map(picture => picture.id) }) }, send);
export const switchListingCheck = (account: string, on: boolean, send?: Send) => ask<{ isOn: boolean }>("/api/staff/listing-review", account, { on }, send);

/** The page after `last`, and whether another one follows. */
export async function nextListings(account: string, last: Listing, send?: Send): Promise<Answer<{ products: Listing[]; more: boolean }>> {
  const page = (after: Listing) => ask<ListingPage>("/api/staff/listings?after=" + encodeURIComponent(after.id), account, undefined, send);
  const found = await page(last);
  if (!found.ok) return found;
  const { products } = found.value, end = products.at(-1);
  if (products.length < listingsAtOnce || !end) return { ok: true, value: { products, more: false } };
  const beyond = await page(end);
  return { ok: true, value: { products, more: beyond.ok && beyond.value.products.length > 0 } };
}

// ---------------------------------------------------------------- Reviews by shoppers

export const reviewStates = ["all", "waiting", "answered", "hidden"] as const;
export type ReviewState = typeof reviewStates[number];
export const reviewStateWords: Record<ReviewState, Pair> = {
  all: ["الكل", "All"], waiting: ["بانتظار رد المتجر", "Waiting for the store's answer"], answered: ["ردّ عليها المتجر", "Answered by the store"], hidden: ["المخفية", "Hidden"],
};
export type StaffReview = {
  id: string; stars: number; text: string | null; optionAr: string | null; optionEn: string | null; writtenAt: string; editedAt: string | null;
  answer: { text: string; at: string } | null; helpful: number; notHelpful: number; revision: string; hiddenReason: string | null;
  photos: { id: string; width: number; height: number }[]; product: Named & { slug: string };
};
export type ReviewPage = { reviews: StaffReview[]; total: number; page: number; size: number };
export type ReviewLine = { actor: string; action: "write" | "edit" | "answer" | "hide" | "show"; revision: string; at: string; changes: Record<string, unknown> };
export const reviewsAtOnce = 10;
export const mostHideReason = 500;
export const readReviewState = (value: unknown): ReviewState => reviewStates.find(one => one === value) ?? "all";
export const reviewsAddress = (state: ReviewState, page = 1) => "/staff/reviews" + query({ state: state === "all" ? undefined : state, page: pagePart(page) });

const reviewCall = (id: string) => "/api/staff/reviews/" + encodeURIComponent(id);
/** The route takes one line, so line breaks become spaces. Without a reason the review is shown again. */
export const moderateReview = (account: string, { id, revision }: StaffReview, reason: string | null, send?: Send) =>
  ask(reviewCall(id), account, reason === null ? { action: "show", revision } : { action: "hide", revision, reason: reason.replace(/\s+/g, " ").trim() }, send);
export const reviewHistory = (account: string, id: string, send?: Send) => ask<{ history: ReviewLine[] | null }>(reviewCall(id), account, undefined, send);

// ---------------------------------------------------------------- The people of the team

export const rightWords: Record<string, Pair> = {
  "staff.application.read": ["قراءة طلبات المتاجر", "Read store applications"],
  "staff.application.review": ["قبول طلبات المتاجر ورفضها", "Accept and refuse store applications"],
  "staff.listing.review": ["مراجعة المنتجات قبل نشرها", "Check products before they are published"],
  "staff.listing.manage": ["تشغيل مراجعة المنتجات وإيقافها", "Turn the product check on and off"],
  "staff.review.hide": ["إخفاء تقييمات المتسوقين وإظهارها", "Hide and show shopper reviews"],
  "staff.content.write": ["كتابة محتوى سوقك ونشره", "Write and publish Souqak's content"],
  "staff.support.read": ["قراءة طلبات الدعم", "Read support requests"],
  "staff.support.answer": ["الرد على طلبات الدعم", "Answer support requests"],
  "staff.support.assign": ["توزيع طلبات الدعم على الفريق", "Assign support requests"],
  "staff.dispute.read": ["قراءة النزاعات", "Read disputes"],
  "staff.dispute.decide": ["البت في النزاعات", "Decide disputes"],
  "staff.dispute.assign": ["توزيع النزاعات على الفريق", "Assign disputes"],
  "staff.money.read": ["قراءة قوائم المال", "Read the money lists"],
  "staff.money.manage": ["إغلاق طلبات السحب وتسجيل إعادة المبالغ وطلبها من شركة الدفع", "Close withdrawals, record money given back and ask the payment company to send it back"],
  "staff.provider.write": ["إضافة مقدمي الخدمات وتعديل بياناتهم وأوقاتهم", "Add and edit service providers and their times"],
  "staff.provider.check": ["مراجعة مقدمي الخدمات قبل عرضهم", "Check service providers before they are listed"],
  "staff.booking.decide": ["تأكيد طلبات الحجز ورفضها وإلغاؤها", "Confirm, decline and cancel booking requests"],
  "staff.rights.manage": ["منح صلاحيات الفريق وسحبها", "Give and withdraw the team's rights"],
};
export const rightText = (right: string, lang: Locale) => rightWords[right] ? inWords(rightWords[right], lang) : right;
/** As a member's card shows them. Each right stands in one group. */
export const rightGroups: { name: Pair; rights: string[] }[] = [
  { name: staffPlaces.applications.name, rights: ["staff.application.read", "staff.application.review"] },
  { name: ["المنتجات والتقييمات", "Products and reviews"], rights: ["staff.listing.review", "staff.listing.manage", "staff.review.hide"] },
  { name: ["الدعم", "Support"], rights: ["staff.support.read", "staff.support.answer", "staff.support.assign"] },
  { name: ["النزاعات", "Disputes"], rights: ["staff.dispute.read", "staff.dispute.decide", "staff.dispute.assign"] },
  { name: ["المال", "Money"], rights: ["staff.money.read", "staff.money.manage"] },
  { name: ["الخدمات والحجوزات", "Services and bookings"], rights: ["staff.provider.write", "staff.provider.check", "staff.booking.decide"] },
  { name: ["المحتوى والفريق", "Content and team"], rights: ["staff.content.write", "staff.rights.manage"] },
];
/** The right that opens the list this one works on, if it is another one: without it the server keeps the list closed. */
export function readFirst(right: string): string | null {
  const [, about, step] = right.split("."), read = `staff.${about}.read`;
  return step !== "read" && rightWords[read] ? read : null;
}
export type PersonLine = { actor: string; action: string; note: string | null; at: string };
/** `name` is what the person wrote in their profile. It and `email` are null while nobody knows them, and missing while the server does not send them. */
export type TeamPerson = { personId: string; active: boolean; permissions: string[]; version: string; name?: string | null; email?: string | null; history?: PersonLine[] };
/** Whether the server sends names and emails. Then it can also find an account by its email. Whoever reads the list is in it, so it is never empty. */
export const knowsNames = (people: readonly TeamPerson[]) => people.some(({ name }) => name !== undefined);
/** What a member is known by, and what tells two of the same name apart. The account number stands in for a name or an email that is not known. */
export const whoIs = ({ personId, name, email }: Pick<TeamPerson, "personId" | "name" | "email">): [first: string, second: string | null] =>
  [name || personId, email || (name ? personId : null)];
export type RightStep = "give" | "withdraw" | "end";
export const changePerson = (account: string, person: Pick<TeamPerson, "personId" | "version">, action: RightStep, permission?: string, send?: Send) =>
  ask<TeamPerson | null>("/api/staff/people", account, { personId: person.personId, version: person.version, action, ...(permission && { permission }) }, send);
/** The one confirmed account with exactly this email, to make it a member. The email travels in the body, so that no server writes it into its log.
 * "missing": there is none. "changed": it joined the team after the page was opened with `listed`. */
export async function findPerson(account: string, email: string, listed: readonly TeamPerson[], send?: Send): Promise<Answer<TeamPerson>> {
  const answer = await ask<TeamPerson | null>("/api/staff/people/find", account, { email }, send), no = (trouble: Trouble): Refused => ({ ok: false, trouble, fields: {} });
  // A search saves nothing, so nobody has to wonder whether it was saved.
  if (!answer.ok) return answer.trouble === "unconfirmed" ? no("unavailable") : answer;
  const found = answer.value;
  if (!found) return no("missing");
  return found.active && !listed.some(({ personId }) => personId === found.personId) ? no("changed") : { ok: true, value: found };
}
/** How an account number looks. The server checks whether somebody has it. */
export const isAccountNumber = (value: string) => value.length <= 128 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);

// ---------------------------------------------------------------- Money

export const moneyParts = ["requests", "late", "payments", "check"] as const;
export type MoneyPart = typeof moneyParts[number];
export const moneyPartWords: Record<MoneyPart, Pair> = {
  requests: ["طلبات السحب", "Withdrawal requests"], late: ["دفعات وصلت متأخرة", "Payments that came late"], payments: ["مشاكل الدفع", "Payment problems"], check: ["مطابقة الدفتر", "Ledger check"],
};
export const requestStates = ["in_transfer", "paid", "cancelled"] as const;
export type RequestState = typeof requestStates[number];
export const requestStateWords: Record<RequestState, Pair> = { in_transfer: ["قيد التحويل", "In transfer"], paid: ["وصل المبلغ", "Paid"], cancelled: ["ملغى", "Cancelled"] };
export const lateStates = ["to_return", "returned"] as const;
export type LateState = typeof lateStates[number];
export const lateStateWords: Record<LateState, Pair> = { to_return: ["يجب إعادته", "To give back"], returned: ["أُعيد", "Given back"] };
export type Withdrawal = {
  id: string; merchantId?: string; amountMinor: number; feeMinor: number; receiveMinor: number; state: RequestState; label: string; bankName: string;
  lastFour: string; requestedAt: string; closedAt: string | null; revision: string;
};
export type LatePayment = { orderId: string; orderStatus: string; method: string; amountMinor: number; receivedAt: string; state: LateState; returnedAt: string | null; revision: string };
/** `orderId` of a withdrawal that is not booked is the number of that withdrawal. An entry can be without an order. */
export type Difference = { problem: string; orderId: string | null; merchantId: string | null };
export type RequestPage = { simulated: boolean; page: number; size: number; total: number; withdrawals: Withdrawal[] };
export type LatePage = { simulated: boolean; page: number; size: number; total: number; payments: LatePayment[] };
/** `differences` holds at most 200 of `total`. */
export type LedgerCheck = { simulated: boolean; total: number; differences: Difference[] };
export const moneyAtOnce = 20;
/** A payment that only a person can sort out. `provider` is the payment company and `reference` its name for the payment. */
export type PaymentTrouble = {
  problem: string; key: string | null; eventId: string | null; orderId: string; provider: string; reference: string | null; amountMinor: number; currency: string; at: string;
  /** Staff can record that this refused refund went back another way. Missing while the server cannot do that. */
  byHand?: boolean;
};
export type TroublePage = { troubles: PaymentTrouble[] };
/** The server gives the newest 100 of each problem. */
export const mostOfOneProblem = 100;

export const methodWords: Record<string, Pair> = { card: ["بطاقة", "Card"], apple_pay: ["Apple Pay", "Apple Pay"], google_pay: ["Google Pay", "Google Pay"], paypal: ["PayPal", "PayPal"] };
export const endedOrderWords: Record<string, Pair> = { payment_failed: ["فشل الدفع", "Payment failed"], abandoned: ["ترك المشتري الدفع", "The buyer gave up paying"], expired: ["انتهت مهلة الدفع", "The time to pay ran out"] };
export const differenceWords: Record<string, Pair> = {
  sale_missing: ["طلب مدفوع ليس له بيع في الدفتر", "A paid order has no sale in the ledger"],
  sale_without_order: ["بيع في الدفتر ليس له طلب", "A sale in the ledger has no order"],
  sale_amount: ["مبلغ البيع يختلف عن مبلغ الطلب", "The sale and the order have different amounts"],
  refunded_more_than_paid: ["أُعيد أكثر مما دُفع", "More was given back than was paid"],
  cancelled_not_refunded: ["طلب ملغى لم يُعَد مبلغه كاملًا", "A cancelled order was not fully given back"],
  entries_not_zero: ["قيد لا يتساوى طرفاه", "An entry whose two sides are not equal"],
  withdrawal_not_booked: ["طلب سحب لا يطابق الدفتر", "A withdrawal that does not match the ledger"],
};

export type PaymentStep = "again" | "return";
/** The problems that end from here: a refused refund is asked for again, and another amount than the order's goes back. For
 * every other one, also one this page does not know yet, somebody has to look at the payment company. */
const paymentSteps: Record<string, PaymentStep> = { refund_refused: "again", other_amount: "return" };
export const paymentStep = ({ problem }: Pick<PaymentTrouble, "problem">): PaymentStep | null => Object.hasOwn(paymentSteps, problem) ? paymentSteps[problem]! : null;

const paymentTroubleNames: Record<string, Pair> = {
  refund_refused: ["رفضت شركة الدفع إعادة المبلغ", "The payment company refused to send the money back"],
  refund_unanswered: ["لم تجب شركة الدفع عن إعادة المبلغ", "The payment company gave no answer about sending the money back"],
  other_amount: ["وصل مبلغ يختلف عن مبلغ الطلب", "The amount that came is not the order's"],
  only_at_company: ["وصل مبلغ يختلف عن مبلغ الطلب، ولا يستطيع سوقك إعادته", "The amount that came is not the order's, and Souqak cannot send it back"],
  payment_unanswered: ["لم تخبرنا شركة الدفع كيف انتهت الدفعة", "The payment company never said how this payment ended"],
};
export const paymentTroubleName = ({ problem }: Pick<PaymentTrouble, "problem">, lang: Locale) => paymentTroubleNames[problem] ? inWords(paymentTroubleNames[problem], lang) : problem;

const stays: Pair = ["راجع الدفعة لدى شركة الدفع. يبقى هذا السطر هنا، لأن سوقك لا يستطيع إغلاقه.", "Look at the payment at the payment company. This line stays here, because Souqak cannot close it."];
/** What to do, or why nothing can be done from here. */
export function paymentTroubleText({ problem, amountMinor }: Pick<PaymentTrouble, "problem" | "amountMinor">, lang: Locale): string {
  if (problem === "only_at_company") return inWords(amountMinor === 0 ? ["ذكرت الشركة مبلغ 0، فلا يوجد ما يُعاد.", "The company named an amount of 0, so there is nothing to send back."]
    : ["أُعيد مبلغ آخر من هذه الدفعة أو هو في طريقه، فلا يُعاد هذا أيضًا من هنا.", "Another amount of this payment went back or is on its way, so this one cannot be sent back from here as well."], lang) + " " + inWords(stays, lang);
  const texts: Record<string, Pair> = {
    refund_refused: ["يمكنك أن تطلب الإعادة مرة أخرى. لا تُعد المبلغ يدويًا من صفحة الشركة أيضًا.", "You can ask for it again. Do not send it on the company's own page as well."],
    refund_unanswered: ["مرّ يوم على الأقل. تحقق لدى شركة الدفع هل عاد المبلغ. يواصل سوقك الطلب. لا تُعد المبلغ يدويًا لدى شركة الدفع.", "At least a day has passed. Check at the payment company whether the money went back. Souqak keeps asking. Do not send it back at the company by hand."],
    other_amount: ["لم يُبَع شيء بهذه الدفعة. أعد المبلغ إلى المشتري.", "Nothing was sold with this payment. Send the amount back to the buyer."],
    payment_unanswered: ["سألها سوقك ثلاثة أيام ثم توقف. تحقق لديها هل دُفع المبلغ.", "Souqak asked for 3 days and then stopped. Check there whether it was paid."],
  };
  return inWords(texts[problem] ?? ["راجع الدفعة لدى شركة الدفع.", "Look at the payment at the payment company."], lang);
}
/** Whether a problem can have more lines than the server gives. */
export const troublesCut = (troubles: PaymentTrouble[]) => troubles.some(({ problem }) => troubles.filter(one => one.problem === problem).length >= mostOfOneProblem);

/** An amount as the payment company named it. It can be in another currency than ours, with its own number of decimals. */
export function amountIn(minor: number, currency: string): string {
  if (currency === "SAR") return price(minor);
  const digits = new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  return (minor / 10 ** digits).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }) + " " + currency;
}

export const readMoneyPart = (value: unknown): MoneyPart => moneyParts.find(one => one === value) ?? "requests";
/** The open work first: without a choice the page shows what still has to be done. */
export const readRequestState = (value: unknown): RequestState => requestStates.find(one => one === value) ?? "in_transfer";
export const readLateState = (value: unknown): LateState => lateStates.find(one => one === value) ?? "to_return";
export const moneyAddress = (part: MoneyPart, state?: RequestState | LateState, page = 1) => "/staff/money" + query({
  part: part === "requests" ? undefined : part, state: state === "in_transfer" || state === "to_return" ? undefined : state, page: pagePart(page) });

export const closeWithdrawal = (account: string, { id, revision }: Withdrawal, state: "paid" | "cancelled", send?: Send) =>
  ask<Withdrawal>("/api/staff/money", account, { id, revision, state }, send);
/** What came of asking the payment company to send money back. */
export type AskedBack = { key: string; state: string; amountMinor: number; currency: string };
/** The step of this line. Only for a line that has one. */
export const solvePayment = (account: string, one: PaymentTrouble, send?: Send) => ask<AskedBack>("/api/staff/money/payments", account,
  paymentStep(one) === "again" ? { action: "again", key: one.key } : { action: "return", provider: one.provider, eventId: one.eventId }, send);
export const mostHow = 300;
/** The money of a refused refund went back another way. The line goes away for everybody, and nobody can ask for it again. */
export const paidElsewhere = (account: string, { key }: PaymentTrouble, how: string, send?: Send) =>
  ask<AskedBack>("/api/staff/money/payments", account, { action: "elsewhere", key, how: how.replace(/\s+/g, " ").trim() }, send);
export const returnLate = (account: string, { orderId, revision }: LatePayment, send?: Send) => ask<LatePayment>("/api/staff/money/late", account, { orderId, revision }, send);
