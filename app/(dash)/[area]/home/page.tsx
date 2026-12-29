import { headers } from "next/headers";
import { app } from "../../../../lib/server/request";
import { messagesOpen } from "../../../../lib/server/messages";
import { investorMessagingBusiness } from "../../../../components/conversations/investor-reader";
import { notFound, redirect } from "next/navigation";
import Workspace from "../../../../components/dashboards/workspace";
import { localAppearanceEnabled } from "../../../../lib/dashboard-server";
import { FactoryRequestLink, isFactoryRequestLink } from "./factory-request-link";
import { canOpenVendorPages } from "./vendor-page";
import { storedVendorPage } from "./vendor-pages";

export default async function DashboardHome({
  params,
  searchParams,
}: {
  params: Promise<{ area: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { area } = await params;
  if (
    area !== "vendor" &&
    area !== "supplier" &&
    area !== "factory" &&
    area !== "investor"
  )
    notFound();
  // Normalize before hydration so the first history entry keeps its router state.
  const query = await searchParams;
  const { period, ...other } = query;
  if (area === "factory") {
    if (isFactoryRequestLink(other)) return <FactoryRequestLink query={other} />;
    // The configured account database selects the connected flow even after a session expires.
    if (process.env.SOUQAK_DATABASE_URL) {
      return <FactoryRequestLink query={{ ...other, tab: other.tab ?? "home" }} />;
    }
  }
  const StoredPage = area === "vendor" ? storedVendorPage(other.tab) : null;
  if (StoredPage) return <StoredPage query={query} />;
  if (
    period !== undefined &&
    (typeof period !== "string" ||
      !["7d", "30d", "90d", "all"].includes(period))
  ) {
    const kept = new URLSearchParams();
    for (const [key, value] of Object.entries(other)) {
      if (typeof value === "string") kept.append(key, value);
      else value?.forEach((item) => kept.append(key, item));
    }
    redirect("/" + area + "/home" + (kept.size ? "?" + kept : ""));
  }
  const conversations = area === "investor" && messagesOpen(process.env) &&
    await canOpenInvestorConversations();
  const lang = area === "investor" && (other.lang === "ar" || other.lang === "en") ? other.lang : undefined;
  return <Workspace area={area} overview conversations={conversations} initialLang={lang}
    notifications={area === "vendor" && await canOpenVendorPages()}
    appearance={area === "vendor" && localAppearanceEnabled()} />;
}

async function canOpenInvestorConversations() {
  try {
    const service = await app();
    const businesses = await service?.who.businesses(await headers());
    return investorMessagingBusiness(businesses) !== undefined;
  } catch {
    console.error("Investor dashboard could not check the Messages link.");
    return false;
  }
}
