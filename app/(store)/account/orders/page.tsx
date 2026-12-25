import type { Metadata } from "next";
import { MyOrders } from "../../../../components/store/my-orders";
import { openAccount, pageLanguage } from "../../../../lib/account-page";
import { askedOrders, ordersAddress, pageSize } from "../../../../lib/my-account";
import { productPicture } from "../../../../lib/product-picture";
import { listOrders } from "../../../../lib/server/orders";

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
  const slugs = (list?.orders ?? []).flatMap(({ stores }) => stores).flatMap(({ lines }) => lines).map(({ slug }) => slug);
  return <MyOrders {...page} list={list} tab={tab} pictures={Object.fromEntries(slugs.map(slug => [slug, productPicture(slug)]))} />;
}
