// A supplier's own manufacturing requests: the list, one request with its steps, and the words. What is the same for the factory
// (addresses of a list, one step, the history) stands here too. Used by the pages and in the browser.
import type { Locale } from "./catalog.ts";
import { pageNumber, searchWords, shown, type Partner } from "./factories.ts";
import { unitsOf } from "./manufacturing.ts";
import type { Label, Offer, Side, SupplierRequest, TimelineLine } from "./server/manufacturing.ts";
import { call, type Answer, type Send } from "./vendor-documents.ts";

type Words = readonly [ar: string, en: string];
const say = ([ar, en]: Words, lang: Locale) => lang === "ar" ? ar : en;

/** Here and not beside the components: a page on the server gets only a reference out of a browser file, not the words. */
export const requestsTitle = { ar: "طلبات التصنيع", en: "Manufacturing requests" };
export const requestTitle = { ar: "طلب التصنيع", en: "Manufacturing request" };

// ---------- the list ----------

export type Stage = SupplierRequest["status"];
export const stageWords: Record<Stage, Words> = {
  draft: ["مسودة", "Draft"], sent: ["أُرسل للمصانع", "Sent"], accepted: ["قيد التنفيذ", "In progress"], completed: ["مكتمل", "Completed"], cancelled: ["ملغي", "Cancelled"],
};
export const stages = Object.keys(stageWords) as Stage[];

export type ListAddress = { search: string; stage: string; page: string; size: string };
/** `known`: the states this list has. Anything else in an address counts as none. The server always gives 20. */
export const readList = (params: URLSearchParams, known: readonly string[]): ListAddress => ({
  search: searchWords(params.get("search")), stage: known.includes(params.get("status") ?? "") ? params.get("status")! : "", page: pageNumber(params.get("page")), size: "20",
});
export function listAddress(path: string, store: string, now: ListAddress, change: Partial<ListAddress> = {}): string {
  const { search, stage, page } = { ...now, page: "1", ...change };
  return path + "?" + new URLSearchParams({ store, ...(search && { search }), ...(stage && { status: stage }), ...(page !== "1" && { page }) });
}
/** What the server is asked. */
export const listQuery = ({ search, stage, page }: ListAddress) => new URLSearchParams({ ...(search && { q: search }), ...(stage && { status: stage }), page });

export type Row = {
  id: string; number: string; status: Stage; productType: Partial<Label> | null; quantity: number | null; createdAt: string; sentAt: string | null;
  /** How many factories were asked, how many quotes wait for an answer, and who makes it. */
  asked: number; quotes: number; factory: Pick<Partner, "name"> | null;
};
export type Rows = { page: number; pageSize: number; total: number; counts: Record<Stage, number>; items: Row[] };

// ---------- one request ----------

/** The factory that makes it, once a quote was accepted. */
export const makerOf = (offers: Offer[]) => offers.find(({ status }) => ["accepted", "production", "completed"].includes(status));
/** Received goods and nothing under way: what is still missing will not come any more. The server checks the same again. */
export const mayEnd = (offer: Offer | undefined) => !!offer && offer.status !== "completed" && offer.batches.some(({ status }) => status === "received")
  && !offer.batches.some(({ status }) => ["started", "ready", "handed_over"].includes(status));
/** Pieces that were handed over and are neither accepted nor damaged. Null while the numbers make no sense. */
export function missingOf(handed: number, accepted: number | null, damaged: number | null): number | null {
  const rest = accepted === null || damaged === null ? -1 : handed - accepted - damaged;
  return rest < 0 ? null : rest;
}
/** A count from 0, written like the quantity of a request. */
export const countOf = (text: string): number | null => /^[0٠]+$/.test(text.trim()) ? 0 : unitsOf(text);

/** One press: its key stays the same when it has to be sent again after a lost answer. */
export type Step = { action: string; key: string; revision: string } & Record<string, unknown>;
export const takeStep = <T>(side: Side, account: string, store: string, id: string, step: Step, send: Send = fetch): Promise<Answer<T>> =>
  call<T>(send, account, `/api/${side}/manufacturing/${encodeURIComponent(store)}/${encodeURIComponent(id)}`, "POST", step);

// ---------- words ----------

