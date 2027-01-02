import { cookies, headers } from "next/headers";
import { investorMessagingBusiness } from "../../../components/conversations/investor-reader";
import Workspace from "../../../components/dashboards/workspace";
import { messagesOpen } from "../../../lib/server/messages";
import { localStoredWatchlist, watchlistMember } from "../../../lib/server/local-investor-watchlist";
import { app } from "../../../lib/server/request";

/** The stored workspace never renders the investor demo samples. */
export async function InvestorClosed({ query: { lang } }: { query: Record<string, string | string[] | undefined> }) {
  const shown = lang === "ar" || lang === "en" ? lang : (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";
  const request = await headers();
  const [messages, watchlist] = await Promise.all([
    messagesOpen(process.env) ? mayReadMessages() : false,
    localStoredWatchlist(request).then(service => service && watchlistMember(service, request)).catch(() => null),
  ]);
  return <Workspace area="investor" closed={{
    messages,
    watchlist: watchlist ? { accountId: watchlist.accountId, business: watchlist.merchantId } : undefined,
  }} initialLang={shown} />;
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
