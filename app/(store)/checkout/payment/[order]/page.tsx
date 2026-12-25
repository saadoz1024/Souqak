import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PaymentPage } from "../../../../../components/store/payment";
import { openOrder, pageLanguage } from "../../../../../lib/order-page";
import { stateOf } from "../../../../../lib/payment";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await pageLanguage() === "en" ? "Souqak | Payment" : "سوقك | الدفع" };
}

/** W043. The payment company sends the person back to this address, whatever happened there. */
export default async function PaymentRoute({ params }: { params: Promise<{ order: string }> }) {
  const id = (await params).order;
  const { page } = await openOrder(id, "/checkout/payment/" + encodeURIComponent(id));
  if (page.order && stateOf(page.order) === "paid") redirect("/checkout/done/" + page.order.id);
  return <PaymentPage {...page} />;
}
