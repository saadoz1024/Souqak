// A vendor asks for a time with a model, and Souqak's staff answer. A vendor never confirms or cancels: a price, who is told
// about an answer and what a vendor's own cancelling would mean are not decided. The rules are in
// db/migrations/2027-01-09-booking.sql and in the migration services-times. Server only.
import { permits, staffPermits } from "../membership.ts";
import { closed } from "./access-switches.ts";
import type { Label } from "./business-profile.ts";
import { isKey } from "./own-records.ts";
import { readPaging } from "./reports.ts";
import type { App, Member, Staff } from "./request.ts";
import { ask, fields, invalid, isId, isRevision, oneOf, optional, refuse, serve, words, type Errors, type Result } from "./service.ts";

/** Everything a page shows is in this time zone. `startsAt` is UTC. */
const timeZone = "Asia/Riyadh";
export type ModelTimes = {
  month: string; timeZone: typeof timeZone;
  /** Only days that have a time which is not past. */
  days: { date: string; times: { id: string; startsAt: string; time: string; minutes: number; free: boolean }[] }[];
};
const states = ["waiting", "confirmed", "declined", "cancelled"] as const;
export type BookingState = (typeof states)[number];
export type Booking = {
  id: string; provider: { id: string; name: Label }; startsAt: string; minutes: number; session: "fashion" | "products" | "ads";
  notes: string | null; state: BookingState; requestedAt: string; revision: string;
  /** Souqak's answer. Who of Souqak gave it stays there. A declined or cancelled request always has a reason. */
  decidedAt: string | null; reason: string | null;
};
/** `own`: the person asking works for that store, so somebody else decides. `stopped`: Souqak has stopped the store, so
 * "confirm" is refused until it is open again. */
export type StaffBooking = Booking & { storeId: string; storeAr: string; storeEn: string; decidedBy: string | null; own: boolean; stopped: boolean };
export type Bookings = { items: Booking[]; total: number; page: number; size: number };

/** With the services closed no name and no time of a model leaves here either. */
const stopped = (member: Member, permission: string) => closed("booking") ?? (permission === "vendor.booking.read" ? null : closed("services"))
  ?? (permits({ userId: member.accountId, merchantId: member.merchantId }, member.memberships, permission, member.merchantId)
    ? null : refuse("denied"));

/** `month` is written as 2027-01, in Riyadh. */
export async function modelTimes(member: Member, model: unknown, month: unknown): Promise<Result<ModelTimes>> {
  const no = stopped(member, "vendor.service.read");
  if (no) return no;
  if (!isId(model)) return refuse("missing");
  if (typeof month !== "string" || !/^20\d\d-(0[1-9]|1[0-2])$/.test(month))
    return invalid({ month: month === undefined ? "required" : "invalid" });
  return ask(member.query, "service_private.model_times($1,$2,$3::date)", [member.merchantId, model, `${month}-01`],
    answer => ({ month, timeZone, days: answer.days as ModelTimes["days"] }));
}

const checks = {
  key: (value: unknown) => value === undefined ? { error: "required" } as const
    : isKey(value) ? { value } : { error: "invalid" } as const,
  time: (value: unknown) => value === undefined ? { error: "required" } as const
    : isId(value) ? { value } : { error: "invalid" } as const,
  session: oneOf(["fashion", "products", "ads"]),
  notes: optional(words(1000, true)),
};

/** `taken` when somebody else was faster, `too_many` while as many requests of this store wait as souqak.booking_settings allows. The same `key` again answers with the request that was saved. */
export async function requestBooking(member: Member, model: unknown, input: Record<string, unknown>): Promise<Result<Booking>> {
  const no = stopped(member, "vendor.booking.request");
  if (no) return no;
  if (!isId(model)) return refuse("missing");
  const read = fields(input, checks);
  if (!read || "errors" in read) return invalid(read?.errors ?? {});
  const { key, time, session, notes = null } = read.value;
  return ask(member.query, "service_private.request_booking($1,$2,$3,$4,$5,$6::uuid)",
    [member.merchantId, model, time, session, notes, key], answer => answer.booking as Booking);
}

