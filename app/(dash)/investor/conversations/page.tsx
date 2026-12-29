import { Conversations } from "../../../../components/conversations/conversations";
import {
  conversationLocale,
  type ConversationPageProps,
} from "../../../../components/conversations/page-context";

export const dynamic = "force-dynamic";

export default async function InvestorConversations({
  searchParams,
}: ConversationPageProps) {
  return (
    <Conversations
      key="investor"
      area="investor"
      useInvestorReader
      initialLocale={await conversationLocale(searchParams)}
    />
  );
}
