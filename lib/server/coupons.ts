// Coupons: a store makes, edits, starts and stops them and sees their use. A shopper checks a code. Server only.
//
// Counting a use belongs to the order: the function that creates it calls souqak.use_coupon() in its own
// transaction, and souqak.release_coupon() where it gives the stock back. The rules, the rounding and the
// spelling of a code live in db/migrations/2026-12-24-15-coupons-reviews.sql, once.
import { permits, shopperPermits } from "../membership.ts";
import {
  ask, idList, invalid, isId, matching, no, oneOf, optional, pages, readFields, revision, serve, text, uuid, whole,
  type FieldError, type Rule,
} from "./coupons-reviews-http.ts";
import { refuse, type Result } from "./route.ts";
import type { Member, Person, Who } from "./request.ts";

export type Coupon = {
  id: string;
  name: string;
  code: string;
  kind: "percent" | "amount";
  /** A whole percent, or minor units that count once for the whole order. */
  value: number;
  currency: "SAR";
  /** Days in Riyadh, both included. */
  startsOn: string;
  endsOn: string;
  /** Null: no minimum, no limit, every product. */
  minimumMinor: number | null;
  useLimit: number | null;
  personLimit: number | null;
  products: string[] | null;
  status: (typeof statuses)[number];
  used: number;
  discountedMinor: number;
  revision: string;
};

export type CouponUse = {
  orderId: string;
  couponId: string;
  code: string;
  kind: Coupon["kind"];
  value: number;
  currency: "SAR";
  /** This store's lines in the order: before the coupon, what it took off, and what was left. */
  beforeMinor: number;
  discountMinor: number;
  afterMinor: number;
  usedAt: string;
  /** Given back, because the order was not completed. */
  released: boolean;
};

const statuses = ["draft", "scheduled", "running", "used_up", "ended", "stopped"] as const;
const actions = {
  edit: "vendor.coupon.write",
  start: "vendor.coupon.publish",
  stop: "vendor.coupon.publish",
} as const;

type Line = { slug: string; optionId: string | null };

// The field "lines" of the checkout, in the same form, so that the screens send one list to both.
const ticked: Rule<Line[]> = value => {
  const lines = Array.isArray(value) && value.length >= 1 && value.length <= 200 ? value.map(given => {
    const { slug, optionId = null, ...rest } = (given ?? {}) as Record<string, unknown>;
    return isId(slug) && !Object.keys(rest).length
      && (optionId === null || (typeof optionId === "string" && /^v-[a-z0-9-]{1,80}$/.test(optionId)))
      ? { slug, optionId } : null;
  }) : [null];
  return lines.includes(null) ? { error: "invalid" } : { value: lines as Line[] };
};

// JavaScript turns 30 February into 2 March, so the day must come back unchanged.
const day: Rule<string> = value => {
  const read = matching(/^20\d\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/)(value);
  return "error" in read || new Date(read.value).toISOString().startsWith(read.value) ? read : { error: "invalid" };
};

const limit = optional(whole(1, 2_147_483_647));
const couponRules = {
  name: text(100),
  // The database spells it, for the store and for the shopper alike.
  code: text(100),
  kind: oneOf("percent", "amount"),
  value: whole(1),
  currency: oneOf("SAR"),
  startsOn: day,
  endsOn: day,
  minimumMinor: optional(whole(1)),
  useLimit: limit,
  personLimit: limit,
  products: optional(idList(500)),
};

export function validateCoupon(input: unknown) {
  const read = readFields(input, couponRules);
  if (read.fields) return read;
  const { kind, value, startsOn, endsOn } = read.values;
  const fields: Record<string, FieldError> = {
    ...(kind === "percent" && value > 100 && { value: "invalid" }),
    ...(endsOn < startsOn && { endsOn: "before_start" }),
  };
  return Object.keys(fields).length ? { fields } : read;
}

function may(member: Member, permission: string) {
  const session = { userId: member.accountId, merchantId: member.merchantId };
  return permits(session, member.memberships, permission, member.merchantId);
}

/** `key` is a uuid that the form makes once. Sending it again gives the same coupon, never a second one. */
export async function createCoupon(member: Member, input: unknown): Promise<Result<{ coupon: Coupon }>> {
  const envelope = readFields(input, { key: uuid, coupon: (value: unknown) => ({ value }) });
  if (envelope.fields) return invalid(envelope.fields);
  const read = validateCoupon(envelope.values.coupon);
  if (read.fields) return invalid(read.fields);
  if (!may(member, "vendor.coupon.write")) return no("denied");
  return ask(member.query, "SELECT souqak.create_coupon($1::uuid,$2::jsonb) AS answer",
    [envelope.values.key, JSON.stringify(read.values)]);
}

/** Edit, start or stop. `revision` is the version the person was looking at. Editing a coupon that was started
 * also needs publish, which the database checks against the stored state. */
