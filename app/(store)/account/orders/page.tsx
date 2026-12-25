import type { Metadata } from "next";
import { MyOrders } from "../../../../components/store/my-orders";
import { openAccount, pageLanguage } from "../../../../lib/account-page";
import { askedOrders, canCancel, ordersAddress, pageSize, sentCodes } from "../../../../lib/my-account";
import { productPicture } from "../../../../lib/product-picture";
import { listOrders } from "../../../../lib/server/orders";
import { readOrderReturns } from "../../../../lib/server/returns";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await pageLanguage() === "en" ? "Souqak | My orders" : "سوقك | طلباتي" };
}

/** W046. */
export default async function MyOrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { tab, page: at } = askedOrders(await searchParams);
  const { page, person } = await openAccount(ordersAddress(tab, at));
  const read = person && await listOrders(person, { ...(tab !== "all" && { status: tab }), page: String(at), size: String(pageSize) }).catch(() => null);
  const list = read?.ok ? read.value : null;
  // Only the server knows whether the digital code of a part went out. Unread, the button stays and the server decides at the press.
  // One after the other, because all visitors share ten connections.
  const codes: Record<string, string[]> = {};
  for (const { id } of (list?.orders ?? []).filter(order => canCancel(order))) {
    const view = await readOrderReturns(person!, id).catch(() => null);
    codes[id] = view?.ok ? sentCodes(view.value) : [];
  }
  const slugs = (list?.orders ?? []).flatMap(({ stores }) => stores).flatMap(({ lines }) => lines).map(({ slug }) => slug);
  return <MyOrders {...page} list={list} tab={tab} codes={codes} pictures={Object.fromEntries(slugs.map(slug => [slug, productPicture(slug)]))} />;
}
