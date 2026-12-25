import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MyOrder } from "../../../../../components/store/my-order";
import { openOrder, pageLanguage } from "../../../../../lib/order-page";
import { stateOf } from "../../../../../lib/payment";
import { readTracking } from "../../../../../lib/server/fulfilment";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await pageLanguage() === "en" ? "Souqak | Order details" : "سوقك | تفاصيل الطلب" };
}

/** W047 and W048. An order that is not paid has no store part yet: it goes to its payment. */
export default async function MyOrderPage({ params }: { params: Promise<{ order: string }> }) {
  const id = (await params).order;
  const { page, person } = await openOrder(id, "/account/orders/" + encodeURIComponent(id));
  const { order } = page;
  if (order && stateOf(order) !== "paid") redirect("/checkout/payment/" + order.id);
  // The order itself does not say why a store refused its part. Without that answer the page still shows the order.
  const track = person && order?.stores.some(({ status }) => status === "cancelled") ? await readTracking(person, order.id).catch(() => null) : null;
  const parts = track?.ok ? (track.value as { stores: { merchantId: string; declineReason: string | null }[] }).stores : [];
  return <MyOrder {...page} reasons={Object.fromEntries(parts.flatMap(({ merchantId, declineReason }) => declineReason ? [[merchantId, declineReason]] : []))} />;
}
