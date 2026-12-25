import type { Metadata } from "next";
import { StaffNotice } from "../../../../components/store/staff";
import { VendorReturns } from "../../../../components/store/vendor-returns";
import { inWords } from "../../../../lib/my-account";
import { askedReturns, returnsAddress, returnsSize, type Return, type StoreReturns } from "../../../../lib/returns";
import { listStoreReturns, readStoreReturn } from "../../../../lib/server/returns";
import { locale, openVendorPage } from "../open-page";

export const dynamic = "force-dynamic";

const title = { ar: "المرتجعات", en: "Returns" };

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | " + title.en : "سوقك | " + title.ar };
}

/** What shoppers ask to give back to one store. `?return=` opens one of them, for a link in a message. */
export default async function ReturnsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { store, status, page, open } = askedReturns(await searchParams);
  const opened = await openVendorPage({ current: "returns", title, path: "/vendor/returns", here: returnsAddress(store, { status, page, open }), asked: store });
  if (!("frame" in opened)) return opened.page;
  const { lang, member, business, frame } = opened;
  const read = await (open ? readStoreReturn(member, open) : listStoreReturns(member, { ...(status && { status }), page: String(page), size: String(returnsSize) })).catch(() => null);
  if (!read?.ok) return frame(<StaffNotice lang={lang} title={title} kind={read && (read.code === "denied" || read.code === "missing") ? "denied" : "failed"} />);
  const list = open ? { page: 1, size: returnsSize, total: 1, counts: {}, returns: [read.value as Return] } : read.value as StoreReturns;
  return frame(<VendorReturns lang={lang} owner={member.accountId} store={business.id} storeName={inWords(business.name.ar, business.name.en, lang)} list={list} status={status} open={open}
    rights={{ decide: business.permissions.includes("vendor.return.decide"), receive: business.permissions.includes("vendor.return.receive") }} />);
}
