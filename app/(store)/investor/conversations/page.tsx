import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { StoreHeader } from "../../../../components/store/header";
import { SupplierChoice, SupplierNotice } from "../../../../components/store/supplier-frame";
import frame from "../../../../components/store/dashboard.module.css";
import { openChats } from "../../../../lib/server/messages-page";
import { supplierHeader } from "../../../../lib/server/supplier-page";
import { pieces, storedLines } from "../../../../lib/shop-basket";
import { Chats, chatsMetadata as generateMetadata, locale, readQuery, title, type Query } from "../../chats";

export const dynamic = "force-dynamic";
export { generateMetadata };
const path = "/investor/conversations";

/** I006: the chats of an investor with the stores. The side menu comes with the investor's frame, which does not exist yet. */
export default async function InvestorChats({ searchParams }: { searchParams: Query }) {
  const lang = await locale(), { asked, address, here } = await readQuery(searchParams, path);
  const sent = await headers(), door = await openChats(sent, asked, "investor");
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(path + "?store=" + door.business.id);
  const { first, categories, visitor } = await supplierHeader(sent, door.kind, here);
  return (
    <>
      <StoreHeader lang={lang} categories={categories} basket={first && pieces(storedLines(first, lang))} visitor={visitor} here={here} />
      <div className={frame.body}>
        <main className={frame.content}>
          {door.kind === "choose" ? <SupplierChoice lang={lang} title={title} href={path} stores={door.stores} />
            : door.kind !== "open" ? <SupplierNotice lang={lang} kind={door.kind} title={title} />
              : <Chats {...{ lang, path, address }} member={door.member} business={door.business} />}
        </main>
      </div>
    </>
  );
}
