// The supplier's wholesale orders (S010, S011): the address of the list, the calls that move an order, and
// what the person reads.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";

export const stages = ["new", "being_prepared", "ready_to_ship", "shipped", "completed", "cancelled"] as const;
export type Stage = typeof stages[number];
export const pageSizes = ["10", "20", "50"];

export type OrderLine = {
  line: number; productId: string; nameAr: string; nameEn: string; optionAr: string | null; optionEn: string | null;
  quantity: number; unitPriceMinor: number; amountMinor: number;
};
/** One order as lib/server/fulfilment.ts answers it. The list has the same fields. */
export type WholesaleOrder = {
  id: string; number: string; quoteId: string; status: "new" | "accepted" | "shipped" | "completed" | "cancelled";
  stage: Stage; revision: string; placedAt: string; receivedAt: string | null;
  partner: { id: string; name: { ar: string; en: string } };
  deliveryAddress: string | null; itemsMinor: number; discountMinor: number; shippingMinor: number; totalMinor: number;
  declineReason: string | null; lines: OrderLine[]; parcels: { number: string; shippedAt: string | null; simulated?: boolean | undefined }[];
  /** The delivery company. "off": none is connected. A row of the list does not say it. */
  shipping?: "off" | "trial" | "on" | undefined;
};
export type OrderPage = { page: number; size: number; total: number; counts: Partial<Record<Stage, number>>; orders: WholesaleOrder[] };

/** `order` is the one whose details are open. */
export type OrderAddress = { search: string; stage: string; page: string; size: string; order: string };
const names = ["search", "stage", "page", "size", "order"] as const;

/** Reads the address. A value that the list does not know counts as not chosen, so an old link still opens. */
export function readAddress(params: URLSearchParams): OrderAddress {
  const [search, stage, page, size, order] = names.map(name => params.get(name)?.trim() ?? "") as [string, string, string, string, string];
  return {
    search: search.replace(/[\p{Cc}\p{Cs}\uFFFD]/gu, "").slice(0, 100).trim(),
    stage: (stages as readonly string[]).includes(stage) ? stage : "",
    page: /^[1-9][0-9]{0,4}$/.test(page) ? page : "1",
    size: pageSizes.includes(size) ? size : pageSizes[0]!,
    order: /^so-[0-9]{4}-[0-9]{5,}$/.test(order) ? order : "",
  };
}

/** The address after a change. Every change of the list but a page number starts again at page 1. */
export function listAddress(store: string, now: OrderAddress, change: Partial<OrderAddress>): string {
  const next = { ...now, page: "1", ...change };
  const params = new URLSearchParams({ store });
  for (const name of names)
    if (next[name] && !(name === "page" && next.page === "1") && !(name === "size" && next.size === pageSizes[0]))
      params.set(name, next[name]);
  return "/supplier/orders?" + params;
}

export const stageWords: Record<Stage, readonly [ar: string, en: string]> = {
  new: ["جديد", "New"],
  being_prepared: ["قيد التجهيز", "Being prepared"],
  ready_to_ship: ["جاهز للشحن", "Ready to ship"],
  shipped: ["تم الشحن", "Shipped"],
  completed: ["مكتمل", "Completed"],
  cancelled: ["ملغي", "Cancelled"],
};

/** "3 قطع", "350 قطعة" and "1 piece": the Arabic word changes with the number. */
export function countPieces(count: number, lang: Locale): string {
  const digits = count.toLocaleString("en-US");
  if (lang === "en") return `${digits} ${count === 1 ? "piece" : "pieces"}`;
  if (count === 1) return "قطعة واحدة";
  if (count === 2) return "قطعتان";
  const last = count % 100;
  return `${digits} ${last >= 3 && last <= 10 ? "قطع" : "قطعة"}`;
}

export const pieces = (order: WholesaleOrder) => order.lines.reduce((sum, line) => sum + line.quantity, 0);

