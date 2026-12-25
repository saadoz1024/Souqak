import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FactoryRequests } from "../../../../components/store/factory-requests";
import { readRequests, requestsAddress, requestsQuery, requestsTitle as title, type Rows } from "../../../../lib/factory-requests";
import { listManufacturing } from "../../../../lib/server/manufacturing";
import { factoryMetadata, openFactoryPage, readQuery, type Query } from "../open-page";

export const dynamic = "force-dynamic";
export const generateMetadata = (): Promise<Metadata> => factoryMetadata(title);

/** F002: the requests that traders sent to this factory. */
export default async function RequestsPage({ searchParams }: { searchParams: Query }) {
  const params = await readQuery(searchParams), asked = params.get("store") ?? "", address = readRequests(params), path = "/factory/requests";
  const door = await openFactoryPage({ current: "requests", title, path, to: store => store ? requestsAddress(store, address, { page: address.page }) : path, asked, right: "factory.request.read" });
  if (!("lang" in door)) return door.page;
  const { lang, member, business, frame, notice } = door, listed = await listManufacturing("factory", member, requestsQuery(address));
  if (!listed.ok) return notice(listed.code === "denied" ? "denied" : "failed");
  const list = listed.value as Rows, pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  // A request that was withdrawn may have been the last one of the last page: show the one before.
  if (list.page > pages) redirect(requestsAddress(business.id, address, { page: String(pages) }));
  return frame(<FactoryRequests lang={lang} store={business.id} address={address} list={list} />);
}
