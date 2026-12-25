// The parcels with one product that are packed and wait for the shipping company: what "Print waybill" offers.
// Backend's listWaitingParcels finds them and checks vendor.order.read. Server only.
import type { ReadyParcel, ReadyParcels } from "../waybill.ts";
import { listWaitingParcels } from "./orders.ts";
import type { Member } from "./request.ts";

/** Newest first. A store with more of them than this is told that only the newest are shown. */
const pages = 4, size = 50;

export async function readyParcels(member: Member, product: string) {
  const list = (page: number) => listWaitingParcels(member, { product, page: String(page), size: String(size) });
  const first = await list(1);
  if (!first.ok) return first;
  // Backend lists the oldest first, so the newest are on the last page.
  const last = Math.ceil(first.value.total / size);
  const parcels: ReadyParcel[] = [];
  for (let page = last; page > Math.max(0, last - pages); page--) {
    const listed = page === 1 ? first : await list(page);
    if (!listed.ok) return listed;
    for (const { order, placedAt, number, simulated, lines, to } of listed.value.parcels.reverse())
      parcels.push({ order, placedAt, number, simulated, lines, to: { ...to, district: to.district ?? "", postalCode: to.postalCode ?? "" } });
  }
  return { ok: true, value: { parcels, more: last > pages } satisfies ReadyParcels } as const;
}
