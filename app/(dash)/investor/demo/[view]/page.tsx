import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { InvestorDemoDirectory } from "../../../../../components/dashboards/investor-demo-directory";
import { InvestorDemoQuickComparison } from "../../../../../components/dashboards/investor-demo-quick-comparison";
import { InvestorDemoShell, investorDemoViews } from "../../../../../components/dashboards/investor-demo-shell";
import { InvestorDemoDocumentLanguage } from "../../../../../components/dashboards/investor-demo-document-language";
import { canViewLocalInvestorDemo } from "../../../../../lib/dashboard-server";

export const dynamic = "force-dynamic";

export default async function InvestorDemoPage({ params, searchParams }: {
  params: Promise<{ view: string }>;
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  const { view: requestedView } = await params;
  const view = investorDemoViews.find(item => item === requestedView);
  if (!view || !canViewLocalInvestorDemo(await headers(), view === "analytics")) notFound();

  const lang = (await searchParams).lang === "en" ? "en" : "ar";
  return <InvestorDemoShell lang={lang} view={view}>
    <InvestorDemoDocumentLanguage lang={lang} />
    {view === "directory" ? <InvestorDemoDirectory key={lang} lang={lang} /> : <InvestorDemoQuickComparison lang={lang} />}
  </InvestorDemoShell>;
}
