import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { InvestorDemoContent } from "../../../../../components/dashboards/investor-demo-content";
import { InvestorDemoShell, investorDemoViews } from "../../../../../components/dashboards/investor-demo-shell";
import { canViewLocalInvestorDemo } from "../../../../../lib/dashboard-server";
import { readInvestorDemoBrand } from "./artwork";

export const dynamic = "force-dynamic";

export default async function InvestorDemoPage({ params, searchParams }: {
  params: Promise<{ view: string }>;
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  const { view: requestedView } = await params;
  const view = investorDemoViews.find(item => item === requestedView);
  if (!view || !canViewLocalInvestorDemo(await headers(), view === "comparison" || view === "analytics")) notFound();
  const lang = (await searchParams).lang === "en" ? "en" : "ar";
  const chatBrand = view === "chat" ? await readInvestorDemoBrand() : undefined;
  return <InvestorDemoShell lang={lang} view={view}><InvestorDemoContent lang={lang} view={view} chatBrand={chatBrand} /></InvestorDemoShell>;
}
