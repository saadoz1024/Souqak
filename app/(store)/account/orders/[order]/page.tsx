import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MyOrder } from "../../../../../components/store/my-order";
import { openOrder, pageLanguage } from "../../../../../lib/order-page";
import { stateOf } from "../../../../../lib/payment";
import { readTracking } from "../../../../../lib/server/fulfilment";
import { readOrderReturns } from "../../../../../lib/server/returns";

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
  const some = (state: string) => order?.stores.some(({ status }) => status === state);
  // The order itself does not say why a store refused its part, or that a new part cannot be cancelled any more. Without these answers the page still shows the order.
  const [track, back] = person && order ? await Promise.all([
    some("cancelled") ? readTracking(person, order.id).catch(() => null) : null,
    some("new") ? readOrderReturns(person, order.id).catch(() => null) : null,
  ]) : [];
  const parts = track?.ok ? (track.value as { stores: { merchantId: string; declineReason: string | null }[] }).stores : [];
  const open = back?.ok ? (back.value as { stores: { merchantId: string; canCancel: boolean }[] }).stores : [];
  return <MyOrder {...page} noCancel={open.filter(({ canCancel }) => !canCancel).map(({ merchantId }) => merchantId)} reasons={Object.fromEntries(parts.flatMap(({ merchantId, declineReason }) => declineReason ? [[merchantId, declineReason]] : []))} />;
}