/** Of this store only, the newest first. */
export async function listBookings(member: Member, input: Record<string, unknown>): Promise<Result<Bookings>> {
  const no = stopped(member, "vendor.booking.read");
  if (no) return no;
  const paging = readPaging(input);
  if ("errors" in paging) return invalid(Object.fromEntries(Object.keys(paging.errors).map(name => [name, "invalid"])));
  return ask(member.query, "service_private.list_bookings($1,$2::integer,$3::integer)",
    [member.merchantId, paging.page, paging.size],
    ({ items, total, page, size }) => ({ items, total, page, size }) as Bookings);
}

/** All stores: the longest waiting first, the answered ones by their answer. */
export async function staffBookings(staff: Staff, input: Record<string, unknown>): Promise<Result<{ items: StaffBooking[]; total: number; page: number; size: number }>> {
  if (!staffPermits(staff.granted, "staff.booking.decide")) return refuse("denied");
  const { state = "waiting" } = input, paging = readPaging(input);
  const errors: Errors = "errors" in paging ? Object.fromEntries(Object.keys(paging.errors).map(name => [name, "invalid"])) : {};
  if (!states.includes(state as BookingState)) errors.state = "invalid";
  if (Object.keys(errors).length || "errors" in paging) return invalid(errors);
  return ask(staff.query, "service_private.staff_bookings($1,$2::integer,$3::integer)", [state, paging.page, paging.size],
    ({ items, total, page, size }) => ({ items: items as StaffBooking[], total: total as number, page: page as number, size: size as number }));
}

/** "confirm" and "decline" answer a request that waits, "cancel" takes a confirmed one back. The store reads the reason,
 * so "decline" and "cancel" need one. Both give the time free. `store_stopped`: no confirming while Souqak has stopped the store. Nobody is told: that is not decided. */
export async function decideBooking(staff: Staff, id: unknown, input: Record<string, unknown>): Promise<Result<Booking>> {
  if (!staffPermits(staff.granted, "staff.booking.decide")) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  const step = oneOf(["confirm", "decline", "cancel"])(input.action), { revision, reason } = input;
  const errors: Errors = "error" in step ? { action: step.error } : {};
  if (!isRevision(revision)) errors.revision = revision === undefined ? "required" : "invalid";
  const why = input.action === "confirm" ? (reason === undefined ? { value: null } : { error: "not_supported" } as const) : words(500, true)(reason);
  if ("error" in why && !("error" in step)) errors.reason = why.error;
  if (Object.keys(errors).length || "error" in why) return invalid(errors);
  return ask(staff.query, "service_private.decide_booking($1,$2::bigint,$3,$4)", [id, revision, input.action, why.value],
    answer => answer.booking as Booking);
}

const asMember = (request: Request, store: string) => (found: App) => found.who.member(request.headers, store);

/** Under /api/vendor/services/{store}/model/{id}/times and /bookings. Only models can be booked. */
export function modelBooking(app: App | null, request: Request, store: string, kind: string, model: string, part: "times" | "bookings") {
  const id = kind === "model" ? model : undefined;
  return serve(app, request, asMember(request, store), part === "times"
    ? { GET: { takes: ["month"], run: (member, { month }) => modelTimes(member, id, month) } }
    : { POST: { takes: Object.keys(checks), run: (member, input) => requestBooking(member, id, input) } });
}

/** Under /api/vendor/bookings/{store}. A store only reads: Souqak's staff answer. */
export function bookings(app: App | null, request: Request, store: string) {
  return serve(app, request, asMember(request, store), { GET: { takes: ["page", "size"], run: listBookings } });
}

/** Under /api/staff/bookings, with /{booking} for the answer. */
export function staffBookingRoutes(app: App | null, request: Request, id?: string) {
  return serve(app, request, found => found.who.staff(request.headers), id === undefined
    ? { GET: { takes: ["state", "page", "size"], run: staffBookings } }
    : { POST: { takes: ["action", "revision", "reason"], run: (staff, input) => decideBooking(staff, id, input) } });
}
