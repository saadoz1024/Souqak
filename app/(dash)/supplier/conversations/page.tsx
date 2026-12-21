import { Conversations } from "../../../../components/conversations/conversations";
import {
  conversationLocale,
  type ConversationPageProps,
} from "../../../../components/conversations/page-context";

export const dynamic = "force-dynamic";

export default async function SupplierConversations({
  searchParams,
}: ConversationPageProps) {
  return (
    <Conversations
      key="supplier"
      area="supplier"
      initialLocale={await conversationLocale(searchParams)}
    />
  );
}
