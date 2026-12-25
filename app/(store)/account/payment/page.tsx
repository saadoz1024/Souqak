import type { Metadata } from "next";
import { PaymentMethods } from "../../../../components/store/payment-methods";
import { openAccount, pageLanguage } from "../../../../lib/account-page";
import { paymentCompany, readMethods } from "../../../../lib/server/payment-methods";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await pageLanguage() === "en" ? "Souqak | Payment method" : "سوقك | طريقة الدفع" };
}

/** W049. */
export default async function PaymentMethodsPage() {
  const { page, person } = await openAccount("/account/payment");
  const read = person && await paymentCompany().then(company => readMethods(person, company)).catch(() => null);
  return <PaymentMethods {...page} box={read?.ok ? read.value : null} />;
}
