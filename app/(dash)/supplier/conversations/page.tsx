import { redirect } from "next/navigation";
import { Conversations } from "../../../../components/conversations/conversations";
import {
  conversationLocale,
  type ConversationPageProps,
} from "../../../../components/conversations/page-context";
import { readAddress } from "../../../../lib/messages";
import { app } from "../../../../lib/server/request";

export const dynamic = "force-dynamic";

export default async function SupplierConversations({
  searchParams,
}: ConversationPageProps) {
  // The stored chats have a page of their own. The synthetic reader below is only for a server without a database.
  if (await app()) {
    const { store, chat } = (await searchParams) as Record<string, unknown>;
    const kept = new URLSearchParams(typeof store === "string" ? { store } : {});
    const known = typeof chat === "string" ? readAddress(new URLSearchParams({ chat })).chat : "";
    if (known) kept.set("chat", known);
    redirect("/supplier/messages" + (kept.size ? "?" + kept : ""));
  }
  return (
    <Conversations
      key="supplier"
      area="supplier"
      initialLocale={await conversationLocale(searchParams)}
    />
  );
}
