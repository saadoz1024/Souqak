import { InvestorStore } from "../../../../../components/store/investor-store";
import { readPeriod, storeAddress } from "../../../../../lib/investor";
import { investorStore } from "../../../../../lib/server/investor";
import { messagesOpen } from "../../../../../lib/server/messages";
import { may } from "../../../../../lib/server/reports";
import { investorMetadata, openInvestorPage, readQuery, type Query } from "../../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "أرقام المتجر", en: "Store figures" };
export const generateMetadata = () => investorMetadata(title);

/** I005. The store that is looked at stands in the path, the investor's own business in `store=`. */
export default async function StorePage({ params, searchParams }: { params: Promise<{ store: string }>; searchParams: Query }) {
  const { store: target } = await params, asked = await readQuery(searchParams), days = readPeriod(asked.get("days"));
  const open = await openInvestorPage({ current: "stores", title, path: "/investor/stores/" + encodeURIComponent(target), asked: asked.get("store") ?? "",
    right: "investor.store.read", to: store => storeAddress(store, encodeURIComponent(target), days) });
  if (open.page) return open.page;

  const { lang, member, business, frame, notice } = open, found = await investorStore(member, target, { days });
  if (!found.ok) return notice(found.code === "investors_closed" ? "figures" : found.code === "missing" ? "missing" : found.code === "denied" ? "denied" : "failed");
  return frame(<InvestorStore key={target} lang={lang} account={member.accountId} store={business.id} view={found.value} days={days} canCompare={may(member, "investor.compare")}
    canWatch={may(member, "investor.watchlist.own")} canWrite={may(member, "investor.enquiry.write") && messagesOpen(process.env)} />);
}
