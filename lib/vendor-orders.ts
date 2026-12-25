// The orders of a vendor's store (V011, V012): the address of the list, the calls that move an order, and what the
// person reads. The supplier's orders in lib/supplier-orders.ts are the same kind of list, and lend their words for amounts.
import type { Locale } from "./catalog.ts";
import { buildingTypes, regions, serviceWords } from "./checkout.ts";
import { forAccount } from "./for-account.ts";
import type { AddressFields } from "./server/addresses.ts";
import type { Parcel } from "./server/fulfilment.ts";
import type { StoreOrder } from "./server/orders.ts";
import type { ListedOrder } from "./server/store-orders.ts";
import { countPieces, day, money, pageSizes } from "./supplier-orders.ts";

export { countPieces, day, money, pageSizes };
export type { ListedOrder };

export const stages = ["new", "being_prepared", "ready_to_ship", "shipped", "completed", "cancelled"] as const;
export type Stage = typeof stages[number];
/** What the drawing calls "in progress": accepted by the store and not yet received by the buyer. */
export const inProgress = ["being_prepared", "ready_to_ship", "shipped"] as const satisfies readonly Stage[];
/** Days back from today, today included. */
export const periods = ["1", "7", "30", "90", "365"] as const;

export const tabs = ["new", "in_progress", "completed", "cancelled"] as const;
export type Tab = typeof tabs[number];
/** The tab that a chosen stage belongs to, and "" for all orders. */
export const tabOf = (stage: string): Tab | "" =>
  (inProgress as readonly string[]).includes(stage) ? "in_progress" : (tabs as readonly string[]).includes(stage) ? stage as Tab : "";
export const countOf = (counts: Partial<Record<Stage, number>>, tab: Tab) =>
  (tab === "in_progress" ? inProgress : [tab]).reduce((sum, stage) => sum + (counts[stage] ?? 0), 0);

/** One order as GET and POST /api/vendor/orders/[store]/[order] answer it. */
/** shipping: the delivery company. "off": none is connected. */
export type OrderDetails = StoreOrder & { stage: Stage; declineReason: string | null; parcels: Parcel[]; shipping?: "off" | "trial" | "on" | undefined };

/** `stage` is a stage or "in_progress". `order` is the one whose details are open. */
export type OrderAddress = { search: string; stage: string; days: string; page: string; size: string; order: string };
const names = ["search", "stage", "days", "page", "size", "order"] as const;
export const isOrder = (id: string) => /^ord-[0-9]{6}-[0-9a-hjkmnp-tv-z]{8}$/.test(id);

/** Reads the address. A value that the list does not know counts as not chosen, so an old link still opens. */
export function readAddress(params: URLSearchParams): OrderAddress {
  const [search, stage, days, page, size, order] = names.map(name => params.get(name)?.trim() ?? "") as [string, string, string, string, string, string];
  return {
    search: search.replace(/[\p{Cc}\p{Cs}\uFFFD]/gu, "").slice(0, 100).trim(),
    stage: stage === "in_progress" || (stages as readonly string[]).includes(stage) ? stage : "",
    days: (periods as readonly string[]).includes(days) ? days : "",
    page: /^[1-9][0-9]{0,4}$/.test(page) ? page : "1",
    size: pageSizes.includes(size) ? size : pageSizes[0]!,
    order: isOrder(order) ? order : "",
  };
}

/** The address after a change. Every change of the list but a page number starts again at page 1. */
export function listAddress(store: string, now: OrderAddress, change: Partial<OrderAddress> = {}): string {
  const next = { ...now, page: "1", ...change };
  const params = new URLSearchParams({ store });
  for (const name of names)
    if (next[name] && !(name === "page" && next.page === "1") && !(name === "size" && next.size === pageSizes[0]))
      params.set(name, next[name]);
  return "/vendor/orders?" + params;
}

type Words = readonly [ar: string, en: string];
export const stageWords: Record<Stage | "in_progress", Words> = {
  new: ["جديد", "New"],
  in_progress: ["قيد التنفيذ", "In progress"],
  being_prepared: ["قيد التجهيز", "Being prepared"],
  ready_to_ship: ["جاهز للشحن", "Ready to ship"],
  shipped: ["تم الشحن", "Shipped"],
  completed: ["مكتمل", "Completed"],
  cancelled: ["ملغى", "Cancelled"],
};
export const periodWords: Record<typeof periods[number], Words> = {
  1: ["اليوم", "Today"],
  7: ["آخر 7 أيام", "Last 7 days"],
  30: ["آخر 30 يومًا", "Last 30 days"],
  90: ["آخر 90 يومًا", "Last 90 days"],
  365: ["آخر سنة", "Last year"],
};
/** The same words that the buyer chose from. */
export const deliveryWords: Record<string, Words> = serviceWords;
export const paymentWords: Record<StoreOrder["paymentMethod"], Words> = {
  card: ["بطاقة", "Card"],
  apple_pay: ["Apple Pay", "Apple Pay"],
  google_pay: ["Google Pay", "Google Pay"],
  paypal: ["PayPal", "PayPal"],
};
export const parcelWords: Record<Parcel["steps"][number]["step"], Words> = {
  label_created: ["جُهّز الطرد", "Parcel packed"],
  handed_over: ["سُلّم للشحن", "Handed over for shipping"],
  delivered: ["وصل إلى العميل", "Delivered to the customer"],
};

