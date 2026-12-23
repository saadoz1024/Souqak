import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { Basket } from "../../../components/store/basket-page";
import { publicSnapshot } from "../../../lib/dashboard-server";
import { visibleLabels } from "../../../lib/labels";
import { shownPicture } from "../../../lib/product-picture";
import { listAddresses } from "../../../lib/server/addresses";
import { shopVisitor } from "../../../lib/visitor";

export const dynamic = "force-dynamic";

const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Basket" : "سوقك | السلة" };
}

/** W036, and W037 when it is empty. */
export default async function BasketPage() {
  const [lang, sent] = [await locale(), await headers()];
  const [products, { visitor, person, basket }] = await Promise.all([
    publicSnapshot(sent).then(snapshot => snapshot.query(new URLSearchParams()).items).catch(() => null),
    shopVisitor(sent),
  ]);
  // Without the public list a guest's basket cannot be named, and must not look empty.
  if (!products) {
    return (
      <main style={{ padding: 48 }}>
        <p role="alert">{lang === "ar" ? "تعذّر تحميل السلة الآن. لم يُحذف منها شيء." : "The basket is temporarily unavailable. Nothing was removed from it."}</p>
        <a href="">{lang === "ar" ? "حاول مرة أخرى" : "Try again"}</a>
      </main>
    );
  }
  const book = person && await listAddresses(person).catch(() => null);
  const home = book?.ok ? book.value.addresses.find(({ isDefault }) => isDefault) : undefined;
  return <Basket lang={lang} products={products} visitor={visitor} first={basket}
    pictures={Object.fromEntries(products.map(({ slug, image }) => [slug, shownPicture(image)]))}
    categories={visibleLabels(products).categories}
    // "failed" is not "no address".
    address={!person ? null : !book?.ok ? "failed" : home ? [home.fullAddress, home.city].join(lang === "ar" ? "، " : ", ") : ""} />;
}
