import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SupplierRequests } from "../../../../components/store/supplier-requests";
import { listManufacturing } from "../../../../lib/server/manufacturing";
import { listAddress, listQuery, readList, requestsTitle as title, stages, type Rows } from "../../../../lib/supplier-requests";
import { openSupplierPage, readQuery, supplierMetadata, type Query } from "../open-page";

export const dynamic = "force-dynamic";
export const generateMetadata = (): Promise<Metadata> => supplierMetadata(title);
const path = "/supplier/manufacturing";

/** Every manufacturing request of this store. No picture was drawn for it. */
export default async function RequestsPage({ searchParams }: { searchParams: Query }) {
  const params = await readQuery(searchParams), asked = params.get("store") ?? "", address = readList(params, stages);
  const to = (store: string) => store ? listAddress(path, store, address, { page: address.page }) : path;
  const door = await openSupplierPage({ current: "factories", title, path, to, asked, right: "supplier.manufacturing.read" });
  if (!("lang" in door)) return door.page;
  const { lang, member, business, frame, notice } = door, listed = await listManufacturing("supplier", member, listQuery(address));
  if (!listed.ok) return notice(listed.code === "denied" ? "denied" : "failed");
  const list = listed.value as Rows, pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  // Nothing is left of the last page, for example after a draft was deleted: show the one before.
  if (list.page > pages) redirect(listAddress(path, business.id, address, { page: String(pages) }));
  return frame(<SupplierRequests lang={lang} store={business.id} address={address} list={list} mayWrite={business.permissions.includes("supplier.manufacturing.write")} />);
}
