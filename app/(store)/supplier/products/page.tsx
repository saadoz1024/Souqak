import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import type { HeaderData } from "../../../../components/store/dashboard";
import { Products } from "../../../../components/store/products";
import { SupplierChoice, SupplierFrame, SupplierNotice } from "../../../../components/store/supplier-frame";
import type { Locale } from "../../../../lib/catalog";
import { listSupplierProducts } from "../../../../lib/server/products";
import { openSupplier, supplierHeader } from "../../../../lib/server/supplier-page";
import { listAddress, readAddress, type ListAddress } from "../../../../lib/vendor-products";

export const dynamic = "force-dynamic";
const base = "/supplier/products", title = { ar: "المنتجات", en: "Products" };
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

/** S009: the vendor's list with the supplier's figures and the minimum order. The store stands in the address. */
export default async function ProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(name, value);
  const asked = params.get("store") ?? "", address = readAddress(params, /^(in|out|low)$/), lang = await locale();
  const here = asked ? listAddress(asked, address, { page: address.page }, base) : base;
  const waiting: HeaderData = { products: null, categories: [], visitor: "closed", owner: null, first: null, here };
  return (
    <Suspense fallback={<SupplierFrame lang={lang} current="products" header={waiting}><SupplierNotice lang={lang} kind="loading" title={title} /></SupplierFrame>}>
      <Content lang={lang} asked={asked} address={address} here={here} />
    </Suspense>
  );
}

async function Content({ lang, asked, address, here }: { lang: Locale; asked: string; address: ListAddress; here: string }) {
  const sent = await headers();
  const door = await openSupplier(sent, asked, "supplier.catalog.read");
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(listAddress(door.business.id, address, { page: address.page }, base));
  const header = await supplierHeader(sent, door.kind, here);
  const frame = (content: React.ReactNode) => <SupplierFrame lang={lang} current="products" header={header} store={asked}>{content}</SupplierFrame>;
  if (door.kind === "choose") return frame(<SupplierChoice lang={lang} title={title} href={base} stores={door.stores} />);
  if (door.kind !== "open") return frame(<SupplierNotice lang={lang} kind={door.kind} title={title} />);

  const { member, business } = door;
  let found = await listSupplierProducts(member, address);
  // The stock filter needs a right of its own. Without it the list opens unfiltered.
  if (!found.ok && found.code === "denied" && address.stock) redirect(listAddress(business.id, address, { stock: "" }, base));
  // Nothing is left of the last page: show the one before.
  if (found.ok) {
    const pages = Math.max(1, Math.ceil(found.value.total / found.value.size));
    if (found.value.page > pages) found = await listSupplierProducts(member, { ...address, page: String(pages) });
  }
  if (!found.ok) return frame(<SupplierNotice lang={lang} kind={found.code === "denied" ? "denied" : "failed"} title={title} />);
  const may = (right: string) => business.permissions.includes(right), list = found.value;
  // `pictureId` is the first picture that the virus scan let through. The supplier's own people open it with ?as=, a draft's too.
  return frame(<Products lang={lang} owner={member.accountId} store={business.id} storeName={business.name} open={business.active}
    address={{ ...address, page: String(list.page) }} list={list} base={base}
    pictures={Object.fromEntries(list.items.map(({ id, pictureId }) => [id, pictureId && `/api/files/${pictureId}?as=${business.id}`]))}
    rights={{ write: may("supplier.catalog.write"), publish: may("supplier.catalog.publish"), delete: may("supplier.catalog.archive"), orders: false, figures: false }} />);
}
