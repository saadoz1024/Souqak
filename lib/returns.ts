// Giving things back, as the browser sees it: the store's page (/vendor/returns) and the shopper's window on an order (W047).
import type { Locale } from "./catalog.ts";
import { call } from "./checkout.ts";
import { inWords, plainDigits, tell, type Told, type Tone } from "./my-account.ts";

type Send = (address: string, init?: RequestInit) => Promise<Response>;
type Words = readonly [ar: string, en: string];

export const returnStates = ["asked", "approved", "received", "closed", "refused", "withdrawn"] as const;
export type ReturnState = typeof returnStates[number];
export const reasons = ["damaged", "wrong_item", "not_as_described", "not_needed", "other"] as const;
export type Reason = typeof reasons[number];

export type ReturnLine = {
  line: number; quantity: number; bought: number;
  /** Written down by the store when it arrived. */
  good: number | null; damaged: number | null;
  nameAr: string; nameEn: string; optionAr: string | null; optionEn: string | null;
};
export type Return = {
  id: string; orderId: string; number: string; status: ReturnState; revision: string; reason: Reason; words: string | null; refusalReason: string | null;
  askedAt: string; decidedAt: string | null; receivedAt: string | null;
  /** Null until the store wrote down what arrived. The refund is simulated until a payment company is connected. */
  refundMinor: number | null;
  lines: ReturnLine[]; pictures: string[]; hiddenPictures?: number;
};
export type StoreReturns = { page: number; size: number; total: number; counts: Partial<Record<ReturnState, number>>; returns: Return[] };
/** One store's part of an own order. `left`: the pieces that were not asked back yet. */
export type ReturnPart = {
  merchantId: string; returnUntil: string | null; canReturn: boolean; lines: { line: number; bought: number; left: number }[] | null; returns: Return[];
};

const one = (result: Record<string, unknown>) => typeof result.id === "string" && Array.isArray(result.lines) ? result as unknown as Return : null;

// ---------------------------------------------------------------- The store

export const returnsSize = 20;
/** What stands in the address. Anything else is as if it were not there. */
export function askedReturns(params: Record<string, string | string[] | undefined>) {
  const text = (name: string) => typeof params[name] === "string" ? params[name] : "";
  const page = /^[1-9]\d{0,4}$/.test(text("page")) ? Number(text("page")) : 1;
  return { store: text("store"), status: returnStates.find(name => name === text("status")) ?? null, page, open: text("return") };
}
export function returnsAddress(store: string, { status = null, page = 1, open = "" }: { status?: ReturnState | null; page?: number; open?: string } = {}) {
  const query = new URLSearchParams({ ...(store && { store }), ...(status && { status }), ...(page > 1 && { page: String(page) }), ...(open && { return: open }) });
  return "/vendor/returns" + (query.size ? "?" + query : "");
}

const storeAt = (store: string, id: string) => `/api/vendor/returns/${encodeURIComponent(store)}/${encodeURIComponent(id)}`;
export type Step = { action: "approve" } | { action: "refuse"; reason: string } | { action: "receive"; lines: { line: number; good: number; damaged: number }[] };
export const stepReturn = async (account: string, store: string, { id, revision }: Pick<Return, "id" | "revision">, step: Step, send: Send = fetch) =>
  tell(await call(send, account, storeAt(store, id), { ...step, revision }), one, "unconfirmed");
export const readStoreReturn = async (account: string, store: string, id: string, send: Send = fetch) =>
  tell(await call(send, account, storeAt(store, id)), one, "failed");

/** The two counts of every line as they are typed. Null while one is no number, or both are more than what was asked back. Fewer may arrive. */
export function arrived(lines: Pick<ReturnLine, "line" | "quantity">[], typed: Record<number, { good: string; damaged: string }>) {
  const counts = lines.map(({ line, quantity }) => {
    const [good, damaged] = [typed[line]?.good, typed[line]?.damaged].map(text => /^\d{1,7}$/.test(plainDigits(text ?? "")) ? Number(plainDigits(text!)) : -1) as [number, number];
    return good >= 0 && damaged >= 0 && good + damaged <= quantity ? { line, good, damaged } : null;
  });
  return counts.every(count => count !== null) ? counts : null;
}

// ---------------------------------------------------------------- The shopper

const orderAt = (id: string) => `/api/shopper/orders/${encodeURIComponent(id)}/returns`;
const parts = ({ stores }: Record<string, unknown>) => Array.isArray(stores) ? stores as ReturnPart[] : null;
export const readOrderReturns = async (account: string, id: string, send: Send = fetch): Promise<Told<ReturnPart[]>> =>
  tell(await call(send, account, orderAt(id)), parts, "failed");
/** `key`: one for each opened form, so that a repeated request asks once. */
export const askReturn = async (account: string, id: string, asked: { key: string; merchantId: string; lines: { line: number; quantity: number }[]; reason: Reason; words: string }, send: Send = fetch) =>
  tell(await call(send, account, orderAt(id), { ...asked, words: asked.words.trim() || null }), one, "unconfirmed");
export const withdrawReturn = async (account: string, { id, revision }: Pick<Return, "id" | "revision">, send: Send = fetch) =>
  tell(await call(send, account, "/api/shopper/returns/" + encodeURIComponent(id), { revision }), one, "unconfirmed");

/** The pieces of every line as they are typed, "" being none. Null while one is no number or more than what is left, or nothing is chosen. */
export function wanted(lines: { line: number; left: number }[], typed: Record<number, string>) {
  const counts = lines.map(({ line, left }) => {
    const text = plainDigits(typed[line] ?? "") || "0", quantity = /^\d{1,7}$/.test(text) ? Number(text) : -1;
    return quantity >= 0 && quantity <= left ? { line, quantity } : null;
  });
  const chosen = counts.filter(count => count !== null && count.quantity > 0) as { line: number; quantity: number }[];
  return counts.every(count => count !== null) && chosen.length ? chosen : null;
}

// ---------------------------------------------------------------- Words

export const returnWords: Record<ReturnState, { words: Words; tone: Tone }> = {
  asked: { words: ["بانتظار رد المتجر", "Waiting for the store"], tone: "waiting" },
  approved: { words: ["تمت الموافقة", "Approved"], tone: "moving" },
  received: { words: ["وصل إلى المتجر", "At the store"], tone: "moving" },
  closed: { words: ["مكتمل", "Completed"], tone: "good" },
  refused: { words: ["مرفوض", "Refused"], tone: "bad" },
  withdrawn: { words: ["مسحوب", "Withdrawn"], tone: "quiet" },
};
export const reasonWords: Record<Reason, Words> = {
  damaged: ["وصل تالفًا", "It arrived damaged"], wrong_item: ["ليس المنتج الذي طُلب", "It is not what was ordered"],
  not_as_described: ["لا يطابق الوصف", "It is not as described"], not_needed: ["لم يعد مطلوبًا", "It is no longer needed"], other: ["سبب آخر", "Another reason"],
};
/** "MacBook Air, silver" */
export function goodsWords({ nameAr, nameEn, optionAr, optionEn }: Pick<ReturnLine, "nameAr" | "nameEn" | "optionAr" | "optionEn">, lang: Locale) {
  const option = inWords(optionAr, optionEn, lang);
  return inWords(nameAr, nameEn, lang) + (option && (lang === "ar" ? "، " : ", ") + option);
}
/** "MacBook Air, silver × 2" */
export const lineWords = (line: ReturnLine, lang: Locale) => goodsWords(line, lang) + " × " + line.quantity.toLocaleString("en-US");
