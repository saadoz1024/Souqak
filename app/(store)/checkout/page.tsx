import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Checkout } from "../../../components/store/checkout";
import { publicSnapshot } from "../../../lib/dashboard-server";
import { visibleLabels } from "../../../lib/labels";
import { listAddresses } from "../../../lib/server/addresses";
import { payable, pieces, storedLines } from "../../../lib/shop-basket";
import { shopVisitor } from "../../../lib/visitor";

export const dynamic = "force-dynamic";

const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Shipping" : "سوقك | الشحن" };
}

/** W039, and W040 over it. */
export default async function CheckoutPage() {
  const [lang, sent] = [await locale(), await headers()];
  const [categories, { visitor, person, basket }] = await Promise.all([
    // Only the menu of the header needs the public list.
    publicSnapshot(sent).then(snapshot => visibleLabels(snapshot.query(new URLSearchParams()).items).categories).catch(() => []),
    shopVisitor(sent),
  ]);
  if (visitor === "out") redirect("/sign-in?next=%2Fcheckout");
  const book = person && await listAddresses(person).catch(() => null);
  const lines = basket && storedLines(basket, lang);
  return <Checkout lang={lang} categories={categories} visitor={visitor} owner={person?.accountId ?? null} count={lines && pieces(lines)}
    all={(lines ?? []).filter(payable).map(({ slug, optionId }) => ({ slug, optionId }))}
    book={book?.ok ? book.value.addresses : null} />;
}
