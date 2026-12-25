import type { Metadata } from "next";
import { RequestMissing } from "../../../../../components/store/manufacturing-form";
import { SupplierRequestPage } from "../../../../../components/store/supplier-requests";
import { requestAddress } from "../../../../../lib/manufacturing";
import { readManufacturing } from "../../../../../lib/server/manufacturing";
import { requestTitle as title } from "../../../../../lib/supplier-requests";
import { openSupplierPage, readQuery, supplierMetadata, type Query } from "../../open-page";

export const dynamic = "force-dynamic";
export const generateMetadata = (): Promise<Metadata> => supplierMetadata(title);

/** One request: its quotes, accepting one, how far the goods are and what was received. */
export default async function RequestPage({ params, searchParams }: { params: Promise<{ request: string }>; searchParams: Query }) {
  const { request } = await params, asked = (await readQuery(searchParams)).get("store") ?? "", bare = "/supplier/manufacturing/" + encodeURIComponent(request);
  const door = await openSupplierPage({ current: "factories", title, path: bare, to: store => store ? requestAddress(store, request) : bare, asked, right: "supplier.manufacturing.read" });
  if (!("lang" in door)) return door.page;
  const { lang, member, business, frame, notice } = door, read = await readManufacturing("supplier", member, request);
  if (!read.ok && read.code === "missing") return frame(<RequestMissing lang={lang} store={business.id} />);
  if (!read.ok) return notice(read.code === "denied" ? "denied" : "failed");
  const may = (step: string) => business.permissions.includes("supplier.manufacturing." + step);
  return frame(<SupplierRequestPage key={read.value.id} lang={lang} owner={member.accountId} store={business.id} request={read.value}
    rights={{ write: may("write"), send: may("send"), accept: may("accept"), receive: may("receive") }} />);
}