export const offerWords: Record<Offer["status"], Words> = {
  new: ["بانتظار المصنع", "Waiting for the factory"], review: ["المصنع يراجع الطلب", "The factory is reviewing it"], ready: ["المصنع يجهّز السعر", "The factory is preparing a price"],
  quoted: ["وصل عرض السعر", "Quote received"], accepted: ["قُبل العرض", "Quote accepted"], production: ["قيد التصنيع", "In production"], completed: ["مكتمل", "Completed"],
  rejected: ["اعتذر المصنع", "Declined by the factory"], closed: ["مغلق", "Closed"],
};
export const batchWords: Record<Offer["batches"][number]["status"], Words> = {
  planned: ["مخطط لها", "Planned"], started: ["قيد التصنيع", "In production"], ready: ["جاهزة للتسليم", "Ready to hand over"], handed_over: ["سُلّمت، بانتظار تأكيد الاستلام", "Handed over, waiting for receipt"],
  received: ["استُلمت", "Received"], dropped: ["أُلغيت", "Dropped"],
};

/** A line of the history. What this list does not know is said in general, never with a code. */
export function eventWords({ action, detail }: Pick<TimelineLine, "action" | "detail">, lang: Locale): string {
  const batch = typeof detail.batch === "number" ? detail.batch : null, of: Words = batch ? [` (الدفعة ${batch})`, ` (batch ${batch})`] : ["", ""];
  const words: Record<string, Words> = {
    create: ["أُنشئت المسودة", "Draft created"], edit: ["عُدّلت المسودة", "Draft changed"], send: ["أُرسل الطلب", "Request sent"], withdraw: ["سُحب الطلب", "Request withdrawn"],
    accept: ["قُبل عرض السعر", "Quote accepted"], close: ["أُغلق الطلب لدى هذا المصنع", "Closed for this factory"], receive: ["استُلمت البضاعة", "Goods received"],
    complete: ["اكتمل الطلب", "Request completed"], end: ["أُنهي الطلب", "Request ended"], review: ["بدأت المراجعة", "Review started"], ready: ["جاهز للتسعير", "Ready to price"],
    quote: ["أُرسل عرض السعر", "Quote sent"], reject: ["اعتذر المصنع", "Declined by the factory"], plan: ["وُضعت خطة الإنتاج", "Production planned"], start: ["بدأت مرحلة", "A step started"],
    finish: ["انتهت مرحلة", "A step finished"], handover: ["سُلّمت البضاعة", "Goods handed over"],
  };
  return say(Object.hasOwn(words, action) ? words[action]! : ["تحديث على الطلب", "The request was updated"], lang) + say(of, lang);
}
/** The step of the plan that such a line is about. It stands apart from the words, because it may be in the other language. */
export const eventStep = ({ detail }: Pick<TimelineLine, "detail">, lang: Locale): string => shown(detail.name as Partial<Label> | undefined, lang);

export function stepRefusal(code: string, lang: Locale): string {
  const words: Record<string, Words> = {
    denied: ["لم تعد لديك صلاحية لهذه الخطوة. اطلبها من مالك المتجر.", "You no longer have the right to do this. Ask the store's owner for it."],
    missing: ["لم نجد هذا الطلب في متجرك.", "We could not find this request in your store."],
    stale: ["تغيّر الطلب قبل ضغطتك، فلم يحدث شيء.", "The request changed before you pressed, so nothing was done."],
    status: ["لم تعد هذه الخطوة ممكنة، لأن حالة الطلب تغيّرت.", "This step is not possible any more, because the request has moved on."],
    order: ["المرحلة التي قبلها لم تنتهِ بعد.", "The step before it is not finished yet."],
    busy: ["خط الإنتاج مشغول في هذه الأيام. اختر خطًا آخر أو أيامًا أخرى.", "This production line is busy on those days. Choose another line or other days."],
    expired: ["انتهت صلاحية هذا العرض. اطلب من المصنع عرضًا جديدًا.", "This quote has expired. Ask the factory for a new one."],
    under_way: ["ما زالت دفعة قيد التصنيع أو في الطريق إليك.", "A batch is still being made or on its way to you."],
    nothing_received: ["لم تستلم شيئًا من هذا الطلب بعد.", "Nothing of this request has been received yet."],
    invalid: ["لم يُحفظ شيء. صحّح الحقول المحددة.", "Nothing was saved. Correct the marked fields."],
    signed_out: ["انتهت جلستك. سجّل الدخول ثم أعد المحاولة.", "You are signed out. Sign in, then try again."],
    unconfirmed: ["انقطع الاتصال، ولا نعرف إن حُفظت الخطوة. أعد المحاولة، ولن تُحفظ مرتين.", "The connection was lost and we do not know whether this was saved. Try again; it is never saved twice."],
  };
  return say(Object.hasOwn(words, code) ? words[code]! : ["لم تُحفظ الخطوة. أعد المحاولة بعد قليل.", "This was not saved. Try again in a moment."], lang);
}
/** Only looking at the request again helps here. */
export const lookAgain = (code: string) => ["stale", "status", "order", "missing"].includes(code);
