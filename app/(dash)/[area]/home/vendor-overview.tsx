import { ArrowUpRight, CircleCheck, Package, ShoppingBag, Truck } from "lucide-react";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import { findStoreOrders } from "../../../../lib/server/orders";
import { listProducts } from "../../../../lib/server/products";
import type { Member } from "../../../../lib/server/request";
import { countOrdersByDay, type OrderDay } from "../../../../lib/server/store-order-days";
import { openVendorPage, vendorLang, type VendorQuery } from "./vendor-page";
import chart from "./vendor-overview.module.css";

type Lang = "ar" | "en";
type Overview = { new: number; processing: number; completed: number; published: number; days: OrderDay[] };

/** The chart covers these days, today included. */
const days = 30;

const cards = [
  { key: "new", tab: "orders", icon: ShoppingBag, ar: "طلبات جديدة", en: "New orders" },
  { key: "processing", tab: "orders", icon: Truck, ar: "قيد التنفيذ", en: "Processing" },
  { key: "completed", tab: "orders", icon: CircleCheck, ar: "طلبات مكتملة", en: "Completed orders" },
  { key: "published", tab: "products", icon: Package, ar: "منتجات منشورة", en: "Published products" },
] as const;

/** Every number of the overview, or none: one read that is refused refuses all of it. */
async function readVendorOverview(member: Member): Promise<Overview | "denied" | "failed"> {
  // Each list counts the whole store whatever its page size, so no rows are needed here.
  const [orders, products, perDay] = await Promise.all([
    findStoreOrders(member, { size: "1" }), listProducts(member, { size: "1" }), countOrdersByDay(member, days),
  ]);
  if (orders.ok && products.ok && perDay.ok) {
    const { new: fresh, processing, completed } = orders.value.counts;
    return { new: fresh, processing, completed, published: products.value.counts.published, days: perDay.value };
  }
  return [orders, products, perDay].some(answer => !answer.ok && answer.code === "denied") ? "denied" : "failed";
}

/** The stored numbers of one store. A card opens the list that holds exactly the rows it counts. */
function OverviewContent({ overview, store, lang }: { overview: Overview; store: string; lang: Lang }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  // The period is always in the address, so that a list never opens on a shorter one.
  const address = (tab: string, status: string) =>
    `/vendor/home?${new URLSearchParams({ tab, store, status, period: "all" })}`;
  const date = (day: string, year?: "numeric") => new Intl.DateTimeFormat(
    lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { day: "numeric", month: "short", year, timeZone: "UTC" },
  ).format(new Date(day));
  const total = overview.days.reduce((sum, { orders }) => sum + orders, 0);
  const most = Math.max(1, ...overview.days.map(({ orders }) => orders));
  const busy = overview.days.filter(({ orders }) => orders > 0).reverse();

  return <>
    <section aria-labelledby="totals">
      <h2 id="totals">{t("إجمالي المتجر", "Store totals")}</h2>
      <p className={styles.caption}>{t("منذ بداية المتجر وحتى الآن", "All time")}</p>
      <div className={`${styles.metrics} ${chart.cards}`}>{cards.map(({ key, tab, icon: Icon, ...name }) =>
        <a key={key} className={styles.metric} href={address(tab, key)} data-testid={"card-" + key}>
          <span className={styles.symbol}><Icon size={20} aria-hidden="true" /></span>
          <span>{name[lang]}</span>
          <strong><bdi>{overview[key]}</bdi></strong>
          <ArrowUpRight size={17} aria-hidden="true" className={styles.arrow} />
        </a>)}
      </div>
    </section>
    <section className={styles.panel} aria-labelledby="daily">
      <div className={styles.between}>
        <h2 id="daily">{t("الطلبات اليومية", "Daily orders")}</h2>
        <span className={styles.muted}>{t("إجمالي الفترة", "Period total")} <strong><bdi data-testid="chart-total">{total}</bdi></strong></span>
      </div>
      <p className={styles.caption}>{t(`آخر ${days} يومًا، وتشمل الطلبات الملغاة ولا تشمل غير المدفوعة`,
        `Last ${days} days. Includes cancelled orders, not unpaid ones`)}</p>
      {/* The table below says the same in words. */}
      <div className={chart.bars} aria-hidden="true">{overview.days.map(({ day, orders }) =>
        <span key={day} data-orders={orders || undefined} style={{ height: `${100 * orders / most}%` }} />)}</div>
      <div className={chart.ends} aria-hidden="true">
        <span>{date(overview.days[0].day)}</span><span>{date(overview.days[overview.days.length - 1].day)}</span>
      </div>
      {busy.length ? <details className={styles.series} data-testid="chart-days">
        <summary>{t("الأيام التي وصلت فيها طلبات", "Days with orders")}</summary>
        <table>
          <thead><tr><th scope="col">{t("التاريخ", "Date")}</th><th scope="col">{t("عدد الطلبات", "Orders")}</th></tr></thead>
          <tbody>{busy.map(({ day, orders }) => <tr key={day} data-day={day}>
            <td><time dateTime={day}>{date(day, "numeric")}</time></td><td><bdi>{orders}</bdi></td>
          </tr>)}</tbody>
        </table>
      </details> : <p>{t("لم تصل طلبات في هذه الفترة.", "No orders in this period.")}</p>}
    </section>
  </>;
}

/** The stored overview of one store. The shared vendor page does sign-in, the choice of store, rights and navigation. */
export async function VendorOverview({ query }: { query: VendorQuery }) {
  const lang = await vendorLang();
  const opened = await openVendorPage({
    query, lang, tab: "home", title: lang === "ar" ? "نظرة عامة" : "Overview",
    failure: lang === "ar" ? "تعذّر تحميل النظرة العامة." : "Couldn’t load the overview.",
    here: store => "/vendor/home?tab=home" + (store && "&store=" + store),
  });
  if (!opened.open) return opened.view;
  const { store, member, show, failed, denied } = opened;
  const overview = await readVendorOverview(member);
  if (overview === "denied") return denied();
  if (overview === "failed") return failed();
  return show(<OverviewContent overview={overview} store={store} lang={lang} />);
}
