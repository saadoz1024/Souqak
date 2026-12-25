// The parcels with one product that are packed and wait for the shipping company: what "Print waybill" offers.
// This reads the store's accepted orders and keeps the ones that fit. listWaitingParcels in orders.ts answers the same
// in one question: the panel still has to move to it. Both functions check vendor.order.read themselves. Server only.
import type { ReadyParcel, ReadyParcels } from "../waybill.ts";
import { readSellerOrder, type Parcel } from "./fulfilment.ts";
import { listStoreOrders, type Stage, type StoreOrder } from "./orders.ts";
import type { Member } from "./request.ts";

/** Newest first. A store with more accepted orders than this is told that some are not looked at. */
const pages = 4, size = 50;

export async function readyParcels(member: Member, product: string) {
  const fit: StoreOrder[] = [];
  let more = false;
  for (let page = 1; page <= pages; page++) {
    const listed = await listStoreOrders(member, { status: "accepted", page: String(page), size: String(size) });
    if (!listed.ok) return listed;
    fit.push(...listed.value.orders.filter(order => order.lines.some(line => line.productId === product)));
    more = listed.value.total > page * size;
    if (!more) break;
  }
  const parcels: ReadyParcel[] = [];
  for (const { id } of fit) {
    const read = await readSellerOrder(member, "vendor", id);
    // Cancelled or gone since the list was read.
    if (!read.ok && read.code === "missing") continue;
    if (!read.ok) return read;
    const order = read.value as StoreOrder & { stage: Stage; parcels: Parcel[] };
    if (order.stage !== "ready_to_ship") continue;
    for (const parcel of order.parcels) {
      const lines = parcel.lines.flatMap(({ line, quantity }) => {
        const bought = order.lines.find(one => one.line === line);
        return bought ? [{ productId: bought.productId, nameAr: bought.nameAr, nameEn: bought.nameEn, optionAr: bought.optionAr, optionEn: bought.optionEn, quantity }] : [];
      });
      if (parcel.shippedAt || !lines.some(line => line.productId === product)) continue;
      // The address of the label itself: it leaves out the buyer's phone.
      const to = (parcel.label?.to ?? {}) as Record<string, unknown>;
      const text = (name: string) => typeof to[name] === "string" ? to[name] as string : "";
      parcels.push({ order: order.number, placedAt: order.placedAt, number: parcel.number, simulated: parcel.simulated, lines,
        to: { name: text("name") || [text("firstName"), text("lastName")].filter(Boolean).join(" "), address: text("fullAddress"), district: text("district"), city: text("city"), postalCode: text("postalCode"), country: text("country") } });
    }
  }
  return { ok: true, value: { parcels, more } satisfies ReadyParcels } as const;
}
