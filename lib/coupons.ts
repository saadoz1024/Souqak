// The coupons of a store: what the page reads, checks and sends. No words of a screen here.
import { digits, minorOf, riyals, settle, type Codes } from "./settings.ts";
import { call, type Answer, type Send } from "./vendor-documents.ts";

export const statuses = ["running", "scheduled", "draft", "stopped", "used_up", "ended"] as const;
export type Coupon = {
  id: string; name: string; code: string; kind: "percent" | "amount"; /** A whole percent, or halalas off the whole order. */ value: number; currency: "SAR";
  /** Days in Riyadh, both included. */
  startsOn: string; endsOn: string; minimumMinor: number | null; useLimit: number | null; personLimit: number | null; products: string[] | null;
  status: typeof statuses[number]; used: number; discountedMinor: number; revision: string;
};
export type CouponUse = { orderId: string; couponId: string; code: string; beforeMinor: number; discountMinor: number; afterMinor: number; usedAt: string; /** Given back, because the order was not completed. */ released: boolean };
/** What stands in the boxes. `value` is not drawn, but no coupon works without it. */
export type CouponForm = { name: string; code: string; kind: Coupon["kind"]; value: string; useLimit: string; startsOn: string; endsOn: string };
export type CouponBody = Pick<Coupon, "name" | "code" | "kind" | "value" | "currency" | "startsOn" | "endsOn"> & Partial<Record<"minimumMinor" | "useLimit" | "personLimit", number>> & { products?: string[] };

export const couponFormOf = (stored: Coupon | null, today: string): CouponForm => stored
  ? { name: stored.name, code: stored.code, kind: stored.kind, value: stored.kind === "percent" ? String(stored.value) : riyals(stored.value), useLimit: stored.useLimit === null ? "" : String(stored.useLimit), startsOn: stored.startsOn, endsOn: stored.endsOn }
  : { name: "", code: "", kind: "percent", value: "", useLimit: "", startsOn: today, endsOn: "" };

const count = (text: string, most: number) => { const plain = digits(text).trim(); return /^\d{1,10}$/.test(plain) && Number(plain) >= 1 && Number(plain) <= most ? Number(plain) : null; };
/** The rules of the server. What this page has no box for (a minimum, a limit for each customer, chosen products) stays as it is stored. */
export function readCoupon(form: CouponForm, stored: Coupon | null): { errors: Codes<CouponForm>; body?: undefined } | { errors?: undefined; body: CouponBody } {
  const name = form.name.trim(), code = form.code.trim().toUpperCase(), typed = form.value.trim().replace(/[%\u066A]$/, "");
  const value = form.kind === "percent" ? count(typed, 100) : minorOf(typed) || null, useLimit = form.useLimit.trim() ? count(form.useLimit, 2_147_483_647) : undefined;
  const errors: Codes<CouponForm> = {
    ...(!name ? { name: "required" } : name.length > 100 && { name: "long" }),
    ...(!code ? { code: "required" } : !/^[A-Z0-9$_-]{3,30}$/.test(code) && { code: "invalid" }),
    ...(!typed ? { value: "required" } : value === null && { value: form.kind }),
    ...(useLimit === null && { useLimit: "invalid" }),
    ...(!form.startsOn && { startsOn: "required" }),
    ...(!form.endsOn ? { endsOn: "required" } : form.endsOn < form.startsOn && { endsOn: "before_start" }),
  };
  if (Object.keys(errors).length || value === null) return { errors };
  const { minimumMinor, personLimit, products } = stored ?? {};
  return { body: { name, code, kind: form.kind, value, currency: "SAR", startsOn: form.startsOn, endsOn: form.endsOn, ...(useLimit && { useLimit }), ...(minimumMinor && { minimumMinor }), ...(personLimit && { personLimit }), ...(products && { products }) } };
}

export const canStart = ({ status }: Coupon) => status === "draft" || status === "stopped";
export const canStop = ({ status }: Coupon) => status === "running" || status === "scheduled" || status === "used_up";
/** Once a coupon was started, changing it needs the right to publish. */
export const canEdit = ({ status }: Coupon, may: { write: boolean; publish: boolean }) => may.write && (status === "draft" || may.publish);

const place = (store: string, coupon = "") => "/api/vendor/coupons/" + encodeURIComponent(store) + (coupon && "/" + encodeURIComponent(coupon));
const only = (answer: Answer<{ coupon: Coupon }>): Answer<Coupon> => answer.ok ? { ok: true, value: answer.value.coupon } : answer;

/** `key` belongs to one opened form. The server gives the same coupon for the same key, so a lost answer is simply asked for again. */
export async function createCoupon(account: string, store: string, key: string, coupon: CouponBody, send: Send = fetch): Promise<Answer<Coupon>> {
  const ask = async () => only(await call<{ coupon: Coupon }>(send, account, place(store), "POST", { key, coupon }));
  const sent = await ask();
  return !sent.ok && sent.code === "unconfirmed" ? ask() : sent;
}

export async function changeCoupon(account: string, store: string, stored: Coupon, action: "edit" | "start" | "stop", coupon?: CouponBody, send: Send = fetch): Promise<Answer<Coupon>> {
  const sent = await call<{ coupon: Coupon }>(send, account, place(store, stored.id), "POST", { action, revision: stored.revision, ...(coupon && { coupon }) });
  const fits = (now: Coupon) => action === "start" ? !canStart(now) : action === "stop" ? now.status === "stopped" : !!coupon
    && (["name", "code", "kind", "value", "startsOn", "endsOn"] as const).every(name => now[name] === coupon[name]) && now.useLimit === (coupon.useLimit ?? null);
  return settle(only(sent), async () => only(await call<{ coupon: Coupon }>(send, account, place(store, stored.id), "GET")), stored.revision, fits);
}
