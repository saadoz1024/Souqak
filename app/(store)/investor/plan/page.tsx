import { InvestorPlan } from "../../../../components/store/investor-plan";
import { readPlan } from "../../../../lib/server/plans";
import type { PlanPage } from "../../../../lib/wallet";
import { investorMetadata, openInvestorPage, readQuery, type Query } from "../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "باقتك", en: "Your plan" };
export const generateMetadata = () => investorMetadata(title);

/** I004, as a page of its own: a plan belongs to the investor's business and opens the figures of every store, not of one. */
export default async function InvestorPlanPage({ searchParams }: { searchParams: Query }) {
  const asked = (await readQuery(searchParams)).get("store") ?? "";
  const open = await openInvestorPage({ current: "plan", title, path: "/investor/plan", asked, right: "business.plan.manage",
    to: store => "/investor/plan" + (store ? "?store=" + store : "") });
  if (open.page) return open.page;

  const { lang, member, business, frame, notice } = open, plan = await readPlan(member);
  if (!plan.ok) return notice(plan.code === "denied" ? "denied" : "failed");
  return frame(<InvestorPlan lang={lang} account={member.accountId} store={business.id} start={plan.value as PlanPage} />);
}
