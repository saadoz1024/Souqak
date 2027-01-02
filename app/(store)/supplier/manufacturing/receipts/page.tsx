import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ReviewPage, SupplierReceiptReview } from "../../../../../components/review/agreement-review";
import { SupplierFrame } from "../../../../../components/store/supplier-frame";
import { localAgreementReview } from "../../../../../lib/server/local-agreement-review";
import { listManufacturing, readManufacturing } from "../../../../../lib/server/manufacturing";
import { openSupplier } from "../../../../../lib/server/supplier-page";

export const dynamic = "force-dynamic";

export default async function ReceiptsPage({ searchParams }: {
  searchParams: Promise<{ store?: string | string[]; agreement?: string | string[]; state?: string | string[]; page?: string | string[] }>;
}) {
  const sent = await headers();
  if (!localAgreementReview(sent)) notFound();
  const lang = (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { store = "", agreement = "", state = "accepted", page = "1" } = await searchParams;
  if (typeof store !== "string" || typeof agreement !== "string" ||
    (state !== "accepted" && state !== "completed") || typeof page !== "string" || !/^[1-9]\d{0,4}$/.test(page)) notFound();
  const url = (shop: string, id = "", next = page, status = state) => "/supplier/manufacturing/receipts?" + new URLSearchParams({
    store: shop, ...(id && { agreement: id }), ...(status === "completed" && { state: status }), ...(next !== "1" && { page: next }),
  });
  const door = await openSupplier(sent, store, "supplier.manufacturing.read");
  if (door.kind === "signed_out") redirect("/sign-in?next=" + encodeURIComponent(url(store, agreement)));
  const show = (node: React.ReactNode) => <SupplierFrame lang={lang} current="factories" store={store || undefined}
    signedIn={door.kind === "open" || door.kind === "choose" || door.kind === "denied"}>
    <ReviewPage lang={lang}>{node}</ReviewPage>
  </SupplierFrame>;
  if (door.kind === "choose") return show(<>
    <h1>{t("اختر المتجر", "Choose a store")}</h1>
    <ul>{door.stores.map(one => <li key={one.id}><a href={url(one.id, agreement)}>{one.name[lang]}</a></li>)}</ul>
  </>);
  if (door.kind !== "open") return show(<p role="alert">{door.kind === "denied"
    ? t("لا يمكنك عرض اتفاقيات هذا المتجر.", "You cannot view agreements for this store.")
    : t("تعذر فتح اتفاقيات التصنيع.", "Couldn’t open manufacturing agreements.")}</p>);
  const { member, business } = door;
  if (!store) redirect(url(business.id, agreement));
  if (agreement) {
    const result = await readManufacturing("supplier", member, agreement);
    if (!result.ok || !["accepted", "completed"].includes(result.value.status)) return show(<>
      <a href={url(store)}>{t("العودة إلى اتفاقيات التصنيع", "Back to manufacturing agreements")}</a>
      <p role="alert">{t("تعذر فتح اتفاقية الإنتاج.", "Couldn’t open this production agreement.")}</p>
    </>);
    return show(<SupplierReceiptReview key={member.accountId + ":" + store + ":" + agreement} lang={lang} account={member.accountId}
      address={"/api/supplier/manufacturing/" + store + "/" + agreement} back={url(store)}
      initial={result.value} mayAct={business.permissions.includes("supplier.manufacturing.receive")} />);
  }
  const result = await listManufacturing("supplier", member, new URLSearchParams({ status: state, page }));
  const list = result.ok ? result.value as { items: { id: string; number: string; productType: { ar: string; en: string } }[]; pageSize: number; total: number } : null;
  return show(<>
    {business.permissions.includes("supplier.manufacturing.write") && <a href={"/supplier/manufacturing?" + new URLSearchParams({ store })}>{t("العودة إلى مسودات التصنيع", "Back to manufacturing drafts")}</a>}
    <h1>{t("اتفاقيات التصنيع", "Manufacturing agreements")}</h1>
    <nav aria-label={t("حالة الاتفاقية", "Agreement status")}>
      <a aria-current={state === "accepted" ? "page" : undefined} href={url(store, "", "1", "accepted")}>{t("قيد التنفيذ", "In production")}</a>
      {" · "}
      <a aria-current={state === "completed" ? "page" : undefined} href={url(store, "", "1", "completed")}>{t("مكتملة", "Completed")}</a>
    </nav>
    {list ? <ul>{list.items.map(one => <li key={one.id}>
      <a href={url(store, one.id)}><bdi>{one.number}</bdi> · {one.productType?.[lang]}</a>
    </li>)}</ul> : <p role="alert">{t("تعذر تحميل اتفاقيات التصنيع.", "Couldn’t load manufacturing agreements.")}</p>}
    {list && list.items.length === 0 && <p>{t("لا توجد اتفاقيات بهذه الحالة.", "No agreements in this state.")}</p>}
    {list && Number(page) > 1 && <a href={url(store, "", String(Number(page) - 1))}>{t("السابق", "Previous page")}</a>}
    {list && Number(page) * list.pageSize < list.total && <a href={url(store, "", String(Number(page) + 1))}>{t("التالي", "Next page")}</a>}
  </>);
}
