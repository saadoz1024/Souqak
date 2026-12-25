import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import type { HeaderData } from "../../../../components/store/dashboard";
import { SupplierChoice, SupplierFrame, SupplierNotice } from "../../../../components/store/supplier-frame";
import { SupplierQuotes } from "../../../../components/store/supplier-quotes";
import type { Locale } from "../../../../lib/catalog";
import { listQuotes, readQuote } from "../../../../lib/server/quotes";
import type { Member } from "../../../../lib/server/request";
import { openSupplier, supplierHeader } from "../../../../lib/server/supplier-page";
import { askedStates, quotesAddress, readQuotes, type Quote, type QuoteAddress, type QuotePage } from "../../../../lib/supplier-quotes";

export const dynamic = "force-dynamic";
const title = { ar: "عروض الأسعار", en: "Quotes" };
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

/** S002, with one quote beside it. The store and the open quote stand in the address. */
export default async function QuotesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(name, value);
  const asked = params.get("store") ?? "", address = readQuotes(params), lang = await locale();
  const here = asked ? quotesAddress(asked, address, { page: address.page }) : "/supplier/quotes";
  const waiting: HeaderData = { products: null, categories: [], visitor: "closed", owner: null, first: null, here };
  return (
    <Suspense fallback={<SupplierFrame lang={lang} current="quotes" header={waiting}><SupplierNotice lang={lang} kind="loading" title={title} /></SupplierFrame>}>
      <Content lang={lang} asked={asked} address={address} here={here} />
    </Suspense>
  );
}

async function list(member: Member, given: Record<string, string>): Promise<{ ok: true; value: QuotePage } | { ok: false; code: string }> {
  const found = await listQuotes(member, "supplier", new URLSearchParams(Object.entries(given).filter(([, value]) => value)));
  return found.ok ? { ok: true, value: found.value as QuotePage } : found;
}

async function Content({ lang, asked, address, here }: { lang: Locale; asked: string; address: QuoteAddress; here: string }) {
  const sent = await headers();
  const door = await openSupplier(sent, asked, "supplier.quote.read");
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(quotesAddress(door.business.id, address, { page: address.page }));
  const header = await supplierHeader(sent, door.kind, here);
  const frame = (content: React.ReactNode) => <SupplierFrame lang={lang} current="quotes" header={header} store={asked}>{content}</SupplierFrame>;
  if (door.kind === "choose") return frame(<SupplierChoice lang={lang} title={title} href="/supplier/quotes" stores={door.stores} />);
  if (door.kind !== "open") return frame(<SupplierNotice lang={lang} kind={door.kind} title={title} />);

  const { member, business } = door, { search, month, page, size } = address;
  const wanted = { status: askedStates(address), search, month, size };
  let found = await list(member, { ...wanted, page });
  // Nothing is left of the last page: show the one before.
  if (found.ok) {
    const pages = Math.max(1, Math.ceil(found.value.total / found.value.size));
    if (found.value.page > pages) found = await list(member, { ...wanted, page: String(pages) });
  }
  // The counts follow the search and the month. The four figures are about the whole store.
  const all = search || month ? await list(member, { size: "1" }) : found;
  if (!found.ok || !all.ok) return frame(<SupplierNotice lang={lang} kind={!found.ok && found.code === "denied" ? "denied" : "failed"} title={title} />);
  const quote = address.quote ? await readQuote(member, "supplier", address.quote) : null;
  const may = (right: string) => business.permissions.includes(right);
  return frame(<SupplierQuotes lang={lang} owner={member.accountId} store={business.id} storeName={business.name} address={address}
    list={found.value} figures={all.value.counts} quote={quote?.ok ? quote.value.quote as Quote | null : null}
    rights={{ write: may("supplier.quote.write"), decline: may("supplier.quote.decline"), orders: may("supplier.order.read") }} />);
}