/** Where the parcels go, as the buyer wrote it. The phone stays out until the owner decides. */
export type Destination = Omit<AddressFields, "phone" | "shortAddress"> & { name: string; shortAddress?: string | null };
export const destination = ({ shipTo }: Pick<StoreOrder, "shipTo">) => shipTo as Destination;
/** The city and its region. A city with the name of its region, such as Riyadh, stands there once. */
export function place({ city, region }: Pick<Destination, "city" | "region">, lang: Locale): string {
  const around = regions[region]?.[lang === "ar" ? 0 : 1];
  return around && around !== city ? city + (lang === "ar" ? "، " : ", ") + around : city;
}
/** The buyer's own lines, then the building and the district, then the city and the post code, then the short code of the National Address. */
export function addressLines(to: Destination, lang: Locale): string[] {
  const kind = to.buildingType === "other" ? "" : buildingTypes[to.buildingType]?.[lang === "ar" ? 0 : 1] ?? "";
  return [to.fullAddress, [[kind, to.building].filter(Boolean).join(" "), to.district].filter(Boolean).join(" · "), [place(to, lang), to.postalCode].filter(Boolean).join(" "),
    to.shortAddress ? (lang === "ar" ? "العنوان الوطني المختصر: " : "Short National Address: ") + to.shortAddress : ""].filter(Boolean);
}

export const pieces = (lines: readonly { quantity: number }[]) => lines.reduce((sum, { quantity }) => sum + quantity, 0);
/** What the store's part cost before its discount code. The export's file calls the same amount "price". */
export const beforeDiscount = ({ totalMinor, discountMinor }: Pick<StoreOrder, "totalMinor" | "discountMinor">) => totalMinor + discountMinor;

/** The pieces of each line that are in no parcel yet. */
export function unpacked({ lines, parcels }: Pick<OrderDetails, "lines" | "parcels">): { line: number; quantity: number }[] {
  const packed = new Map<number, number>();
  for (const { line, quantity } of parcels.flatMap(parcel => parcel.lines)) packed.set(line, (packed.get(line) ?? 0) + quantity);
  return lines.map(({ line, quantity }) => ({ line, quantity: quantity - (packed.get(line) ?? 0) })).filter(({ quantity }) => quantity > 0);
}

/** Pieces as a person typed them, Arabic digits too. Nothing counts as 0, and null is no number from 0 to `most`. */
export function readPieces(typed: string, most: number): number | null {
  const digits = typed.trim().replace(/[٠-٩]/g, one => String(one.charCodeAt(0) - 0x660));
  return !digits ? 0 : /^[0-9]{1,6}$/.test(digits) && Number(digits) <= most ? Number(digits) : null;
}

export type Step = "accept" | "pack" | "ship" | "decline";
export type Rights = { accept: boolean; ship: boolean; export: boolean };

/** What the server would take now from this person, the next step first. It decides again. */
export function stepsOf({ stage, parcels, shipping }: Pick<OrderDetails, "stage" | "parcels" | "shipping">, rights: Rights): Step[] {
  const open = stage === "new" || stage === "being_prepared" || stage === "ready_to_ship";
  const left = parcels.some(({ shippedAt }) => shippedAt);
  // Without a delivery company no parcel can be made. One that is packed already can still go.
  const packs = shipping !== "off", sends = packs || parcels.some(({ shippedAt }) => !shippedAt);
  return [
    ...(stage === "new" && rights.accept ? ["accept" as const] : []),
    ...(stage === "being_prepared" && packs && rights.ship ? ["pack" as const] : []),
    // Without a parcel that waits the server packs the rest itself. With one it sends only that, and the rest stays.
    ...((stage === "ready_to_ship" || stage === "being_prepared") && sends && rights.ship ? ["ship" as const] : []),
    ...(open && !left && rights.accept ? ["decline" as const] : []),
  ];
}

/** All but "failed" and "changed" are the server's own words. "changed": it refused because of a change, and nobody could read which. */
export type Refusal = "denied" | "missing" | "stale" | "state" | "delivery_off" | "conflict" | "changed" | "invalid" | "unconfirmed" | "signed_out" | "other_account" | "failed";
const refusals: ReadonlySet<string> = new Set(["denied", "missing", "stale", "state", "delivery_off", "conflict", "invalid", "unconfirmed", "signed_out", "other_account"]);
export type Attempt = { action: Step; key: string; revision: string; reason?: string; lines?: { line: number; quantity: number }[] };
type Send = (address: string, init: RequestInit) => Promise<Response>;

