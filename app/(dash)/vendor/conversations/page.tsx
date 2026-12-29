import { cookies, headers } from "next/headers";
import { Conversations } from "../../../../components/conversations/conversations";
import {
  conversationLocale,
  type ConversationPageProps,
} from "../../../../components/conversations/page-context";
import { readAddress } from "../../../../lib/messages";
import { messagesOpen } from "../../../../lib/server/messages";
import { openVendorChats } from "../../../../lib/server/messages-page";
import { VendorInbox } from "./inbox";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function VendorConversations({ searchParams }: Props & ConversationPageProps) {
  // Off by default. Without the switch or a database the local synthetic reader below stays as it was.
  if (messagesOpen(process.env)) {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(name, value);
    const door = await openVendorChats(await headers(), params.get("store") ?? "");
    if (door.kind !== "closed") {
      const address = readAddress(params);
      return <VendorInbox door={door} address={address}
        lang={address.lang ?? ((await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar")} />;
    }
  }
  return (
    <Conversations
      key="vendor"
      area="vendor"
      initialLocale={await conversationLocale(searchParams)}
    />
  );
}
