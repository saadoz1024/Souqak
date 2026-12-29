import { redirect } from "next/navigation";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import { findStoreOrders, openStoreOrder, orderStates, type OrderState, type StoreOrder, type StoreOrderDetails } from "../../../../lib/server/orders";
import { day, money } from "../../../../lib/supplier-format";
import page from "./vendor-notifications.module.css";
import { VendorOrderDetails } from "./vendor-order-details";
import { VendorOrderLink } from "./vendor-order-drawer";
import own from "./vendor-orders.module.css";
import { openVendorPage, storeOf, vendorLang, type VendorQuery } from "./vendor-page";

const size = 10;
const states: Record<"all" | OrderState, { ar: string; en: string }> = {
  all: { ar: "الكل", en: "All" },
  new: { ar: "جديد", en: "New" },
  processing: { ar: "قيد التنفيذ", en: "Processing" },
  completed: { ar: "مكتمل", en: "Completed" },
  cancelled: { ar: "ملغى", en: "Cancelled" },
};
const periods = {
  "7d": { ar: "آخر 7 أيام", en: "Last 7 days" },
  "30d": { ar: "آخر 30 يومًا", en: "Last 30 days" },
  "90d": { ar: "آخر 90 يومًا", en: "Last 90 days" },
  all: { ar: "كل الفترات", en: "All time" },
} as const;
type Period = keyof typeof periods;

const stateOf = ({ status }: Pick<StoreOrder, "status">): OrderState => status === "accepted" || status === "shipped" ? "processing" : status;

/** The stored orders of one store, found by number or product, period and status. What cannot be used in the address is
 * left out of it. An order in the address is open over the list. */
