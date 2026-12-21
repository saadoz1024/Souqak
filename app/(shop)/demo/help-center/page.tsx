import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { HelpCenterDemo } from "../../../../components/help-center-demo/help-center";
import { localReviewRequest } from "../../../../lib/server/local-inventory-enabled";

export default async function HelpCenterDemoPage() {
  if (
    process.env.SOUQAK_LOCAL_HELP_CENTER_DEMO !== "1" ||
    !localReviewRequest(await headers(), process.env.SOUQAK_DASHBOARD_ORIGIN)
  ) {
    notFound();
  }

  const preferredLanguage = (await cookies()).get("souqak-lang")?.value;
  return <HelpCenterDemo locale={preferredLanguage === "en" ? "en" : "ar"} />;
}
