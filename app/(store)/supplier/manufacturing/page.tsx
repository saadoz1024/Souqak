import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SupplierChoice, SupplierFrame, SupplierNotice } from "../../../../components/store/supplier-frame";
import { DraftNotice, SupplierDraft } from "../../../../components/store/supplier-manufacturing";
import { SupplierManufacturingDrafts, type DraftList } from "../../../../components/store/supplier-manufacturing-drafts";
import type { Locale } from "../../../../lib/catalog";
import { localAgreementReview } from "../../../../lib/server/local-agreement-review";
import { listManufacturing, readManufacturing, type SupplierRequest } from "../../../../lib/server/manufacturing";
import { draftRights, factoryForDraft, mayDraft } from "../../../../lib/server/manufacturing-draft-page";
import { openSupplier } from "../../../../lib/server/supplier-page";
import { draftAddress, type DraftFactory } from "../../../../lib/supplier-manufacturing-draft";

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
    <Suspense fallback={<SupplierFrame lang={lang} current="factories" signedIn={false} catalogHeader><SupplierNotice lang={lang} kind="loading" title={listTitle} /></SupplierFrame>}>
      <Content lang={lang} asked={asked} />
    </Suspense>
  );
}

async function Content({ lang, asked }: { lang: Locale; asked: Asked | null }) {
  const sent = await headers();
  const door = asked ? await openSupplier(sent, asked.store, ...draftRights) : { kind: "denied" } as const;
  if (asked && !asked.draft && !asked.factory && door.kind === "denied" && localAgreementReview(sent)) {
    const receipts = await openSupplier(sent, asked.store, "supplier.manufacturing.read");
    if (receipts.kind === "open") redirect(path + "/receipts?" + new URLSearchParams({ store: receipts.business.id }));
    if (receipts.kind === "choose") redirect(path + "/receipts");
  }
  const heading = asked?.draft || asked?.factory ? title : listTitle;
  if (door.kind === "signed_out") {
    const { store, draft, factory, page } = asked!, here = store ? draftAddress(store, { draft, factory, page: Number(page) }) : path;
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  const frame = (content: React.ReactNode, store?: string) =>
    <SupplierFrame lang={lang} current="factories" signedIn={door.kind !== "closed" && door.kind !== "failed"} store={store} catalogHeader>{content}</SupplierFrame>;
  // Every answer about one draft goes through SupplierDraft, so that a form which is open outlives a change of language.
  const notice = (kind: "closed" | "denied" | "failed") => {
    const words = <SupplierNotice lang={lang} kind={kind} title={heading} />;
    return frame(asked?.draft || asked?.factory ? <SupplierDraft lang={lang} opened={null} over={kind === "denied"}>{words}</SupplierDraft> : words);
  };
  if (door.kind === "choose") return frame(<SupplierChoice lang={lang} title={heading} href={path} stores={door.stores} />);
  if (door.kind !== "open") return notice(door.kind);
  const { member, business } = door, { draft, factory, page } = asked!, store = business.id, now = Date.now();
  if (!mayDraft(business)) return notice("denied");
  if (!asked!.store) redirect(draftAddress(store));

  const instead = (kind: "missing" | "status" | "factory") =>
    frame(<SupplierDraft lang={lang} opened={null} owner={member.accountId}><DraftNotice lang={lang} store={store} kind={kind} /></SupplierDraft>, store);
  const form = (saved: SupplierRequest | null, factory: DraftFactory | null) =>
    frame(<SupplierDraft lang={lang} opened={{ owner: member.accountId, store, storeName: business.name, saved, factory, now }} />, store);
  if (draft) {
    const read = await readManufacturing("supplier", member, draft);
    if (!read.ok) return read.code === "missing" ? instead("missing") : notice(read.code === "denied" ? "denied" : "failed");
    if (read.value.status !== "draft") return instead("status");
    return form(read.value, null);
  }
  if (factory) {
    // SUP-016 gives the factory in here.
    const found = await factoryForDraft(await headers(), store, factory);
    if (found === "unavailable") return instead("factory");
    if (typeof found === "string") return notice(found);
    return form(null, found);
  }
  const list = await listManufacturing("supplier", member, new URLSearchParams({ status: "draft", page }));
  if (!list.ok) return notice(list.code === "denied" ? "denied" : "failed");
  return frame(<>
    {localAgreementReview(sent) && <a href={path + "/receipts?" + new URLSearchParams({ store })}>
      {lang === "ar" ? "اتفاقيات التصنيع" : "Manufacturing agreements"}
    </a>}
    <SupplierManufacturingDrafts lang={lang} store={store} storeName={business.name} list={list.value as DraftList} />
  </>, store);
}
