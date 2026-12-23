import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import type { HeaderData } from "../../../../../components/store/dashboard";
import { SupplierChoice, SupplierFrame, SupplierNotice } from "../../../../../components/store/supplier-frame";
import { SupplierQuoteForm } from "../../../../../components/store/supplier-quote-form";
import type { Locale } from "../../../../../lib/catalog";
import { listProducts, listTraders, readQuote } from "../../../../../lib/server/quotes";
import type { Member } from "../../../../../lib/server/request";
import { openSupplier, supplierHeader } from "../../../../../lib/server/supplier-page";
import { formAddress, isQuoteId, type Product, type ProductPage, type Quote, type TraderPage } from "../../../../../lib/supplier-quotes";

export const dynamic = "force-dynamic";
const title = { ar: "إنشاء عرض سعر", en: "Create a quote" };
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

/** S003 to S007. With `quote` it answers a request, or goes on with a draft. */
export default async function NewQuotePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { store, quote } = await searchParams, lang = await locale();
  const asked = typeof store === "string" ? store : "", id = typeof quote === "string" && isQuoteId(quote) ? quote : "";
  const here = asked ? formAddress(asked, id) : "/supplier/quotes/new";
  const waiting: HeaderData = { products: null, categories: [], visitor: "closed", owner: null, first: null, here };
  return (
    <Suspense fallback={<SupplierFrame lang={lang} current="quotes" header={waiting}><SupplierNotice lang={lang} kind="loading" title={title} /></SupplierFrame>}>
      <Content lang={lang} asked={asked} id={id} here={here} />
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

async function Content({ lang, asked, id, here }: { lang: Locale; asked: string; id: string; here: string }) {
  const sent = await headers();
  const door = await openSupplier(sent, asked, "supplier.quote.write");
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(formAddress(door.business.id, id));
  const header = await supplierHeader(sent, door.kind, here);
  const frame = (content: React.ReactNode) => <SupplierFrame lang={lang} current="quotes" header={header} store={asked}>{content}</SupplierFrame>;
  if (door.kind === "choose") return frame(<SupplierChoice lang={lang} title={title} href="/supplier/quotes/new" stores={door.stores} />);
  if (door.kind !== "open") return frame(<SupplierNotice lang={lang} kind={door.kind} title={title} />);

  const { member, business } = door, maySend = business.permissions.includes("supplier.quote.send");
  if (!id) {
    const traders = await listTraders(member, new URLSearchParams({ size: "12" }));
    if (!traders.ok) return frame(<SupplierNotice lang={lang} kind={traders.code === "denied" ? "denied" : "failed"} title={title} />);
    return frame(<SupplierQuoteForm key="new" lang={lang} owner={member.accountId} store={business.id} traders={traders.value as TraderPage} quote={null} products={[]} maySend={maySend} />);
  }
  const read = await readQuote(member, "supplier", id);
  if (!read.ok && read.code !== "missing") return frame(<SupplierNotice lang={lang} kind={read.code === "denied" ? "denied" : "failed"} title={title} />);
  const quote = read.ok ? read.value.quote as Quote | null : null;
  // Closed or not there: the list says which.
  if (!quote || quote.status === "accepted" || quote.status === "declined") redirect("/supplier/quotes?" + new URLSearchParams({ store: business.id, quote: id }));
  return frame(<SupplierQuoteForm key={quote.id} lang={lang} owner={member.accountId} store={business.id} traders={null} quote={quote} products={await productsOf(member, quote)} maySend={maySend} />);
}
