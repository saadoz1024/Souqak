import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { InvestorDemoContent } from "../../../../../components/dashboards/investor-demo-content";
import { InvestorDemoShell, investorDemoViews } from "../../../../../components/dashboards/investor-demo-shell";
import {
  canViewLocalInvestorDemo,
  localInvestorDemoChatSession,
  localInvestorDemoWatchlistEnabled,
} from "../../../../../lib/dashboard-server";
import { readInvestorDemoBrand } from "./artwork";

export const dynamic = "force-dynamic";

export default async function InvestorDemoPage({ params, searchParams }: {
  params: Promise<{ view: string }>;
  searchParams: Promise<{ lang?: string | string[]; period?: string | string[] }>;
}) {
  const { view: requestedView } = await params;
  const view = investorDemoViews.find(item => item === requestedView);
  const request = await headers();
  const chatSession = view === "chat" ? localInvestorDemoChatSession(request) : null;
  if (!view || (view === "chat"
    ? !chatSession
    : !canViewLocalInvestorDemo(request, view === "comparison" || view === "analytics"))) notFound();
  const query = await searchParams;
  const lang = query.lang === "en" ? "en" : "ar";
  const watchlist = localInvestorDemoWatchlistEnabled();
  const requestedPeriod = query.period;
  const period = watchlist && (requestedPeriod === "7d" || requestedPeriod === "90d" ||
    requestedPeriod === "all") ? requestedPeriod : "30d";
  const chatBrand = view === "chat" ? await readInvestorDemoBrand() : undefined;
  return <InvestorDemoShell lang={lang} view={view} scopedComparison={watchlist && view === "comparison"}>
    <InvestorDemoContent key={view + lang + period} lang={lang} view={view} chatBrand={chatBrand}
      chatSession={chatSession?.instance} watchlist={watchlist} initialPeriod={period} />
  </InvestorDemoShell>;
}
