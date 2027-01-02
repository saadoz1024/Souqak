import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SupplierChoice, SupplierFrame, SupplierNotice } from "../../../../components/store/supplier-frame";
import { SupplierOrders } from "../../../../components/store/supplier-orders";
import type { Locale } from "../../../../lib/catalog";
import { listSupplyOrders, readSellerOrder, supplyOrderExportFields, supplyOrderExportPermission } from "../../../../lib/server/fulfilment";
import { readOrderDocuments } from "../../../../lib/server/order-documents";
import { readQuote } from "../../../../lib/server/quotes";
import type { Member } from "../../../../lib/server/request";
import { openSupplier } from "../../../../lib/server/supplier-page";
import { ordersAddress, readOrders, type OrderAddress, type OrderPage, type WholesaleOrder } from "../../../../lib/supplier-orders";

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
  const asked = params.get("store") ?? "", address = readOrders(params), lang = await locale();
  const here = asked ? ordersAddress(asked, address, { page: address.page }) : "/supplier/orders";
  return (
    <Suspense fallback={<SupplierFrame lang={lang} current="orders" signedIn={false}><SupplierNotice lang={lang} kind="loading" title={title} /></SupplierFrame>}>
      <Content lang={lang} asked={asked} address={address} here={here} />
    </Suspense>
  );
}

async function list(member: Member, given: Record<string, string>): Promise<{ ok: true; value: OrderPage } | { ok: false; code: string }> {
  const found = await listSupplyOrders(member, Object.fromEntries(Object.entries(given).filter(([, value]) => value)));
  return found.ok ? { ok: true, value: found.value as OrderPage } : found;
}

async function Content({ lang, asked, address, here }: { lang: Locale; asked: string; address: OrderAddress; here: string }) {
  const door = await openSupplier(await headers(), asked, "supplier.order.read");
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(ordersAddress(door.business.id, address, { page: address.page }));
  const frame = (content: React.ReactNode, ordersTotal?: number) => <SupplierFrame lang={lang} current="orders" signedIn={door.kind !== "closed" && door.kind !== "failed"} store={asked} catalogHeader={door.kind === "open"} ordersTotal={ordersTotal}>{content}</SupplierFrame>;
  if (door.kind === "choose") return frame(<SupplierChoice lang={lang} title={title} href="/supplier/orders" stores={door.stores} />);
  if (door.kind !== "open") return frame(<SupplierNotice lang={lang} kind={door.kind} title={title} />);

  const { member, business } = door, { search, product, stage, from, to, page, size } = address;
  const wanted = { search, product, stage, from, to, size };
  let found = await list(member, { ...wanted, page });
  // Nothing is left of the last page: show the one before.
  if (found.ok) {
    const pages = Math.max(1, Math.ceil(found.value.total / found.value.size));
    if (found.value.page > pages) found = await list(member, { ...wanted, page: String(pages) });
  }
  // The counts follow the search, the product and the period. The four figures are about the whole store.
  const all = search || product || from || to ? await list(member, { size: "1" }) : found;
  if (!found.ok || !all.ok) return frame(<SupplierNotice lang={lang} kind={[found, all].some(one => !one.ok && one.code === "denied") ? "denied" : "failed"} title={title} />);
  const opened = address.order ? await readSellerOrder(member, "supplier", address.order) : null;
  // "missing" also stands for another store's order, and the page says so. Any other refusal is about the person or the server.
  if (opened && !opened.ok && opened.code !== "missing") return frame(<SupplierNotice lang={lang} kind={opened.code === "denied" ? "denied" : "failed"} title={title} />);
  const order = opened?.ok ? opened.value as WholesaleOrder : null;
  // The notes belong to the quote, which needs a right of its own. Without it the order is shown and the notes are not.
  const quote = order ? await readQuote(member, "supplier", order.quoteId) : null;
  const notes = quote?.ok ? (quote.value.quote as { request?: { notes?: string } | null } | null)?.request?.notes : null;
  // Only for an order of this store that was found. The order stays open whatever the answer is.
  const documents = order ? await readOrderDocuments(member, order.id) : "failed";
  const ordersTotal = Object.values(all.value.counts).reduce((total, count) => total + count, 0);
  const canExport = business.active && business.permissions.includes(supplyOrderExportPermission)
    && supplyOrderExportFields.some(field => business.permissions.includes(`${supplyOrderExportPermission}.${field}`));
  return frame(<SupplierOrders lang={lang} store={business.id} storeName={business.name} address={address}
    list={found.value} figures={all.value.counts} order={order} notes={notes || null} documents={documents}
    accountId={member.accountId} canExport={canExport}
    canAccept={business.active && business.permissions.includes("supplier.order.accept")}
    canShip={business.active && business.permissions.includes("supplier.order.ship")} />, ordersTotal);
}
