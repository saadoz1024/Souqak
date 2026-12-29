import { cookies, headers } from "next/headers";
import { Conversations } from "../../../../components/conversations/conversations";
import {
  conversationLocale,
  type ConversationPageProps,
} from "../../../../components/conversations/page-context";
import { readAddress } from "../../../../lib/messages";
import { messagesOpen } from "../../../../lib/server/messages";
import { openVendorChats, type Door } from "../../../../lib/server/messages-page";
import { vendorHomeAddress } from "../../[area]/home/vendor-tabs";
import { VendorInbox } from "./inbox";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function VendorConversations({ searchParams }: Props & ConversationPageProps) {
  // Off by default. Without a database the local synthetic reader below stays as it was. With one nobody sees it.
  const on = messagesOpen(process.env), stored = Boolean(process.env.SOUQAK_DATABASE_URL);
  if (on || stored) {
    const query = await searchParams, params = new URLSearchParams();
    for (const [name, value] of Object.entries(query)) if (typeof value === "string") params.set(name, value);
    const door: Door = on ? await openVendorChats(await headers(), params.get("store") ?? "") : { kind: "closed" };
    if (stored || door.kind !== "closed") {
      const address = readAddress(params);
      return <VendorInbox door={door} address={address} home={vendorHomeAddress(query)}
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
