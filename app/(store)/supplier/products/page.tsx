import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SupplierChoice, SupplierFrame, SupplierNotice } from "../../../../components/store/supplier-frame";
import { SupplierInventory } from "../../../../components/store/supplier-inventory";
import type { Locale } from "../../../../lib/catalog";
import { listProducts } from "../../../../lib/server/products";
import { openSupplier } from "../../../../lib/server/supplier-page";
import { inventoryAddress, readInventory, stockFigures, type InventoryAddress } from "../../../../lib/supplier-inventory";

export const dynamic = "force-dynamic";
const title = { ar: "المنتجات", en: "Products" };
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

/** S009, the supplier's stock, to read. The store and the filters stand in the address. */
export default async function InventoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(name, value);
  const asked = params.get("store") ?? "", address = readInventory(params), lang = await locale();
  const here = asked ? inventoryAddress(asked, address, { page: address.page }) : "/supplier/products";
  return (
    <Suspense fallback={<SupplierFrame lang={lang} current="products" signedIn={false}><SupplierNotice lang={lang} kind="loading" title={title} /></SupplierFrame>}>
      <Content lang={lang} asked={asked} address={address} here={here} />
    </Suspense>
  );
}

async function Content({ lang, asked, address, here }: { lang: Locale; asked: string; address: InventoryAddress; here: string }) {
  const door = await openSupplier(await headers(), asked, "supplier.catalog.read");
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(inventoryAddress(door.business.id, address, { page: address.page }));
  const frame = (content: React.ReactNode) => <SupplierFrame lang={lang} current="products" signedIn={door.kind !== "closed" && door.kind !== "failed"} store={asked}>{content}</SupplierFrame>;
  if (door.kind === "choose") return frame(<SupplierChoice lang={lang} title={title} href="/supplier/products" stores={door.stores} />);
  if (door.kind !== "open") return frame(<SupplierNotice lang={lang} kind={door.kind} title={title} />);

  const { member, business } = door, { search, stock, page, size } = address;
  const list = (given: string) => listProducts(member, { search, stock, size, page: given });
  let found = await list(page);
  // Nothing is left of the last page: show the one before.
  if (found.ok) {
    const pages = Math.max(1, Math.ceil(found.value.total / found.value.size));
    if (found.value.page > pages) found = await list(String(pages));
  }
  const inStock = await listProducts(member, { stock: "in", size: "1" });
  if (!found.ok || !inStock.ok) return frame(<SupplierNotice lang={lang} kind={[found, inStock].some(one => !one.ok && one.code === "denied") ? "denied" : "failed"} title={title} />);
  const { all, outOfStock } = found.value.counts;
  // Who may see the products but not their stock gets no number at all, which would read as "nobody entered one".
  if (outOfStock === null) return frame(<SupplierNotice lang={lang} kind="denied" title={title} />);
  return frame(<SupplierInventory lang={lang} store={business.id} storeName={business.name} address={address}
    list={found.value} figures={stockFigures(all, outOfStock, inStock.value.total)} />);
}
