import { InvestorCompare, type Compared } from "../../../../components/store/investor-compare";
import { compareAddress, nameOf, readChosen, readPeriod } from "../../../../lib/investor";
import { compareStores, investorStore } from "../../../../lib/server/investor";
import { may } from "../../../../lib/server/reports";
import { investorMetadata, openInvestorPage, readQuery, type Query } from "../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "مقارنة المتاجر", en: "Compare stores" };
export const generateMetadata = () => investorMetadata(title);

/** I002. The compared stores stand in `stores=a,b`, the investor's own business in `store=`. */
export default async function ComparePage({ searchParams }: { searchParams: Query }) {
  const asked = await readQuery(searchParams), chosen = readChosen(asked.get("stores")), days = readPeriod(asked.get("days"));
  const open = await openInvestorPage({ current: "compare", title, path: "/investor/compare", asked: asked.get("store") ?? "", right: "investor.compare",
    to: store => compareAddress(store, chosen, days) });
  if (open.page) return open.page;

  const { lang, member, business, frame, notice } = open;
  const no = (code: string) => notice(code === "investors_closed" ? "figures" : code === "denied" ? "denied" : "failed");
  const show = (stores: Compared[], market: React.ComponentProps<typeof InvestorCompare>["market"] = null) => frame(<InvestorCompare key={chosen.join()} lang={lang} account={member.accountId}
    store={business.id} days={days} stores={stores} market={market} canExport={may(member, "investor.report.export")} canFind={may(member, "investor.store.read")} />);
  if (chosen.length < 2) {
    // One store alone is no comparison, but the person sees which one waits for a second.
    const [one] = chosen, found = one ? await investorStore(member, one, { days }) : null;
    if (found && !found.ok && found.code !== "missing") return no(found.code);
    return show(one ? [{ store: one, name: found?.ok ? nameOf(found.value.name, lang) : "", city: found?.ok ? found.value.city : null, figures: found?.ok ? found.value : null }] : []);
  }
  const found = await compareStores(member, { stores: chosen.join(","), days });
  if (!found.ok) return no(found.code);
  return show(found.value.stores.map(one => one.available ? { store: one.store, name: nameOf(one.name, lang), city: one.city, figures: one } : { store: one.store, name: "", city: null, figures: null }),
    found.value.market);
}