export function money(minor: number, lang: Locale): string {
  const digits = (minor / 100).toLocaleString("en-US", { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 });
  return `${digits} ${lang === "ar" ? "ر.س" : "SAR"}`;
}

/** The day in Riyadh. */
export const day = (at: string, lang: Locale) => new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB",
  { day: "2-digit", month: "long", year: "numeric", timeZone: "Asia/Riyadh" }).format(new Date(at));

export type Step = "accept" | "pack" | "ship" | "decline";
export type Rights = { accept: boolean; ship: boolean; export: boolean };

/** What the server would take now from this person. It decides again. */
export function stepsOf({ stage, parcels, shipping }: Pick<WholesaleOrder, "stage" | "parcels" | "shipping">, rights: Rights): Step[] {
  const left = parcels.some(({ shippedAt }) => shippedAt), waits = parcels.some(({ shippedAt }) => !shippedAt);
  const open = stage === "new" || stage === "being_prepared" || stage === "ready_to_ship";
  return [
    ...(stage === "new" && rights.accept ? ["accept" as const] : []),
    ...(stage === "being_prepared" && shipping !== "off" && rights.ship ? ["pack" as const] : []),
    // With a parcel waiting, the server sends only that one and the rest stays: then everything is packed first.
    // Without a delivery company nothing can be packed: then only a parcel that waits can still go.
    ...((stage === "ready_to_ship" || stage === "being_prepared" && waits === (shipping === "off")) && rights.ship ? ["ship" as const] : []),
    ...(open && !left && rights.accept ? ["decline" as const] : []),
  ];
}

/** All but "failed" and "changed" are the server's own words. "changed": it refused because of a change, and nobody could read which. */
export type Refusal = "denied" | "missing" | "stale" | "state" | "delivery_off" | "changed" | "invalid" | "unconfirmed" | "signed_out" | "other_account" | "failed";
const refusals: ReadonlySet<string> = new Set(["denied", "missing", "stale", "state", "delivery_off", "invalid", "unconfirmed", "signed_out", "other_account"]);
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
  return found?.id === id && found.stage in stageWords ? found : null;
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

export type OrderFile = { filename: string; csv: string; rows: number; limited: boolean };
/** The server's file knows three states of its own, so only these two stages can be asked for. */
export const fileStage = (stage: string) => stage === "completed" || stage === "cancelled" ? stage : "";

export async function exportOrders(account: string, store: string, lang: Locale, { search, stage }: Pick<OrderAddress, "search" | "stage">, send: Send = fetch): Promise<OrderFile | Refusal> {
  try {
    const status = fileStage(stage);
    const response = await send(`/api/supplier/reports/${store}/orders-export`, {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...forAccount(account) },
      body: JSON.stringify({ language: lang, ...(search && { search }), ...(status && { status }) }), signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) return await refusalOf(response);
    const file = (await response.json().catch(() => null) as { result?: OrderFile } | null)?.result;
    return typeof file?.csv === "string" ? file : "failed";
  } catch {
    return "failed";
  }
}

export function refusalWords(refusal: Refusal, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (refusal) {
    case "denied": return t("ليست لديك صلاحية لهذا الإجراء. اطلبها من مالك المتجر.", "You do not have the right to do this. Ask the store's owner for it.");
    case "missing": return t("لم نجد هذا الطلب في متجرك.", "We could not find this order in your store.");
    case "stale": case "state": return t("تغيّر الطلب قبل أن تحفظ. هذه حالته الآن.", "The order changed before you saved. This is how it stands now.");
    case "changed": return t("تغيّر الطلب قبل أن تحفظ، وتعذّر تحميل حالته الآن. أغلقه ثم افتحه مرة أخرى.", "The order changed before you saved, and it could not be loaded just now. Close it, then open it again.");
    case "delivery_off": return t("لا توجد شركة شحن مرتبطة بعد. لم يتغير شيء.", "No delivery company is connected yet. Nothing changed.");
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
