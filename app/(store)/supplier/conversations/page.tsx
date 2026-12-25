import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import type { HeaderData } from "../../../../components/store/dashboard";
import { SupplierChoice, SupplierFrame, SupplierNotice } from "../../../../components/store/supplier-frame";
import type { Locale } from "../../../../lib/catalog";
import { openChats } from "../../../../lib/server/messages-page";
import { supplierHeader } from "../../../../lib/server/supplier-page";
import { Chats, chatsMetadata as generateMetadata, locale, readQuery, title, type Query } from "../../chats";

export const dynamic = "force-dynamic";
export { generateMetadata };
const path = "/supplier/conversations";

/** S008: the chats of a supplier with the traders. */
export default async function SupplierChats({ searchParams }: { searchParams: Query }) {
  const lang = await locale(), query = await readQuery(searchParams, path);
  const waiting: HeaderData = { products: null, categories: [], visitor: "closed", owner: null, first: null, here: query.here };
  return (
    <Suspense fallback={<SupplierFrame lang={lang} current="messages" header={waiting}><SupplierNotice lang={lang} kind="loading" title={title} /></SupplierFrame>}>
      <Content lang={lang} {...query} />
    </Suspense>
  );
}

async function Content({ lang, asked, address, here }: { lang: Locale } & Awaited<ReturnType<typeof readQuery>>) {
  const sent = await headers(), door = await openChats(sent, asked, "supplier");
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(path + "?store=" + door.business.id);
  const header = await supplierHeader(sent, door.kind, here);
  const frame = (content: React.ReactNode) => <SupplierFrame lang={lang} current="messages" header={header} store={asked}>{content}</SupplierFrame>;
  if (door.kind === "choose") return frame(<SupplierChoice lang={lang} title={title} href={path} stores={door.stores} />);
  if (door.kind !== "open") return frame(<SupplierNotice lang={lang} kind={door.kind} title={title} />);
  const { member, business } = door;
  return frame(<Chats {...{ lang, member, business, path, address }}
    quote={business.permissions.includes("supplier.quote.write") ? "/supplier/quotes/new?store=" + business.id : undefined} />);
}
