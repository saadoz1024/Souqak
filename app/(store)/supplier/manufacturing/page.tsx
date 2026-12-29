import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SupplierChoice, SupplierFrame, SupplierNotice } from "../../../../components/store/supplier-frame";
import { DraftNotice, SupplierManufacturing } from "../../../../components/store/supplier-manufacturing";
import { SupplierManufacturingDrafts, type DraftList } from "../../../../components/store/supplier-manufacturing-drafts";
import type { Locale } from "../../../../lib/catalog";
import { listManufacturing, readManufacturing } from "../../../../lib/server/manufacturing";
import { draftRights, factoryForDraft, mayDraft } from "../../../../lib/server/manufacturing-draft-page";
import { openSupplier } from "../../../../lib/server/supplier-page";
import { draftAddress } from "../../../../lib/supplier-manufacturing-draft";
import { today } from "../../../../lib/supplier-quotes";

export const dynamic = "force-dynamic";
const path = "/supplier/manufacturing";
const title = { ar: "مسودة طلب تصنيع", en: "Manufacturing request draft" };
const listTitle = { ar: "مسودات طلبات التصنيع", en: "Manufacturing request drafts" };
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + listTitle[lang] };
}

type Asked = { store: string; draft: string; factory: string; page: string };

/** SUP-016, 017 and 019 on one page: a new draft for a factory (?factory=), a saved one (?draft=), or the store's open drafts. Nothing is sent from here. */
export default async function ManufacturingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { store = "", draft = "", factory = "", page = "" } = await searchParams, lang = await locale();
  // A repeated store or draft is refused, and so is a draft together with a factory: nobody can say which one was meant.
  // A repeated factory is answered like one that does not exist: "?" is no public id.
  const asked = typeof store === "string" && typeof draft === "string" && typeof page === "string" && !(draft && factory.length)
    ? { store, draft, factory: typeof factory === "string" ? factory : "?", page: /^[1-9][0-9]{0,4}$/.test(page) ? page : "1" } : null;
  return (
    <Suspense fallback={<SupplierFrame lang={lang} current="factories" signedIn={false}><SupplierNotice lang={lang} kind="loading" title={listTitle} /></SupplierFrame>}>
      <Content lang={lang} asked={asked} />
    </Suspense>
  );
}

async function Content({ lang, asked }: { lang: Locale; asked: Asked | null }) {
  const door = asked ? await openSupplier(await headers(), asked.store, ...draftRights) : { kind: "denied" } as const;
  const heading = asked?.draft || asked?.factory ? title : listTitle;
  if (door.kind === "signed_out") {
    const { store, draft, factory, page } = asked!, here = store ? draftAddress(store, { draft, factory, page: Number(page) }) : path;
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  const frame = (content: React.ReactNode, store?: string) =>
    <SupplierFrame lang={lang} current="factories" signedIn={door.kind !== "closed" && door.kind !== "failed"} store={store}>{content}</SupplierFrame>;
  const notice = (kind: "closed" | "denied" | "failed") => frame(<SupplierNotice lang={lang} kind={kind} title={heading} />);
  if (door.kind === "choose") return frame(<SupplierChoice lang={lang} title={heading} href={path} stores={door.stores} />);
  if (door.kind !== "open") return notice(door.kind);
  const { member, business } = door, { draft, factory, page } = asked!, store = business.id;
  if (!mayDraft(business)) return notice("denied");
  if (!asked!.store) redirect(draftAddress(store));

  if (draft) {
    const read = await readManufacturing("supplier", member, draft);
    if (!read.ok) return read.code === "missing" ? frame(<DraftNotice lang={lang} store={store} kind="missing" />, store) : notice(read.code === "denied" ? "denied" : "failed");
    if (read.value.status !== "draft") return frame(<DraftNotice lang={lang} store={store} kind="status" />, store);
    return frame(<SupplierManufacturing lang={lang} owner={member.accountId} store={store} storeName={business.name} saved={read.value} factory={null} today={today()} />, store);
  }
  if (factory) {
    // SUP-016 gives the factory in here.
    const found = await factoryForDraft(await headers(), store, factory);
    if (found === "unavailable") return frame(<DraftNotice lang={lang} store={store} kind="factory" />, store);
    if (typeof found === "string") return notice(found);
    return frame(<SupplierManufacturing lang={lang} owner={member.accountId} store={store} storeName={business.name} saved={null} factory={found} today={today()} />, store);
  }
  const list = await listManufacturing("supplier", member, new URLSearchParams({ status: "draft", page }));
  if (!list.ok) return notice(list.code === "denied" ? "denied" : "failed");
  return frame(<SupplierManufacturingDrafts lang={lang} store={store} storeName={business.name} list={list.value as DraftList} />, store);
}
