import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { readSellerOrder } from "../../../../../lib/server/fulfilment";
import { integrations } from "../../../../../lib/server/integrations";
import { app } from "../../../../../lib/server/request";
import { isOrder, listAddress, readAddress } from "../../../../../lib/vendor-orders";
import { locale, openVendorPage } from "../../open-store-page";

export const dynamic = "force-dynamic";
const title = { ar: "تفاصيل الطلب", en: "Order details" };

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | " + title.en : "سوقك | " + title.ar };
}

/** The one store of this person that holds the order. Null when there is none or more than one, and then they choose. */
async function storeWith(order: string): Promise<string | null> {
  const sent = await headers();
  try {
    const running = await app();
    const mine = (await running?.who.businesses(sent) ?? []).filter(({ permissions }) => permissions.includes("vendor.order.read"));
    if (!running || mine.length < 2) return mine[0]?.id ?? null;
    const found = await Promise.all(mine.map(async ({ id }) => {
      const member = await running.who.member(sent, id);
      return member && (await readSellerOrder(member, "vendor", order, integrations().delivery)).ok ? [id] : [];
    }));
    const [first, second] = found.flat();
    return first && !second ? first : null;
  } catch {
    return null;
  }
}

/** The direct address of one order, for a link in a message. It opens V012 beside the list of its store. */
export default async function OrderPage({ params, searchParams }: {
  params: Promise<{ order: string }>; searchParams: Promise<{ store?: string | string[] }>;
}) {
  // A shown number is the id in capitals.
  const order = (await params).order.toLowerCase(), { store } = await searchParams;
  if (!isOrder(order)) notFound();
  const asked = typeof store === "string" ? store : await storeWith(order) ?? "";
  const path = "/vendor/orders/" + order;
  const open = await openVendorPage({ current: "orders", title, path, here: asked ? path + "?store=" + encodeURIComponent(asked) : path, asked });
  if ("page" in open) return open.page;
  redirect(listAddress(open.business.id, readAddress(new URLSearchParams({ order }))));
}