export async function changeCoupon(member: Member, id: unknown, input: unknown): Promise<Result<{ coupon: Coupon }>> {
  const envelope = readFields(input, {
    action: oneOf("edit", "start", "stop"), revision, coupon: optional((value: unknown) => ({ value })),
  });
  if (envelope.fields) return invalid(envelope.fields);
  const { action, coupon } = envelope.values;
  let fields: string | null = null;
  if (action === "edit") {
    const read = validateCoupon(coupon);
    if (read.fields) return invalid(read.fields);
    fields = JSON.stringify(read.values);
  } else if (coupon !== undefined) return invalid({ coupon: "not_supported" });
  if (!may(member, actions[action])) return no("denied");
  if (!isId(id)) return no("missing");
  return ask(member.query, "SELECT souqak.change_coupon($1,$2::bigint,$3,$4::jsonb) AS answer",
    [id, envelope.values.revision, action, fields]);
}

/** Newest first. `search` looks in the name and the code. */
export async function listCoupons(member: Member, input: unknown):
  Promise<Result<{ coupons: Coupon[]; total: number; page: number; size: number }>> {
  const read = readFields(input, { search: optional(text(100)), status: optional(oneOf(...statuses)), ...pages });
  if (read.fields) return invalid(read.fields);
  if (!may(member, "vendor.coupon.read")) return no("denied");
  const { search, status, page = 1, size = 10 } = read.values;
  return ask(member.query, "SELECT souqak.list_coupons($1,$2,$3::int,$4::int) AS answer",
    [search ?? null, status ?? null, page, size]);
}

export async function readCoupon(member: Member, id: unknown):
  Promise<Result<{ coupon: Coupon; history: unknown[] }>> {
  if (!may(member, "vendor.coupon.read")) return no("denied");
  if (!isId(id)) return no("missing");
  return ask(member.query, "SELECT souqak.read_coupon($1) AS answer", [id]);
}

/** The orders of this store that used a coupon, newest first. `search` looks in the order number and the code. */
export async function listCouponUses(member: Member, input: unknown):
  Promise<Result<{ uses: CouponUse[]; total: number; page: number; size: number }>> {
  const read = readFields(input, { coupon: optional(matching(/^c-[0-9a-f-]{1,60}$/)), search: optional(text(100)), ...pages });
  if (read.fields) return invalid(read.fields);
  if (!may(member, "vendor.coupon.read")) return no("denied");
  const { coupon, search, page = 1, size = 10 } = read.values;
  return ask(member.query, "SELECT souqak.list_coupon_uses($1,$2,$3::int,$4::int) AS answer",
    [coupon ?? null, search ?? null, page, size]);
}

/** What the code takes off this person's own basket right now. It saves and holds nothing. `lines` are the
 * ticked lines of the basket, or nothing for the whole basket. Prices never come from the browser. */
export async function checkCoupon(person: Person, input: unknown): Promise<Result<{
  discountMinor: number;
  currency: "SAR";
  lines: (Line & { discountMinor: number })[];
  coupons: { code: string; kind: Coupon["kind"]; value: number; discountMinor: number }[];
}>> {
  const read = readFields(input, { code: text(100), lines: optional(ticked) });
  if (read.fields) return invalid(read.fields);
  if (!shopperPermits(person.accountId, "shopper.coupon.use")) return no("denied");
  return ask(person.query, "SELECT souqak.check_coupon($1,$2::jsonb) AS answer",
    [read.values.code, JSON.stringify({ lines: read.values.lines })]);
}

/** Without `id`: the list and a new coupon. With it: one coupon, its history and its changes. */
export function createVendorCoupons(resolve: Who["member"], origin: string) {
  return async (request: Request, store: string, id?: string) => !isId(store) ? refuse(404, "missing")
    : serve(request, origin, ["GET", "POST"], headers => resolve(headers, store), (member, input) => {
      if (request.method === "GET") return id === undefined ? listCoupons(member, input) : readCoupon(member, id);
      return id === undefined ? createCoupon(member, input) : changeCoupon(member, id, input);
    }, { created: id === undefined });
}

export function createVendorCouponUses(resolve: Who["member"], origin: string) {
  return async (request: Request, store: string) => !isId(store) ? refuse(404, "missing")
    : serve(request, origin, ["GET"], headers => resolve(headers, store), listCouponUses);
}

export function createShopperCoupon(resolve: Who["person"], origin: string) {
  return (request: Request) => serve(request, origin, ["POST"], resolve, async (person, input) => {
    const result = await checkCoupon(person, input);
    if (result.ok || result.code !== "below_minimum") return result;
    // The screen says how much is missing.
    const { minimumMinor, basketMinor } = result as { minimumMinor?: number; basketMinor?: number };
    return refuse(409, result.code, { minimumMinor, basketMinor });
  });
}
