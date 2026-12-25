import type { Metadata } from "next";
import { InvestmentRequest, NoRequest } from "../../../../../components/store/investment";
import { StaffNotice } from "../../../../../components/store/staff";
import { address, readFilter } from "../../../../../lib/investment";
import { readEnquiry } from "../../../../../lib/server/investor";
import { messagesOpen } from "../../../../../lib/server/messages";
import { locale, openVendorPage } from "../../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "تفاصيل طلب الاستثمار", en: "Investment request details" };

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Investment request" : "سوقك | طلب استثمار" };
}

/** One investment request (V034). The notice of a new request leads here. */
export default async function InvestmentRequestPage({ params, searchParams }: { params: Promise<{ enquiry: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ enquiry }, query] = [await params, await searchParams], asked = typeof query.store === "string" ? query.store : "", filter = readFilter(query);
  const opened = await openVendorPage({ current: "investment", title, path: address("", {}, enquiry), here: address(asked, filter, enquiry), asked });
  if (!("frame" in opened)) return opened.page;
  const { lang, member, business, frame } = opened, found = await readEnquiry(member, enquiry);
  if (!found.ok) return frame(found.code === "missing" ? <NoRequest lang={lang} store={business.id} /> : <StaffNotice lang={lang} kind={found.code === "denied" ? "denied" : "failed"} title={title} />);
  const may = { answer: business.permissions.includes("vendor.investment.answer"), write: messagesOpen(process.env) && business.permissions.includes("business.message.send") };
  return frame(<InvestmentRequest key={found.value.id} lang={lang} account={member.accountId} store={business.id} filter={filter} first={found.value} may={may} />);
}
