import { Conversations } from "../../../../components/conversations/conversations";
import {
  conversationLocale,
  type ConversationPageProps,
} from "../../../../components/conversations/page-context";

export const dynamic = "force-dynamic";

export default async function VendorConversations({
  searchParams,
}: ConversationPageProps) {
  return (
    <Conversations
      key="vendor"
      area="vendor"
      initialLocale={await conversationLocale(searchParams)}
    />
  );
}
