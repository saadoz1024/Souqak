// One order as its shopper sees it (W047, W048): the two things that may be done with a store's part, and the words.
import type { Locale } from "./catalog.ts";
import { call, type Reply } from "./checkout.ts";
import type { Order, PartStatus } from "./server/orders.ts";

type Send = (address: string, init?: RequestInit) => Promise<Response>;
type Words = readonly [ar: string, en: string];
export type Part = Order["stores"][number];

/** The steps of the approved page, in their order. A cancelled part has none of them. */
export const partSteps = ["new", "accepted", "shipped", "completed"] as const satisfies readonly PartStatus[];
export const partWords: Record<PartStatus, Words> = {
  unpaid: ["لم يُدفع بعد", "Not paid yet"], new: ["بانتظار التأكيد", "Awaiting confirmation"], accepted: ["قيد التجهيز", "Packing"],
  shipped: ["في الطريق إليك", "Out for delivery"], completed: ["مكتمل", "Completed"], cancelled: ["ملغى", "Cancelled"],
};

/** "27 December 2026", the same on the server and in the browser. `at` is a moment or a day. */
export const day = (at: string, lang: Locale) => new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB",
  { day: "numeric", month: "long", year: "numeric", timeZone: at.length === 10 ? "UTC" : "Asia/Riyadh" }).format(new Date(at));

const refusals = ["stale", "too_late", "state", "missing", "denied", "signed_out", "other_account", "unavailable"] as const;
export type PartProblem = typeof refusals[number] | "unconfirmed";
/** `order` is the order as it is now, when the answer has it. */
export type PartAnswer = { order: Order | null } | { problem: PartProblem };

function readPart(answer: Reply, order: (result: Record<string, unknown>) => unknown): PartAnswer {
  const { result, error } = answer?.body ?? {};
  if (answer?.status === 200 && result && typeof result === "object") return { order: (order(result as Record<string, unknown>) ?? null) as Order | null };
  // Only a refusal of our own server says that nothing was saved.
  return { problem: refusals.find(code => code === error) ?? "unconfirmed" };
}
const at = (id: string, act: string) => `/api/shopper/orders/${encodeURIComponent(id)}/${act}`;
const seen = ({ merchantId, revision }: Pick<Part, "merchantId" | "revision">) => ({ merchantId, revision });

/** Before the store has confirmed. Asked again, it is still one cancelled part. */
export const cancelPart = async (account: string, id: string, part: Pick<Part, "merchantId" | "revision">, send: Send = fetch) =>
  readPart(await call(send, account, at(id, "cancel"), seen(part)), ({ order }) => order);
/** "Order received", once. The answer is about the parcels, so the order is read again after it. */
export const receivePart = async (account: string, id: string, part: Pick<Part, "merchantId" | "revision">, send: Send = fetch) =>
  readPart(await call(send, account, at(id, "received"), seen(part)), () => null);

export type PartAct = "cancel" | "received";
export const doneBy: Record<PartAct, PartStatus> = { cancel: "cancelled", received: "completed" };

/**
 * What the person reads after a press. `now` is the order as it was read after it, null when that read did not come through.
 * A 200 is the server's word, so no second read can take it back. Without that word and without the order nobody knows yet, and
 * "it was not saved" would be a guess.
 */
export function pressWords(answer: PartAnswer, now: Pick<Order, "stores"> | null, act: PartAct, merchantId: string, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const problem = "problem" in answer ? answer.problem : null;
  const state = now?.stores.find(part => part.merchantId === merchantId)?.status;
  if (!problem || state === doneBy[act]) return act === "cancel"
    ? t("أُلغي الطلب.", "The order is cancelled.")
    : t("سجّلنا أن الطلب وصلك. شكرًا لك.", "It is saved that you received the order. Thank you.");
  // A changed order that cannot be read is just as unknown.
  if (!now && ["unconfirmed", "stale", "state"].includes(problem)) return act === "cancel"
    ? t("لا نعرف بعد هل أُلغي الطلب. انظر إلى حالته أولًا، قبل أن تحاول مرة أخرى.", "We do not know yet whether the order was cancelled. Look at the order first, before you try again.")
    : t("لا نعرف بعد هل سُجّل الاستلام. انظر إلى حالة الطلب أولًا، قبل أن تحاول مرة أخرى.", "We do not know yet whether it was saved that you received the order. Look at the order first, before you try again.");
  // The store has not confirmed it, as far as we know: a digital code of it can have gone out.
  if (act === "cancel" && problem === "too_late" && (!state || state === "new")) return t("لم يعد إلغاء هذا الطلب ممكنًا.", "This order cannot be cancelled any more.");
  return partProblemWords(problem, act, lang);
}

/** Why it did not happen. The order on the screen was read again before this is said. */
export function partProblemWords(problem: PartProblem, act: PartAct, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (problem) {
    case "stale": case "state": return t("تغيّر الطلب منذ أن رأيته. هذه حالته الآن.", "The order has changed since you saw it. This is how it stands now.");
    case "denied": return act === "cancel" ? t("لا يمكن لهذا الحساب إلغاء الطلبات.", "This account cannot cancel orders.") : t("لا يمكن لهذا الحساب تأكيد الاستلام.", "This account cannot confirm that an order was received.");
  }
  if (act === "received") return t("لم يُسجَّل الاستلام. حاول مرة أخرى.", "It was not saved that you received the order. Try again.");
  // Only a cancel can come too late.
  return problem === "too_late"
    ? t("أكّد المتجر هذا الطلب قبل قليل، فلم يعد إلغاؤه ممكنًا هنا.", "The store has just confirmed this order, so it cannot be cancelled here any more.")
    : t("لم يُلغَ الطلب. حاول مرة أخرى.", "The order was not cancelled. Try again.");
}
