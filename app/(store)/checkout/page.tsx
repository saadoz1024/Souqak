import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Checkout } from "../../../components/store/checkout";
import { publicSnapshot } from "../../../lib/dashboard-server";
import { visibleLabels } from "../../../lib/labels";
import { listAddresses, shortAddressRequired } from "../../../lib/server/addresses";
import { payable, pieces, storedLines } from "../../../lib/shop-basket";
import { shopVisitor } from "../../../lib/visitor";

export const dynamic = "force-dynamic";

const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

type Asked = { searchParams: Promise<{ step?: string | string[] }> };
const stepOf = async ({ searchParams }: Asked) => (await searchParams).step === "payment" ? "payment" as const : "shipping" as const;

export async function generateMetadata(asked: Asked): Promise<Metadata> {
  const [ar, en] = await stepOf(asked) === "payment" ? ["الدفع", "Payment"] : ["الشحن", "Shipping"];
  return { title: await locale() === "en" ? "Souqak | " + en : "سوقك | " + ar };
}

/** W039 and W040 over it. With ?step=payment W041 and W042. */
export default async function CheckoutPage(asked: Asked) {
  const [lang, sent, step] = [await locale(), await headers(), await stepOf(asked)];
  const [categories, { visitor, person, basket }] = await Promise.all([
    // Only the menu of the header needs the public list.
    publicSnapshot(sent).then(snapshot => visibleLabels(snapshot.query(new URLSearchParams()).items).categories).catch(() => []),
    shopVisitor(sent),
  ]);
  if (visitor === "out") redirect("/sign-in?next=" + encodeURIComponent(step === "payment" ? "/checkout?step=payment" : "/checkout"));
  const book = person && await listAddresses(person).catch(() => null);
  const lines = basket && storedLines(basket, lang);
  return <Checkout lang={lang} shortAddress={shortAddressRequired() ? "required" : "optional"} step={step} categories={categories} visitor={visitor} owner={person?.accountId ?? null} count={lines && pieces(lines)}
    all={(lines ?? []).filter(payable).map(({ slug, optionId }) => ({ slug, optionId }))}
    book={book?.ok ? book.value.addresses : null} />;
}