export async function VendorOrders({ query }: { query: VendorQuery }) {
  const lang = await vendorLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const store = storeOf(query);
  const status = orderStates.find(name => name === query.status) ?? "all";
  const period: Period = typeof query.period === "string" && Object.hasOwn(periods, query.period) ? query.period as Period : "all";
  const search = typeof query.search === "string" ? query.search.replaceAll("\0", "").trim().slice(0, 100).trim() : "";
  const number = typeof query.page === "string" && /^[1-9][0-9]{0,4}$/.test(query.page) ? Number(query.page) : 1;

  // What is no order number stays in the address too, and is answered like an order that is not there.
  const open = query.order === undefined ? "" : typeof query.order === "string" ? query.order.slice(0, 40) || "-" : "-";

  /** Another choice keeps the others, starts at the first page and closes the order. */
  function address(change: { business?: string; status?: string; period?: string; search?: string; page?: number; order?: string } = {}) {
    const next = { business: store, status, period, search, page: 1, order: "", ...change };
    const params = new URLSearchParams({ tab: "orders" });
    if (next.business) params.set("store", next.business);
    if (next.status !== "all") params.set("status", next.status);
    if (next.period !== "all") params.set("period", next.period);
    if (next.search) params.set("search", next.search);
    if (next.page > 1) params.set("page", String(next.page));
    if (next.order) params.set("order", next.order);
    return `/vendor/home?${params}`;
  }

  const title = t("الطلبات", "Orders");
  const opened = await openVendorPage({ query, lang, tab: "orders", title, here: business => address({ business, page: number, order: open }),
    failure: t("تعذّر تحميل الطلبات.", "Couldn’t load orders.") });
  if (!opened.open) return opened.view;

  const wanted = { period, search, page: String(number), size: String(size), ...(status !== "all" && { status }) };
  const found = open ? await openStoreOrder(opened.member, wanted, open) : await findStoreOrders(opened.member, wanted);
  if (!found.ok) return found.code === "denied" ? opened.denied() : opened.failed();
  const { orders, total, counts } = found.value;
  const last = Math.max(1, Math.ceil(total / size));
  if (number > last) redirect(address({ page: last, order: open }));

  // null: there is no such order for this store.
  const details = "opened" in found.value ? found.value.opened as StoreOrderDetails | null : undefined;
  const back = address({ page: number }) + (orders.some(({ id }) => id === details?.id) ? `#order-${details?.id}` : "");

  const filtered = status !== "all" || period !== "all" || search !== "";
  const clear = filtered && <a className={styles.secondary} href={address({ status: "all", period: "all", search: "" })}>
    {t("مسح البحث والفلاتر", "Clear search and filters")}</a>;
  const words = { number: t("رقم الطلب", "Order number"), products: t("المنتجات", "Products"), date: t("التاريخ", "Date"),
    total: t("الإجمالي", "Total"), status: t("الحالة", "Status") };
  const find = t("ابحث برقم الطلب أو اسم المنتج", "Search by order number or product");

  return opened.show(<><section className={`${styles.panel} ${own.panel}`} aria-label={title}>
    <form className={`${styles.tools} ${own.form}`} role="search" action="/vendor/home">
      <input type="hidden" name="tab" value="orders" />
      <input type="hidden" name="store" value={opened.store} />
      {status !== "all" && <input type="hidden" name="status" value={status} />}
      {period !== "all" && <input type="hidden" name="period" value={period} />}
      <div className={`${styles.search} ${own.search}`}>
        <input id="order-search" type="search" name="search" defaultValue={search} maxLength={100} dir="auto"
          aria-label={find} placeholder={find} />
      </div>
      <button className={styles.secondary}>{t("بحث", "Search")}</button>
    </form>
    <nav className={`${styles.filters} ${page.filters}`} aria-label={t("الفترة", "Period")}>
      {(Object.keys(periods) as Period[]).map(key => <a key={key} href={address({ period: key })}
        aria-current={key === period ? "true" : undefined}>{periods[key][lang]}</a>)}
    </nav>
    <nav className={`${styles.filters} ${page.filters}`} aria-label={words.status}>
      {(["all", ...orderStates] as const).map(key => <a key={key} className={own.state} href={address({ status: key })}
        aria-current={key === status ? "true" : undefined}>{states[key][lang]} <bdi>{counts[key]}</bdi></a>)}
    </nav>
    {orders.length ? <>
      <div className={own.found}>
        <p className={styles.results}>{t("عدد النتائج", "Results")} · <bdi>{total}</bdi></p>
        {clear}
      </div>
      <table className={`${styles.records} ${own.orders}`} aria-label={title}>
        <thead><tr>{Object.entries(words).map(([key, word]) => <th key={key} scope="col">{word}</th>)}</tr></thead>
        <tbody>{orders.map(order => <tr key={order.id} data-order={order.id}>
          <td><VendorOrderLink id={`order-${order.id}`} href={address({ page: number, order: order.id })}><bdi>{order.number}</bdi></VendorOrderLink></td>
          <td data-label={words.products}><ul>{order.lines.map(line => {
            const option = lang === "ar" ? line.optionAr : line.optionEn;
            return <li key={line.line}><bdi>{lang === "ar" ? line.nameAr : line.nameEn}</bdi>
              {option && <> · <bdi>{option}</bdi></>} <bdi dir={lang === "ar" ? "rtl" : "ltr"}>× {line.quantity}</bdi></li>;
          })}</ul></td>
          <td data-label={words.date}><time dateTime={order.placedAt}>{day(order.placedAt, lang)}</time></td>
          <td data-label={words.total}><bdi>{money(order.totalMinor, lang)}</bdi></td>
          <td data-label={words.status}><span className={styles.badge}>{states[stateOf(order)][lang]}</span></td>
        </tr>)}</tbody>
      </table>
      {last > 1 && <nav className={own.pages} aria-label={t("صفحات الطلبات", "Order pages")}>
        {number > 1 && <a href={address({ page: number - 1 })}>{t("السابق", "Previous")}</a>}
        <span>{t(`صفحة ${number} من ${last}`, `Page ${number} of ${last}`)}</span>
        {number < last && <a href={address({ page: number + 1 })}>{t("التالي", "Next")}</a>}
      </nav>}
    </> : <div className={`${styles.empty} ${own.none}`}>
      <p role="status">{filtered ? t("لا توجد طلبات مطابقة.", "No matching orders.") : t("لا توجد طلبات بعد.", "No orders yet.")}</p>
      {clear}
    </div>}
  </section>
    {details !== undefined && <VendorOrderDetails lang={lang} order={details} closeHref={back}
      state={details && { key: stateOf(details), word: states[stateOf(details)][lang] }} />}
  </>);
}
