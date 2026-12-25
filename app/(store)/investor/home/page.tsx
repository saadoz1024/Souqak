import { InvestorHome } from "../../../../components/store/investor-home";
import type { ChartStore } from "../../../../components/store/investor-store";
import { homeAddress, mostStores, nameOf } from "../../../../lib/investor";
import { compareStores, investorStore, investorStores, listEnquiries, type StoreList } from "../../../../lib/server/investor";
import { listNotices } from "../../../../lib/server/notifications";
import { may } from "../../../../lib/server/reports";
import type { Member } from "../../../../lib/server/request";
import type { Locale } from "../../../../lib/catalog";
import { investorMetadata, openInvestorPage, readQuery, type Query } from "../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "الرئيسية", en: "Home" };
export const generateMetadata = () => investorMetadata(title);

/** I001. Each part stands on its own: while the stores' figures are closed, the person still reads the own enquiries here. */
export default async function HomePage({ searchParams }: { searchParams: Query }) {
  const asked = await readQuery(searchParams);
  const open = await openInvestorPage({ current: "home", title, path: "/investor/home", asked: asked.get("store") ?? "", right: "investor.store.read", to: homeAddress });
  if (open.page) return open.page;

  const { lang, member, business, frame } = open, canCompare = may(member, "investor.compare"), canWrite = may(member, "investor.enquiry.write");
  const [list, enquiries, notices] = await Promise.all([
    investorStores(member, { watched: "1", sort: "sales", page: "1", size: "10" }),
    canWrite ? listEnquiries(member, false, { page: "1", size: "10" }) : null,
    listNotices(member, { size: "5" }),
  ]);
  return frame(<InvestorHome lang={lang} account={member.accountId} store={business.id} list={list.ok ? list.value : list.code === "investors_closed" ? "closed" : "failed"}
    drawn={list.ok ? await chart(member, list.value, canCompare, lang) : []} enquiries={enquiries && (enquiries.ok ? enquiries.value : "failed")} notices={notices.ok ? notices.value : null}
    canCompare={canCompare} canWatch={may(member, "investor.watchlist.own")} />);
}

/** The weeks of the first stores on the list that show their revenue. More than one can only be read as a comparison, which has its own right. */
async function chart(member: Member, { stores }: StoreList, canCompare: boolean, lang: Locale): Promise<ChartStore[]> {
  const chosen = stores.filter(({ access }) => access.sales === "open").slice(0, canCompare ? mostStores : 1).map(({ store }) => store);
  if (chosen.length > 1) {
    const found = await compareStores(member, { stores: chosen.join(","), days: "30" });
    return found.ok ? found.value.stores.flatMap(one => one.available ? [{ id: one.store, name: nameOf(one.name, lang), weeks: one.weeks }] : []) : [];
  }
  const found = chosen[0] ? await investorStore(member, chosen[0], { days: "30" }) : null;
  return found?.ok ? [{ id: found.value.store, name: nameOf(found.value.name, lang), weeks: found.value.weeks }] : [];
}
