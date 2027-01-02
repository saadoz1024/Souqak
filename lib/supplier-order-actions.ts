import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";
import { stageWords, type WholesaleOrder } from "./supplier-orders.ts";

export type Step = "accept" | "pack" | "ship" | "decline";
export type Rights = { accept: boolean; ship: boolean };

/** What the server would take now from this person. It decides again. */
export function stepsOf({ stage, parcels }: Pick<WholesaleOrder, "stage" | "parcels">, rights: Rights): Step[] {
  const left = parcels.some(({ shippedAt }) => shippedAt), waits = parcels.some(({ shippedAt }) => !shippedAt);
  const open = stage === "new" || stage === "being_prepared" || stage === "ready_to_ship";
  return [
    ...(stage === "new" && rights.accept ? ["accept" as const] : []),
    ...(stage === "being_prepared" && rights.ship ? ["pack" as const] : []),
    // With a parcel waiting, the server sends only that one and the rest stays: then everything is packed first.
    ...((stage === "ready_to_ship" || stage === "being_prepared" && !waits) && rights.ship ? ["ship" as const] : []),
    ...(open && !left && rights.accept ? ["decline" as const] : []),
  ];
}

/** All but "failed" and "changed" are the server's own words. "changed": it refused because of a change, and nobody could read which. */
export type Refusal = "denied" | "missing" | "stale" | "state" | "changed" | "invalid" | "unconfirmed" | "signed_out" | "other_account" | "failed";
const refusals: ReadonlySet<string> = new Set(["denied", "missing", "stale", "state", "invalid", "unconfirmed", "signed_out", "other_account"]);
export type Attempt = { action: Step; key: string; revision: string; reason?: string };
type Send = (address: string, init: RequestInit) => Promise<Response>;

async function refusalOf(response: Response): Promise<Refusal> {
  const error = (await response.json().catch(() => null) as { error?: unknown } | null)?.error;
  if (typeof error === "string" && refusals.has(error)) return error as Refusal;
  // Without an answer of ours, as from a proxy (502, 504), nobody knows whether it was saved.
  return response.status >= 500 && !error ? "unconfirmed" : "failed";
}

async function orderOf(response: Response, id: string): Promise<WholesaleOrder | null> {
  const found = (await response.json().catch(() => null) as { result?: WholesaleOrder } | null)?.result;
  return found?.id === id && found.stage in stageWords && /^\d+$/.test(found.revision) ? found : null;
}

const at = (store: string, id: string) => `/api/supplier/orders/${store}/${id}`;

/** One step of one order. The same `attempt` sent again changes nothing twice: the server knows its key. */
export async function moveOrder(account: string, store: string, id: string, attempt: Attempt, send: Send = fetch): Promise<WholesaleOrder | Refusal> {
  try {
    const response = await send(at(store, id), {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...forAccount(account) },
      body: JSON.stringify(attempt), signal: AbortSignal.timeout(20_000),
    });
    return response.ok ? await orderOf(response, id) ?? "unconfirmed" : await refusalOf(response);
  } catch {
    return "unconfirmed";
  }
}

/** The order as it stands now, or null when it cannot be read. */
export async function readOrder(account: string, store: string, id: string, send: Send = fetch): Promise<WholesaleOrder | null> {
  try {
    const response = await send(at(store, id), { credentials: "same-origin", cache: "no-store", headers: forAccount(account), signal: AbortSignal.timeout(20_000) });
    return response.ok ? await orderOf(response, id) : null;
  } catch {
    return null;
  }
}

/**
 * Takes one step. `order`: how it stands now, where the server has just said so. `late`: the words for the list, when the order
 * was closed before the answer came. `open` is asked last, because it can be closed for as long as an answer is on its way.
 */
export async function takeStep(account: string, store: string, { id, number }: Pick<WholesaleOrder, "id" | "number">, attempt: Attempt, lang: Locale, open: () => boolean, send: Send = fetch)
  : Promise<{ order: WholesaleOrder; refusal: null; late: "" } | { order: WholesaleOrder | null; refusal: Refusal; late: string }> {
  const answer = await moveOrder(account, store, id, attempt, send);
  if (typeof answer !== "string") return { order: answer, refusal: null, late: "" };
  const changed = answer === "stale" || answer === "state", order = changed ? await readOrder(account, store, id, send) : null;
  const refusal = changed && !order ? "changed" : answer;
  return { order, refusal, late: open() ? "" : lateWords(number, refusal, lang) };
}

export function refusalWords(refusal: Refusal, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (refusal) {
    case "denied": return t("ليست لديك صلاحية لهذا الإجراء. اطلبها من مالك المتجر.", "You do not have the right to do this. Ask the store's owner for it.");
    case "missing": return t("لم نجد هذا الطلب في متجرك.", "We could not find this order in your store.");
    case "stale": case "state": return t("تغيّر الطلب قبل أن تحفظ. هذه حالته الآن.", "The order changed before you saved. This is how it stands now.");
    case "changed": return t("تغيّر الطلب قبل أن تحفظ، وتعذّر تحميل حالته الآن. أغلقه ثم افتحه مرة أخرى.", "The order changed before you saved, and it could not be loaded just now. Close it, then open it again.");
    case "invalid": return t("لم يقبل النظام هذا التغيير. راجع ما كتبته ثم حاول مرة أخرى.", "This change was not accepted. Check what you wrote, then try again.");
    case "unconfirmed": return t("انقطع الاتصال، وقد يكون التغيير حُفظ. أعد المحاولة: لن يُنفّذ مرتين.",
      "The connection broke, so the change may have been saved. Try again: it will not be done twice.");
    case "signed_out": return t("انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", "Your session has ended. Sign in, then try again.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "Another account is signed in on this browser now.");
    case "failed": return t("تعذّر تنفيذ ذلك الآن، ولم يتغير شيء. حاول مرة أخرى.", "This did not work just now. Nothing changed. Try again.");
  }
}
/** The same in the list, about an order that is closed: by its number, and without what only the open order shows. */
export function lateWords(number: string, refusal: Refusal, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, look = t(" افتحه لترى حالته الآن.", " Open it to see how it stands now.");
  const words = refusal === "stale" || refusal === "state" || refusal === "changed" ? t("تغيّر الطلب قبل أن تحفظ.", "The order changed before you saved.") + look
    : refusal === "unconfirmed" ? t("انقطع الاتصال، وقد يكون التغيير حُفظ.", "The connection broke, so the change may have been saved.") + look
      : refusalWords(refusal, lang);
  // The two marks do in a text what <bdi> does on a page: without them the # of the number stands on its wrong side in Arabic.
  return t("الطلب ", "Order ") + "\u2068" + number + "\u2069: " + words;
}
