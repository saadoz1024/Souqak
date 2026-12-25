// A vendor asks for a time with a model. A request only waits: who confirms it, what cancelling means and whether it has
// a price are not decided, so nothing here confirms, cancels, charges or tells anybody. The rules are in
// db/migrations/2027-01-09-booking.sql. Server only.
import { permits } from "../membership.ts";
import { closed } from "./access-switches.ts";
import type { Label } from "./business-profile.ts";
import { isKey } from "./own-records.ts";
import { readPaging } from "./reports.ts";
import type { App, Member } from "./request.ts";
import { ask, fields, invalid, isId, oneOf, optional, refuse, serve, words, type Result } from "./service.ts";

/** Everything a page shows is in this time zone. `startsAt` is UTC. */
const timeZone = "Asia/Riyadh";
export type ModelTimes = {
  month: string; timeZone: typeof timeZone;
  /** Only days that have a time which is not past. */
  days: { date: string; times: { id: string; startsAt: string; time: string; free: boolean }[] }[];
};
export type Booking = {
  id: string; provider: { id: string; name: Label }; startsAt: string; session: "fashion" | "products" | "ads";
  notes: string | null; state: "waiting"; requestedAt: string;
};
export type Bookings = { items: Booking[]; total: number; page: number; size: number };

const stopped = (member: Member, permission: string) => closed("booking")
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

/** `taken` when somebody else was faster. The same `key` again answers with the request that was saved. */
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

/** Closed until Souqak's owner says who confirms a booking and what cancelling means. */
export async function decideBooking(member: Member, action: unknown): Promise<Result<never>> {
  const no = stopped(member, "vendor.booking.request");
  if (no) return no;
  const step = oneOf(["confirm", "cancel"])(action);
  return "error" in step ? invalid({ action: step.error }) : refuse("undecided");
}

const asMember = (request: Request, store: string) => (found: App) => found.who.member(request.headers, store);

/** Under /api/vendor/services/{store}/model/{id}/times and /bookings. Only models can be booked. */
export function modelBooking(app: App | null, request: Request, store: string, kind: string, model: string, part: "times" | "bookings") {
  const id = kind === "model" ? model : undefined;
  return serve(app, request, asMember(request, store), part === "times"
    ? { GET: { takes: ["month"], run: (member, { month }) => modelTimes(member, id, month) } }
    : { POST: { takes: Object.keys(checks), run: (member, input) => requestBooking(member, id, input) } });
}

/** Under /api/vendor/bookings/{store}, with /{id} for one of them. */
export function bookings(app: App | null, request: Request, store: string, id?: string) {
  return serve(app, request, asMember(request, store), id === undefined
    ? { GET: { takes: ["page", "size"], run: listBookings } }
    : { POST: { takes: ["action"], run: (member, { action }) => decideBooking(member, action) } });
}
