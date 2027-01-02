import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ReviewPage, VendorQuoteReview } from "../../../../components/review/agreement-review";
import { localAgreementReview } from "../../../../lib/server/local-agreement-review";
import { listQuotes, readQuote } from "../../../../lib/server/quotes";
import { openStore } from "../../../../lib/server/supplier-page";
import { isQuoteId, type Quote, type QuotePage } from "../../../../lib/supplier-quotes";

export const dynamic = "force-dynamic";

export default async function VendorQuotesPage({ searchParams }: {
  searchParams: Promise<{ store?: string | string[]; quote?: string | string[]; page?: string | string[] }>;
}) {
  const sent = await headers();
  if (!localAgreementReview(sent)) notFound();
  const lang = (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { store = "", quote = "", page = "1" } = await searchParams;
  if (typeof store !== "string" || typeof quote !== "string" || (quote && !isQuoteId(quote)) ||
    typeof page !== "string" || !/^[1-9]\d{0,3}$/.test(page)) notFound();
  const url = (shop: string, id = "", next = page) => "/vendor/quotes?" + new URLSearchParams({
    store: shop, ...(id && { quote: id }), ...(next !== "1" && { page: next }),
  });
  const door = await openStore(sent, store, "vendor.quote.read");
  if (door.kind === "signed_out") redirect("/sign-in?next=" + encodeURIComponent(url(store, quote)));
  const show = (node: React.ReactNode) => <ReviewPage lang={lang}>{node}</ReviewPage>;
  if (door.kind === "choose") return show(<>
    <h1>{t("اختر المتجر", "Choose a store")}</h1>
    <ul>{door.stores.map(one => <li key={one.id}><a href={url(one.id, quote)}>{one.name[lang]}</a></li>)}</ul>
  </>);
  if (door.kind !== "open") return show(<p role="alert">{door.kind === "denied"
    ? t("لا يمكنك عرض عروض هذا المتجر.", "You cannot view quotes for this store.")
    : t("تعذر فتح عروض الأسعار.", "Couldn’t open quotes.")}</p>);
  const { member, business } = door;
  if (!store) redirect(url(business.id, quote));
  if (quote) {
    const result = await readQuote(member, "vendor", quote);
    if (!result.ok || !result.value.quote) return show(<>
      <a href={url(store)}>{t("العودة إلى عروض الأسعار", "Back to quotes")}</a>
      <p role="alert">{t("تعذر فتح هذا العرض.", "Couldn’t open this quote.")}</p>
    </>);
    return show(<VendorQuoteReview key={member.accountId + ":" + store + ":" + quote} lang={lang} account={member.accountId}
      address={"/api/vendor/quotes/" + store + "/" + quote} back={url(store)}
      initial={result.value.quote as Quote} mayAct={business.permissions.includes("vendor.quote.accept")} />);
  }
  const result = await listQuotes(member, "vendor", new URLSearchParams({ page }));
  const list = result.ok ? result.value as QuotePage : null;
  return show(<>
    <a href={"/vendor/home?" + new URLSearchParams({ store })}>{t("العودة إلى لوحة التاجر", "Back to vendor dashboard")}</a>
    <h1>{t("عروض الأسعار", "Quotes")}</h1>
    {list ? <ul>{list.quotes.map(one => <li key={one.id}>
      <a href={url(store, one.id)}><bdi>{one.number}</bdi> · {one.partner?.name[lang]}</a>
    </li>)}</ul> : <p role="alert">{t("تعذر تحميل عروض الأسعار.", "Couldn’t load quotes.")}</p>}
    {list && list.quotes.length === 0 && <p>{t("لا توجد عروض أسعار.", "No quotes yet.")}</p>}
    {list && Number(page) > 1 && <a href={url(store, "", String(Number(page) - 1))}>{t("السابق", "Previous page")}</a>}
    {list && Number(page) * list.size < list.total && <a href={url(store, "", String(Number(page) + 1))}>{t("التالي", "Next page")}</a>}
  </>);
}