async function refusalOf(response: Response): Promise<Refusal> {
  const error = (await response.json().catch(() => null) as { error?: unknown } | null)?.error;
  if (typeof error === "string" && refusals.has(error)) return error as Refusal;
  // Without an answer of ours, as from a proxy (502, 504), nobody knows whether it was saved.
  return response.status >= 500 && !error ? "unconfirmed" : "failed";
}

async function orderOf(response: Response, id: string): Promise<OrderDetails | null> {
  const found = (await response.json().catch(() => null) as { result?: OrderDetails } | null)?.result;
  return found?.id === id && (stages as readonly string[]).includes(found.stage) ? found : null;
}

const at = (store: string, id: string) => `/api/vendor/orders/${store}/${id}`;

/** One step of one order. The same `attempt` sent again changes nothing twice: the server knows its key. */
export async function moveOrder(account: string, store: string, id: string, attempt: Attempt, send: Send = fetch): Promise<OrderDetails | Refusal> {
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
export async function readOrder(account: string, store: string, id: string, send: Send = fetch): Promise<OrderDetails | null> {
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
export async function takeStep(account: string, store: string, { id, number }: Pick<StoreOrder, "id" | "number">, attempt: Attempt, lang: Locale, open: () => boolean, send: Send = fetch)
  : Promise<{ order: OrderDetails; refusal: null; late: "" } | { order: OrderDetails | null; refusal: Refusal; late: string }> {
  const answer = await moveOrder(account, store, id, attempt, send);
  if (typeof answer !== "string") return { order: answer, refusal: null, late: "" };
  const changed = answer === "stale" || answer === "state" || answer === "conflict", order = changed ? await readOrder(account, store, id, send) : null;
  const refusal = changed && !order ? "changed" : answer;
  return { order, refusal, late: open() ? "" : lateWords(number, refusal, lang) };
}

export type OrderFile = { filename: string; csv: string; rows: number; limited: boolean };
/** The file's own word for a stage. It knows no difference between being prepared and ready to ship. */
export const fileStatus = (stage: string) => stage === "in_progress" ? "processing" : stage === "being_prepared" || stage === "ready_to_ship" ? "accepted" : stage;

/** `from` and `to` are the days the list itself answered, so that the file holds the same period. */
export async function exportOrders(account: string, store: string, lang: Locale,
  { search, stage, from, to }: { search: string; stage: string; from: string | null; to: string | null }, send: Send = fetch): Promise<OrderFile | Refusal> {
  try {
    const status = fileStatus(stage);
    const response = await send(`/api/vendor/reports/${store}/orders-export`, {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...forAccount(account) },
      body: JSON.stringify({ language: lang, ...(search && { search }), ...(status && { status }), ...(from && to && { from, to }) }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) return await refusalOf(response);
    const file = (await response.json().catch(() => null) as { result?: OrderFile } | null)?.result;
    return typeof file?.csv === "string" ? file : "failed";
  } catch {
    return "failed";
  }
}

/** A product and its option in the language of the page, or in the only one they were written in: a missing name comes as "". */
export const lineWords = ({ nameAr, nameEn, optionAr, optionEn }: Pick<OrderDetails["lines"][number], "nameAr" | "nameEn" | "optionAr" | "optionEn">, lang: Locale) =>
  lang === "ar" ? { name: nameAr || nameEn, option: optionAr || optionEn || "" } : { name: nameEn || nameAr, option: optionEn || optionAr || "" };

export function refusalWords(refusal: Refusal, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (refusal) {
    case "denied": return t("ليست لديك صلاحية لهذا الإجراء. اطلبها من مالك المتجر.", "You do not have the right to do this. Ask the store's owner for it.");
    case "missing": return t("لم نجد هذا الطلب في متجرك.", "We could not find this order in your store.");
    case "stale": case "state": case "conflict": return t("تغيّر الطلب قبل أن تحفظ. هذه حالته الآن.", "The order changed before you saved. This is how it stands now.");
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
  const words = refusal === "stale" || refusal === "state" || refusal === "conflict" || refusal === "changed" ? t("تغيّر الطلب قبل أن تحفظ.", "The order changed before you saved.") + look
    : refusal === "unconfirmed" ? t("انقطع الاتصال، وقد يكون التغيير حُفظ.", "The connection broke, so the change may have been saved.") + look
      : refusalWords(refusal, lang);
  // The two marks do in a text what <bdi> does on a page: without them the # of the number stands on its wrong side in Arabic.
  return t("الطلب ", "Order ") + "\u2068" + number + "\u2069: " + words;
}
