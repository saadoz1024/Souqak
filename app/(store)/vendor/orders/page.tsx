import type { Metadata } from "next";
import { Suspense } from "react";
import { VendorOrders } from "../../../../components/store/vendor-orders";
import { isOpen } from "../../../../lib/server/access-switches";
import { readSellerOrder, type Answer } from "../../../../lib/server/fulfilment";
import { integrations } from "../../../../lib/server/integrations";
import { searchStoreOrders } from "../../../../lib/server/store-orders";
import { listAddress, readAddress, type OrderDetails } from "../../../../lib/vendor-orders";
import { locale, openVendorPage, VendorNotice, waitingPage } from "../open-store-page";

export const dynamic = "force-dynamic";
const title = { ar: "الطلبات", en: "Orders" };

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | " + title.en : "سوقك | " + title.ar };
}

type Search = Promise<Record<string, string | string[] | undefined>>;

/** V011 with V012 beside it. The store and the open order stand in the address. */
export default async function OrdersPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={waitingPage(await locale(), "orders", title, "/vendor/orders")}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Search }) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(name, value);
  const asked = params.get("store") ?? "", address = readAddress(params);
  const open = await openVendorPage({ current: "orders", title, path: "/vendor/orders", asked,
    here: asked ? listAddress(asked, address, { page: address.page }) : "/vendor/orders" });
  if ("page" in open) return open.page;

  const { lang, member, business, frame } = open, { search, stage, days, size } = address;
  const list = (page: string) => searchStoreOrders(member, { page, size, ...(search && { search }), ...(stage && { stage }), ...(days && { days }) });
  let found = await list(address.page);
  // Nothing is left of the last page: show the one before.
  if (found.ok) {
    const pages = Math.max(1, Math.ceil(found.value.total / found.value.size));
    if (found.value.page > pages) found = await list(String(pages));
  }
  if (!found.ok) return frame(<VendorNotice lang={lang} kind={found.code === "denied" ? "denied" : "failed"} title={title} />);

  const read = address.order ? await readSellerOrder(member, "vendor", address.order, integrations().delivery) as Answer<OrderDetails> : null;
  const may = (right: string) => business.permissions.includes(right);
  // The file names customers, so the server refuses it until its owner opens such lists. Until then there is no button for it.
  return frame(<VendorOrders lang={lang} owner={member.accountId} store={business.id} storeName={business.name} address={address} list={found.value}
    order={read?.ok ? read.value : null} unread={!read || read.ok ? null : read.code === "missing" ? "missing" : "failed"}
    rights={{ accept: may("vendor.order.accept"), ship: may("vendor.order.ship"), export: may("vendor.order.export") && isOpen("customers") }} />);
}
