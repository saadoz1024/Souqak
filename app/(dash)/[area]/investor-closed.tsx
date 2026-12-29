import { cookies, headers } from "next/headers";
import { investorMessagingBusiness } from "../../../components/conversations/investor-reader";
import Workspace from "../../../components/dashboards/workspace";
import { messagesOpen } from "../../../lib/server/messages";
import { app } from "../../../lib/server/request";

/** /investor and /investor/home with the accounts' database: no stored home exists yet, and nobody gets the samples. */
export async function InvestorClosed({ query: { lang } }: { query: Record<string, string | string[] | undefined> }) {
  const shown = lang === "ar" || lang === "en" ? lang : (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";
  return <Workspace area="investor" closed={{ messages: messagesOpen(process.env) && await mayReadMessages() }} initialLang={shown} />;
}

async function mayReadMessages() {
  try {
    const service = await app();
    const businesses = await service?.who.businesses(await headers());
    return investorMessagingBusiness(businesses) !== undefined;
  } catch {
    console.error("Investor dashboard could not check the Messages link.");
    return false;
  }
}
