// The supplier's wholesale orders (S010, S011): the address of the list and what the person reads.
import { pageSizes } from "./supplier-format.ts";

export const stages = ["new", "being_prepared", "ready_to_ship", "shipped", "completed", "cancelled"] as const;
export type Stage = typeof stages[number];

type OrderLine = {
  line: number; productId: string; nameAr: string; nameEn: string; optionAr: string | null; optionEn: string | null;
  quantity: number; unitPriceMinor: number; amountMinor: number;
};
/** One order as lib/server/fulfilment.ts answers it. The list has the same fields. */
export type WholesaleOrder = {
  id: string; number: string; quoteId: string; stage: Stage; revision: string; placedAt: string;
  partner: { id: string; name: { ar: string; en: string } };
  deliveryAddress: string | null; itemsMinor: number; discountMinor: number; shippingMinor: number; totalMinor: number;
  declineReason: string | null; lines: OrderLine[];
  /** When the trader confirmed that the goods arrived. */
  receivedAt: string | null;
  parcels: { number: string; madeAt: string; shippedAt: string | null }[];
};
export type OrderPage = { page: number; size: number; total: number; counts: Partial<Record<Stage, number>>; orders: WholesaleOrder[] };

/** `from` and `to` are days in Riyadh, both included. `order` is the one whose details are open. */
export type OrderAddress = { search: string; product: string; stage: string; from: string; to: string; page: string; size: string; order: string };
const names = ["search", "product", "stage", "from", "to", "page", "size", "order"] as const;
const isDay = (value: string) => /^2[0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(value) && new Date(value + "T00:00:00Z").toJSON()?.slice(0, 10) === value;

/** Reads the address. A value that the list does not know counts as not chosen, so an old link still opens. */
export function readOrders(params: URLSearchParams): OrderAddress {
  const asked = Object.fromEntries(names.map(name => [name, params.get(name)?.trim() ?? ""])) as OrderAddress;
  const text = (value: string) => value.replace(/[\p{Cc}\p{Cs}\uFFFD]/gu, "").slice(0, 100).trim();
  const from = isDay(asked.from) ? asked.from : "";
  return {
    search: text(asked.search), product: text(asked.product),
    stage: (stages as readonly string[]).includes(asked.stage) ? asked.stage : "",
    // A last day before the first one is not used. The screen says so.
    from, to: isDay(asked.to) && asked.to >= from ? asked.to : "",
    page: /^[1-9][0-9]{0,4}$/.test(asked.page) ? asked.page : "1",
    size: pageSizes.includes(asked.size) ? asked.size : pageSizes[0]!,
    order: /^so-[0-9]{4}-[0-9]{5,}$/.test(asked.order) ? asked.order : "",
  };
}

/** The address after a change. Every change of the list but a page number starts again at page 1. */
export function ordersAddress(store: string, now: OrderAddress, change: Partial<OrderAddress>): string {
  const next = { ...now, page: "1", ...change }, params = new URLSearchParams({ store });
  const usual: Partial<OrderAddress> = { page: "1", size: pageSizes[0]! };
  for (const name of names) if (next[name] && next[name] !== usual[name]) params.set(name, next[name]);
  return "/supplier/orders?" + params;
}

export const stageWords: Record<Stage, readonly [ar: string, en: string]> = {
  new: ["جديد", "New"],
  being_prepared: ["قيد التجهيز", "Being prepared"],
  ready_to_ship: ["جاهز للشحن", "Ready to ship"],
  shipped: ["تم الشحن", "Shipped"],
  completed: ["مكتمل", "Completed"],
  cancelled: ["ملغي", "Cancelled"],
};

export const pieces = (order: WholesaleOrder) => order.lines.reduce((sum, line) => sum + line.quantity, 0);
