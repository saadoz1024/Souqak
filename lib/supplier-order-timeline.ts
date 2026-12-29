// What happened to one wholesale order, only from what the read of that order answers.
import type { WholesaleOrder } from "./supplier-orders.ts";

export type OrderEvent = {
  kind: "placed" | "accepted" | "parcel_made" | "parcel_shipped" | "shipped" | "received" | "cancelled";
  /** Null: it happened, and this read does not say when. Never filled in from another time. */
  at: string | null;
  parcel?: string;
};
type Known = Pick<WholesaleOrder, "stage" | "placedAt" | "receivedAt" | "parcels">;

// The order of the steps, for events with the same time.
const rank = { placed: 0, accepted: 1, parcel_made: 2, parcel_shipped: 3, shipped: 4, received: 5, cancelled: 6 };

/** Newest first. An event without a time stands where the rules of an order put it. */
export function orderEvents({ stage, placedAt, receivedAt, parcels }: Known): OrderEvent[] {
  // All stored times are UTC and equally long, so they sort as text.
  const packed: (OrderEvent & { at: string })[] = parcels.flatMap(({ number, madeAt, shippedAt }) => [
    { kind: "parcel_made" as const, at: madeAt, parcel: number },
    ...(shippedAt ? [{ kind: "parcel_shipped" as const, at: shippedAt, parcel: number }] : []),
  ]).sort((a, b) => compare(a.at, b.at) || rank[a.kind] - rank[b.kind] || compare(a.parcel, b.parcel));
  const left = stage === "shipped" || stage === "completed";
  const events: OrderEvent[] = [{ kind: "placed", at: placedAt }];
  // Nothing is packed before the order is accepted. A cancelled one may never have been, so it does not say so.
  if (stage !== "new" && stage !== "cancelled") events.push({ kind: "accepted", at: null });
  events.push(...packed);
  if (left && !parcels.some(parcel => parcel.shippedAt)) events.push({ kind: "shipped", at: null });
  if (stage === "completed") events.push({ kind: "received", at: receivedAt });
  if (stage === "cancelled") events.push({ kind: "cancelled", at: null });
  return events.reverse();
}

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
