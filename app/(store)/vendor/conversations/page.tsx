import { Chats, chatsMetadata as generateMetadata, readQuery, title, type Query } from "../../chats";
import { openVendorPage } from "../open-page";

export const dynamic = "force-dynamic";
export { generateMetadata };
const path = "/vendor/conversations";

/** V036: the chats of a store with its suppliers, factories and customers. */
export default async function VendorChats({ searchParams }: { searchParams: Query }) {
  const { asked, address, here } = await readQuery(searchParams, path);
  const opened = await openVendorPage({ current: "messages", title, path, here, asked });
  if (!("frame" in opened)) return opened.page;
  const { lang, member, business, frame } = opened;
  return frame(<Chats {...{ lang, member, business, path, address }} />);
}
