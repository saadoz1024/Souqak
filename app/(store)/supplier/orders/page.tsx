import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import type { HeaderData } from "../../../../components/store/dashboard";
import { SupplierChoice, SupplierFrame, SupplierNotice } from "../../../../components/store/supplier-frame";
import { SupplierOrders } from "../../../../components/store/supplier-orders";
import type { Locale } from "../../../../lib/catalog";
import { listSupplyOrders, readSellerOrder, type Answer } from "../../../../lib/server/fulfilment";
import { integrations } from "../../../../lib/server/integrations";
import { readQuote } from "../../../../lib/server/quotes";
import type { Member } from "../../../../lib/server/request";
import { openSupplier, supplierHeader } from "../../../../lib/server/supplier-page";
import { listAddress, readAddress, type OrderAddress, type OrderPage, type WholesaleOrder } from "../../../../lib/supplier-orders";

export const dynamic = "force-dynamic";
const title = { ar: "الطلبات", en: "Orders" };
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

/** S010 with S011 beside it. The store and the open order stand in the address. */
export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(name, value);
  const asked = params.get("store") ?? "", address = readAddress(params), lang = await locale();
  const here = asked ? listAddress(asked, address, { page: address.page }) : "/supplier/orders";
  const waiting: HeaderData = { products: null, categories: [], visitor: "closed", owner: null, first: null, here };
  return (
    <Suspense fallback={<SupplierFrame lang={lang} current="orders" header={waiting}><SupplierNotice lang={lang} kind="loading" title={title} /></SupplierFrame>}>
      <Content lang={lang} asked={asked} address={address} here={here} />
    </Suspense>
  );
}

const list = (member: Member, { search, stage, page, size }: OrderAddress) =>
  listSupplyOrders(member, { page, size, ...(search && { search }), ...(stage && { stage }) }) as Promise<Answer<OrderPage>>;

/** The open order, with what the trader wrote when asking for the quote. */
async function details(member: Member, id: string) {
  const read = await readSellerOrder(member, "supplier", id, integrations().delivery) as Answer<WholesaleOrder>;
  if (!read.ok) return { order: null, notes: null };
  // The notes belong to the quote, which needs a right of its own.
  const quote = await readQuote(member, "supplier", read.value.quoteId);
  return { order: read.value, notes: quote.ok ? quote.value.quote?.request?.notes || null : null };
}

async function Content({ lang, asked, address, here }: { lang: Locale; asked: string; address: OrderAddress; here: string }) {
  const sent = await headers();
  const door = await openSupplier(sent, asked, "supplier.order.read");
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(listAddress(door.business.id, address, { page: address.page }));
  const header = await supplierHeader(sent, door.kind, here);
  const frame = (content: React.ReactNode) =>
    <SupplierFrame lang={lang} current="orders" header={header} store={asked}>{content}</SupplierFrame>;
  if (door.kind === "choose") return frame(<SupplierChoice lang={lang} title={title} href="/supplier/orders" stores={door.stores} />);
  if (door.kind !== "open") return frame(<SupplierNotice lang={lang} kind={door.kind} title={title} />);

  const { member, business } = door;
  let found = await list(member, address);
  // Nothing is left of the last page: show the one before.
  if (found.ok) {
    const pages = Math.max(1, Math.ceil(found.value.total / found.value.size));
    if (found.value.page > pages) found = await list(member, { ...address, page: String(pages) });
  }
  // The counts of a search belong to the search. The four figures are about the whole store.
  const all = address.search ? await list(member, { ...address, search: "", stage: "", page: "1", size: "10" }) : found;
  if (!found.ok || !all.ok)
    return frame(<SupplierNotice lang={lang} kind={!found.ok && found.code === "denied" ? "denied" : "failed"} title={title} />);
  const open = address.order ? await details(member, address.order) : { order: null, notes: null };
  const may = (right: string) => business.permissions.includes(right);
  return frame(<SupplierOrders lang={lang} owner={member.accountId} store={business.id} storeName={business.name} address={address}
    list={found.value} figures={all.value.counts} order={open.order} notes={open.notes}
    rights={{ accept: may("supplier.order.accept"), ship: may("supplier.order.ship"), export: may("supplier.order.export") }} />);
}
