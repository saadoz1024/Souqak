// The commission page of a vendor: reading its two forms, sending them, and what an answer means. The rules stand on the
// server (lib/server/affiliates.ts and coupons.ts); what is refused here would be refused there as well.
import { plainDigits, today } from "./bookings.ts";
import { call, type Answer, type Send } from "./vendor-documents.ts";

/** Whole percent, from the server. */
export type Limits = { least: number; most: number };
export type Program = Limits & { rate: number | null; revision: string };

/** The percentage in the box, or null when it is none. Arabic digits and a percent sign are fine. */
export function readRate(text: string, { least, most }: Limits): number | null {
  const plain = plainDigits(text).replace(/[\s%٪]/g, "");
  return /^\d{1,3}$/.test(plain) && Number(plain) >= least && Number(plain) <= most ? Number(plain) : null;
}

export type CouponText = { name: string; code: string; kind: "percent" | "amount"; value: string; useLimit: string; startsOn: string; endsOn: string };
export type CouponErrors = Partial<Record<keyof CouponText, "required" | "invalid" | "too_long" | "taken" | "before_start" | "past">>;
export type CouponInput = { name: string; code: string; kind: "percent" | "amount"; value: number; currency: "SAR"; startsOn: string; endsOn: string; useLimit?: number };
export const noCoupon: CouponText = { name: "", code: "", kind: "percent", value: "", useLimit: "", startsOn: "", endsOn: "" };

/** An amount is written in riyals and kept in halalas. */
export function readCoupon(text: CouponText, now = new Date()): { coupon: CouponInput } | { errors: CouponErrors } {
  const errors: CouponErrors = {};
  const words = (name: "name" | "code") => {
    const value = text[name].trim();
    if (!value) errors[name] = "required"; else if (value.length > 100) errors[name] = "too_long";
    return value;
  };
  const name = words("name"), code = words("code"), { kind, startsOn, endsOn } = text;
  const given = plainDigits(text.value).replace(/[\s%٪]/g, "").replace("٫", ".");
  const amount = kind === "percent" ? /^\d{1,3}$/.test(given) ? Number(given) : 0
    : /^\d{1,7}(\.\d{1,2})?$/.test(given) ? Math.round(Number(given) * 100) : 0;
  if (!given) errors.value = "required"; else if (amount < 1 || kind === "percent" && amount > 100) errors.value = "invalid";
  const limit = plainDigits(text.useLimit).replace(/\s/g, "");
  if (limit && !/^[1-9]\d{0,8}$/.test(limit)) errors.useLimit = "invalid";
  if (!startsOn) errors.startsOn = "required";
  if (!endsOn) errors.endsOn = "required"; else if (startsOn && endsOn < startsOn) errors.endsOn = "before_start"; else if (endsOn < today(now)) errors.endsOn = "past";
  if (Object.keys(errors).length) return { errors };
  return { coupon: { name, code, kind, value: amount, currency: "SAR", startsOn, endsOn, ...(limit && { useLimit: Number(limit) }) } };
}

const program = (store: string) => "/api/vendor/affiliates/" + store, coupons = (store: string) => "/api/vendor/coupons/" + store;
/** After a lost answer the page asks the server what is kept, before it says anything. */
export async function saveRate(account: string, store: string, rate: number, revision: string, send: Send = fetch): Promise<Answer<Program>> {
  const answer = await call<Program>(send, account, program(store), "POST", { rate, revision });
  if (answer.ok || answer.code !== "unconfirmed") return answer;
  const kept = await call<Program>(send, account, program(store), "GET");
  return kept.ok && kept.value.rate === rate && kept.value.revision !== revision ? kept : answer;
}
export const readProgram = (account: string, store: string, send: Send = fetch) => call<Program>(send, account, program(store), "GET");

export type Coupon = { id: string; code: string; status: string; revision: string };
export type Kept = { coupon: Coupon };
/** `key` belongs to the opened form: the same key again answers with the same coupon and never makes a second one. */
export async function makeCoupon(account: string, store: string, key: string, coupon: CouponInput, send: Send = fetch): Promise<Answer<Kept>> {
  const once = () => call<Kept>(send, account, coupons(store), "POST", { key, coupon });
  const answer = await once();
  return answer.ok || answer.code !== "unconfirmed" ? answer : once();
}
/** From a draft to a code that shoppers can use. After a lost answer the server is asked what became of it. */
export async function startCoupon(account: string, store: string, { id, revision }: Coupon, send: Send = fetch): Promise<Answer<Kept>> {
  const address = coupons(store) + "/" + id, answer = await call<Kept>(send, account, address, "POST", { action: "start", revision });
  if (answer.ok || answer.code !== "unconfirmed") return answer;
  const kept = await call<Kept>(send, account, address, "GET");
  return kept.ok && kept.value.coupon.status !== "draft" ? kept : answer;
}
