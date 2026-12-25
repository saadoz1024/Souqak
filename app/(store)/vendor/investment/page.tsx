import type { Metadata } from "next";
import { Investment } from "../../../../components/store/investment";
import { StaffNotice } from "../../../../components/store/staff";
import { address, readFilter } from "../../../../lib/investment";
import { listEnquiries } from "../../../../lib/server/investor";
import { locale, openVendorPage } from "../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "الاستثمار في متجرك", en: "Investment in your store" };

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Investment" : "سوقك | الاستثمار" };
}

/** The investment requests that a store received (V033). */
export default async function InvestmentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams, asked = typeof query.store === "string" ? query.store : "", filter = readFilter(query);
  const opened = await openVendorPage({ current: "investment", title, path: "/vendor/investment", here: address(asked, filter), asked });
  if (!("frame" in opened)) return opened.page;
  const { lang, member, business, frame } = opened, { state, interest, page } = filter;
  const found = await listEnquiries(member, true, { ...(state && { state }), ...(interest && { interest }), page: String(page) });
  return frame(found.ok ? <Investment lang={lang} store={business.id} filter={filter} found={found.value} /> : <StaffNotice lang={lang} kind={found.code === "denied" ? "denied" : "failed"} title={title} />);
}
