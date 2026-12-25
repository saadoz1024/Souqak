import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OrderDone } from "../../../../../components/store/order-summary";
import { openOrder, pageLanguage } from "../../../../../lib/order-page";
import { stateOf } from "../../../../../lib/payment";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await pageLanguage() === "en" ? "Souqak | Payment successful" : "سوقك | تم الدفع بنجاح" };
}

/** W044. Only the server says that an order is paid: any other order goes to its payment. */
export default async function DonePage({ params }: { params: Promise<{ order: string }> }) {
  const id = (await params).order;
  const { page } = await openOrder(id, "/checkout/done/" + encodeURIComponent(id));
  if (page.order && stateOf(page.order) !== "paid") redirect("/checkout/payment/" + page.order.id);
  return <OrderDone {...page} />;
}
