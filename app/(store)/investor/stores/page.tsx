import { InvestorStores } from "../../../../components/store/investor-stores";
import { readStoresAddress, storesAddress, storesQuestion } from "../../../../lib/investor";
import { may } from "../../../../lib/server/reports";
import { investorStores } from "../../../../lib/server/investor";
import { investorMetadata, openInvestorPage, readQuery, type Query } from "../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "استكشف المتاجر", en: "Explore stores" };
export const generateMetadata = () => investorMetadata(title);

/** I003. Which store is looked for stands in the address. */
export default async function StoresPage({ searchParams }: { searchParams: Query }) {
  const params = await readQuery(searchParams), address = readStoresAddress(params);
  const open = await openInvestorPage({ current: "stores", title, path: "/investor/stores", asked: params.get("store") ?? "", right: "investor.store.read",
    to: store => storesAddress(store, address, { page: address.page }) });
  if (open.page) return open.page;

  const { lang, member, business, frame, notice } = open;
  let found = await investorStores(member, storesQuestion(address));
  // Nothing is left of the last page: show the one before.
  if (found.ok && found.value.page > Math.max(1, Math.ceil(found.value.total / found.value.size)))
    found = await investorStores(member, storesQuestion({ ...address, page: String(Math.max(1, Math.ceil(found.value.total / found.value.size))) }));
  if (!found.ok) return notice(found.code === "investors_closed" ? "figures" : found.code === "denied" ? "denied" : "failed");
  return frame(<InvestorStores lang={lang} account={member.accountId} store={business.id} address={address} list={found.value}
    canCompare={may(member, "investor.compare")} canWatch={may(member, "investor.watchlist.own")} />);
}
