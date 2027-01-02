import { headers } from "next/headers";
import { Conversations } from "../../../../components/conversations/conversations";
import { usesLocalInvestorConversations } from "../../../../lib/dashboard-server";
import {
  conversationLocale,
  type ConversationPageProps,
} from "../../../../components/conversations/page-context";
import { readLocalCart } from "../../../../lib/server/local-cart";
import { countNotices } from "../../../../lib/server/notifications";
import { app } from "../../../../lib/server/request";

export const dynamic = "force-dynamic";

export default async function InvestorConversations({
  searchParams,
}: ConversationPageProps) {
  const locale = await conversationLocale(searchParams);
  const request = await headers();
  if (usesLocalInvestorConversations(request)) {
    return <Conversations key="synthetic-investor" area="investor" useInvestorReader
      syntheticInvestor initialLocale={locale} />;
  }
  const [cartResult, noticeResult] = await Promise.allSettled([
    readLocalCart(request),
    app().then(async found => {
      const person = await found?.who.person(request);
      const count = person && await countNotices(person);
      return count?.ok ? count.value.unread : undefined;
    }),
  ]);
  const cart = cartResult.status === "fulfilled" ? cartResult.value : null;
  return (
    <Conversations
      key="investor"
      area="investor"
      useInvestorReader
      initialLocale={locale}
      cart={cart ? { count: cart === "unavailable" ? undefined :
        Object.values(cart.quantities).reduce((total, quantity) => total + quantity, 0) } : undefined}
      noticeCount={noticeResult.status === "fulfilled" ? noticeResult.value : undefined}
    />
  );
}
