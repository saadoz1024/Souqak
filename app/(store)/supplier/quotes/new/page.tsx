import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SupplierFrame, SupplierNotice } from "../../../../../components/store/supplier-frame";
import { SupplierQuoteForm } from "../../../../../components/store/supplier-quote-form";
import type { Locale } from "../../../../../lib/catalog";
import { listProducts, readQuote } from "../../../../../lib/server/quotes";
import type { Member } from "../../../../../lib/server/request";
import { openSupplier } from "../../../../../lib/server/supplier-page";
import { formAddress, isQuoteId, type Product, type ProductPage, type Quote } from "../../../../../lib/supplier-quotes";

export const dynamic = "force-dynamic";
const title = { ar: "إنشاء عرض سعر", en: "Create a quote" };
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

/** S004 and S005: the prices and terms for a trader's request. Starting a quote without one (S003 and S007) is not open yet. */
export default async function NewQuotePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { store, quote: id } = await searchParams, lang = await locale();
  if (typeof store !== "string" || !store) redirect("/supplier/quotes");
  if (typeof id !== "string" || !isQuoteId(id)) redirect("/supplier/quotes?" + new URLSearchParams({ store }));
  const here = formAddress(store, id);
  return (
    <Suspense fallback={<SupplierFrame lang={lang} current="quotes" signedIn={false}><SupplierNotice lang={lang} kind="loading" title={title} /></SupplierFrame>}>
      <Content lang={lang} store={store} id={id} here={here} />
    </Suspense>
  );
}

/** Stock and minimum of the products in a quote. The server lists products only page by page. A product that is not among
 * the first 500 stays in the quote, and its stock shows as unknown. */
async function productsOf(member: Member, quote: Quote): Promise<Product[]> {
  const from = quote.draft ?? quote.offers[0] ?? quote.request, left = new Set(from?.lines.map(({ productId }) => productId)), found: Product[] = [];
  for (let page = 1, pages = 1; left.size && page <= Math.min(pages, 10); page++) {
    const answer = await listProducts(member, "supplier", null, new URLSearchParams({ page: String(page), size: "50" }));
    if (!answer.ok) break;
    const { products, total, size } = answer.value as ProductPage;
    pages = Math.ceil(total / size);
    for (const product of products) if (left.delete(product.id)) found.push(product);
  }
  return found;
}

async function Content({ lang, store, id, here }: { lang: Locale; store: string; id: string; here: string }) {
  const door = await openSupplier(await headers(), store, "supplier.quote.write");
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  const frame = (content: React.ReactNode) => <SupplierFrame lang={lang} current="quotes" signedIn={door.kind !== "closed" && door.kind !== "failed"} store={store}>{content}</SupplierFrame>;
  const notice = (kind: "closed" | "denied" | "failed") => frame(<SupplierNotice lang={lang} kind={kind} title={title} />);
  if (door.kind !== "open") return notice(door.kind === "choose" ? "denied" : door.kind);

  // The right to write alone shows no quote, so both are asked before anything is read (Head, 29 December 2026).
  const { member, business } = door;
  if (!business.permissions.includes("supplier.quote.read")) return notice("denied");
  const read = await readQuote(member, "supplier", id);
  if (!read.ok && read.code !== "missing") return notice(read.code === "denied" ? "denied" : "failed");
  const quote = read.ok ? read.value.quote as Quote | null : null;
  // Closed, not there, or without a trader's request: the list says which.
  if (!quote?.request || quote.status === "accepted" || quote.status === "declined") redirect("/supplier/quotes?" + new URLSearchParams({ store, quote: id }));
  return frame(<SupplierQuoteForm key={quote.id} lang={lang} owner={member.accountId} store={business.id} quote={quote} products={await productsOf(member, quote)} />);
}
