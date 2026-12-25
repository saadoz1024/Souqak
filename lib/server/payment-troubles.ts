// Payments at a payment company that only a person can sort out: the list, and the two things staff can do about them here.
// The rules are in the migration of the payments. Nothing here moves money: it asks for a refund, which the worker sends. Server only.
import { staffPermits } from "../membership.ts";
import { call, invalid, refuse, type FieldError } from "./ledger.ts";
import type { Accounts, Staff } from "./request.ts";
import { failed, readJson, refuse as refuseRequest, send, stop } from "./route.ts";

type Worker = Pick<Staff, "granted" | "query">;

/** The newest 100 of each problem, all in one list. */
export async function listPaymentTroubles(staff: Worker) {
  if (!staffPermits(staff.granted, "staff.money.read")) return refuse("denied");
  return call(staff.query, "SELECT souqak.money_payment_troubles() AS answer", [], ({ troubles }) => ({ troubles }));
}

// What each step names. The longest of the three is the key of a refund, which holds the source of its money.
const needed = { again: ["key"], return: ["provider", "eventId"], elsewhere: ["key", "how"] } as const;
const isText = (value: unknown) => typeof value === "string" && value.trim().length > 0 && value.length <= 300;

/** `again`: ask once more for a refund that the company refused. `return`: send back an amount that is not the order's.
 *  `elsewhere`: the money of a refused refund went back another way, and `how`. The same step twice counts once. */
export async function solvePaymentTrouble(staff: Worker, input: Record<string, unknown>) {
  const { action, ...about } = input;
  if (action !== "again" && action !== "return" && action !== "elsewhere") return invalid({ action: action === undefined ? "required" : "invalid" });
  const names: readonly string[] = needed[action];
  if (!Object.keys(about).every(name => names.includes(name))) return invalid({ body: "not_supported" });
  const errors: Record<string, FieldError> = {};
  for (const name of names) if (!isText(about[name])) errors[name] = about[name] === undefined ? "required" : "invalid";
  if (Object.keys(errors).length) return invalid(errors);
  if (!staffPermits(staff.granted, "staff.money.manage")) return refuse("denied");
  if (action === "elsewhere") return call(staff.query, "SELECT souqak.money_refund_paid_elsewhere($1,$2) AS answer", [about.key, about.how], answer => answer.refund);
  return action === "again"
    ? call(staff.query, "SELECT souqak.money_refund_again($1) AS answer", [about.key], answer => answer.refund)
    : call(staff.query, "SELECT souqak.money_return_other_amount($1,$2) AS answer", [about.provider, about.eventId], answer => answer.refund);
}

/** Under /api/staff/money/payments. */
export function createPaymentTroubles(parts: Pick<Accounts, "who" | "origin">) {
  return async function paymentTroubles(request: Request): Promise<Response> {
    const stopped = stop(request, parts.origin, ["GET", "POST"]);
    if (stopped) return stopped;
    try {
      const input = request.method === "POST" ? await readJson(request, 4096) : null;
      const staff = await parts.who.staff(request.headers);
      if (!staff) return refuseRequest(401, "signed_out");
      if (input instanceof Response) return input;
      return send(input ? await solvePaymentTrouble(staff, input) : await listPaymentTroubles(staff));
    } catch (error) {
      return failed(error);
    }
  };
}
