// The notices of a delivery company: what a company needs besides the shape in shipping.ts, and the one
// way in for its notices. Server only. The table and the function that applies a notice are in the
// delivery migration.
//
// A real company is an object like testDeliveryCompany: check the signature over the raw body first, then
// translate the company's own words into trackingNotice().
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Query } from "./db.ts";
import { wrongSetting } from "./integrations.ts";
import { failed, refuse, send } from "./route.ts";
import { ask, type Result } from "./service.ts";
import { simulatedShippingCompany, type ShippingCompany, type Step } from "./shipping.ts";

/** What a company can report, and the step of a parcel that it stands for. "other" is everything else, such
 * as a failed attempt: it is kept, and moves nothing. */
const steps = {
  registered: "label_created",
  collected: "handed_over",
  in_transit: "handed_over",
  out_for_delivery: "handed_over",
  delivered: "delivered",
  other: null,
} as const satisfies Record<string, Step["step"] | null>;
export type TrackingState = keyof typeof steps;

export const stepOf = (state: TrackingState): Step["step"] | null => steps[state];

export type TrackingNotice = Readonly<{
  /** The company's name for the parcel: the tracking number that number() gave. */
  reference: string;
  state: TrackingState;
  /** When it happened, by the company's clock. ISO, in UTC. */
  at: string;
  /** The same event always has the same id, so that it counts once. */
  eventId: string;
}>;

export type DeliveryCompany = ShippingCompany & Readonly<{
  /** Also the {provider} in /api/delivery/{provider}/notice. */
  name: string;
  /** `raw` is the body exactly as it came. Null when the signature is wrong. Rejects when the signature is
   * right but the text cannot be read. */
  readNotice(headers: Headers, raw: Uint8Array): Promise<TrackingNotice | null>;
}>;

/** Whether `given` is the HMAC-SHA256 of the raw body, as 64 hex digits. */
export function isSigned(secret: string, raw: Uint8Array, given: string | null): boolean {
  if (!given || !/^[0-9a-f]{64}$/i.test(given)) return false;
  return timingSafeEqual(createHmac("sha256", secret).update(raw).digest(), Buffer.from(given, "hex"));
}

const isName = (value: unknown, limit: number): value is string =>
  typeof value === "string" && value.length <= limit && /^[\x21-\x7e]+$/.test(value);

/** The checked notice. Throws when a value is missing or wrong, without repeating it. */
export function trackingNotice({ reference, state, at, eventId }: Readonly<Record<string, unknown>>): TrackingNotice {
  // Only a time with its zone: without one it would mean the zone of this server.
  const time = typeof at === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(at)
    ? new Date(at) : null;
  if (!isName(reference, 64) || !isName(eventId, 200) || typeof state !== "string" || !Object.hasOwn(steps, state)
    || !time || Number.isNaN(time.getTime())) throw new Error("The notice cannot be read");
  return { reference, state: state as TrackingState, at: time.toISOString(), eventId };
}

// This computer or a neighbour in Compose: a name without a dot, 127.x or [::1].
const near = /^(?:localhost|\[::1\]|127(?:\.\d{1,3}){3}|[^.:[\]]+)$/;
const isNear = (address: string) => URL.canParse(address) && near.test(new URL(address).hostname);

export type DeliveryTestSettings = { noticeSecret: string };

/** The simulated company, with notices that a tester signs: the body is a TrackingNotice as JSON, and the
 * header x-souqak-signature is its HMAC-SHA256 in hex. `origin` is where the app is served. */
export function testDeliveryCompany({ noticeSecret }: DeliveryTestSettings, origin: string | undefined): DeliveryCompany {
  // In a public app its made-up parcels would look real to shoppers and stores.
  if (!isNear(origin ?? "")) throw wrongSetting("SOUQAK_DELIVERY", "can be test only while SOUQAK_ORIGIN is this computer");
  if (noticeSecret.length < 32) throw wrongSetting("SOUQAK_DELIVERY_NOTICE_SECRET", "must have at least 32 characters");
  return Object.freeze({
    ...simulatedShippingCompany,
    name: "test",
    async readNotice(headers: Headers, raw: Uint8Array) {
      if (!isSigned(noticeSecret, raw, headers.get("x-souqak-signature"))) return null;
      return trackingNotice(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)) ?? {});
    },
  });
}

/** Counts each event once and never moves a parcel back. `moved` is what the first copy of the event did,
 * so a repeated notice gets the same answer. "missing": no parcel of this company has that number. */
export function applyNotice(query: Query, company: string, notice: TrackingNotice): Promise<Result<{ moved: boolean }>> {
  return ask(query, "souqak.apply_delivery_notice($1,$2,$3,$4,$5,$6::timestamptz)",
    [company, notice.eventId, notice.reference, notice.state, stepOf(notice.state), notice.at],
    saved => ({ moved: saved.moved === true }));
}

/** The body as it came, or null when it is longer than `limit` bytes. */
async function readRaw(request: Request, limit: number): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > limit) {
      void reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** The whole way of one notice. The caller is a company and no person: it has no session and sends no
 * Origin, so stop() of route.ts does not fit. Its signature stands for both, and is checked before anything
 * in the body is read. The answer never says more than its status. `query` must carry no person. */
export async function takeNotice(request: Request, provider: string, company: ShippingCompany, query: Query,
  limit = 65_536): Promise<Response> {
  if (!("readNotice" in company) || company.name !== provider) return refuse(404, "missing");
  try {
    let notice: TrackingNotice | null;
    try {
      const raw = await readRaw(request, limit);
      if (!raw) return refuse(413, "too_large");
      notice = await (company as DeliveryCompany).readNotice(request.headers, raw);
    } catch {
      return refuse(400, "invalid");
    }
    if (!notice) return refuse(401, "denied");
    const result = await applyNotice(query, company.name, notice);
    if (result.ok) return send({ ok: true, value: { received: true } });
    // Not the fields of an "invalid" answer: the caller learns only the status.
    return "errors" in result ? refuse(400, "invalid") : send(result);
  } catch (error) {
    return failed(error);
  }
}
