import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { InvestorChoice, InvestorFrame, InvestorNotice } from "../../../../components/store/investor-frame";
import { openChats } from "../../../../lib/server/messages-page";
import { supplierHeader } from "../../../../lib/server/supplier-page";
import { Chats, chatsMetadata as generateMetadata, locale, readQuery, title, type Query } from "../../chats";

export const dynamic = "force-dynamic";
export { generateMetadata };
const path = "/investor/conversations";

/** I006: the chats of an investor with the stores. */
export default async function InvestorChats({ searchParams }: { searchParams: Query }) {
  const lang = await locale(), { asked, address, here } = await readQuery(searchParams, path);
  const sent = await headers(), door = await openChats(sent, asked, "investor");
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(path + "?store=" + door.business.id);
  return (
    <InvestorFrame lang={lang} current="messages" header={await supplierHeader(sent, door.kind, here)} store={asked}>
      {door.kind === "choose" ? <InvestorChoice lang={lang} title={title} href={path} stores={door.stores} />
        : door.kind !== "open" ? <InvestorNotice lang={lang} kind={door.kind} title={title} />
          : <Chats {...{ lang, path, address }} member={door.member} business={door.business} />}
    </InvestorFrame>
  );
}
