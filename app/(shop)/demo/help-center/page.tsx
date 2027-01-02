import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { HelpCenterDemo } from "../../../../components/help-center-demo/help-center";
import { localReviewRequest } from "../../../../lib/server/local-inventory-enabled";
import { readOrderHelp } from "../../../../lib/server/order-help";
import { app } from "../../../../lib/server/request";

export default async function HelpCenterDemoPage({ searchParams }: {
  searchParams: Promise<{ q?: string | string[]; topic?: string | string[] }>;
}) {
  const requestHeaders = await headers();
  if (
    process.env.SOUQAK_LOCAL_HELP_CENTER_DEMO !== "1" ||
    !localReviewRequest(requestHeaders, process.env.SOUQAK_DASHBOARD_ORIGIN)
  ) {
    notFound();
  }

  const preferredLanguage = (await cookies()).get("souqak-lang")?.value;
  const locale = preferredLanguage === "en" ? "en" : "ar";
  if (process.env.SOUQAK_LOCAL_ORDER_HELP !== "1") return <HelpCenterDemo locale={locale} />;

  const service = await app();
  const person = await service?.who.person(requestHeaders) ?? null;
  const orderHelp = readOrderHelp(person, locale, await searchParams);
  if (!orderHelp) notFound();
  return <HelpCenterDemo locale={locale} orderHelp={orderHelp} />;
}
