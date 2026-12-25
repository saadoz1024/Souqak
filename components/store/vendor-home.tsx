// The home of a vendor's store: V010 before it opens, V053 afterwards. Drawn on the server, nothing in it needs a script.
import { ArrowLeft, Bell, CalendarDays, ChartColumn, ChevronLeft, CirclePlus, ExternalLink, Eye, Factory, FileText, Mail, MessageCircle, Package, ShieldCheck,
  ShoppingBag, Store, Tag, Timer, Truck, Users, Wallet, type LucideIcon } from "lucide-react";
import type { Locale, Text } from "../../lib/catalog";
import { countProducts } from "../../lib/count";
import { ago, settingUp, since, stepsLeft, type Home, type Part } from "../../lib/vendor-home";
import { beforeDiscount, destination, listAddress, money, readAddress } from "../../lib/vendor-orders";
import { OrderFigures, StagePill } from "./vendor-order-parts";
import shared from "./products.module.css";
import css from "./vendor-home.module.css";

/** Each opens a page that asks for the same right again. */
const actions: { right: string; href: string; icon: LucideIcon; ar: string; en: string }[] = [
  { right: "vendor.catalog.write", href: "/vendor/products/new", icon: CirclePlus, ar: "إضافة منتج", en: "Add a product" },
  { right: "vendor.store.write", href: "/vendor/settings/store", icon: Store, ar: "تعديل بيانات المتجر", en: "Edit store details" },
  { right: "vendor.shipping.write", href: "/vendor/settings/shipping", icon: Truck, ar: "إعداد الشحن", en: "Set up shipping" },
];
const topics: Record<string, LucideIcon> = {
  orders: ShoppingBag, payments: Wallet, customers: Users, messages: MessageCircle, quotes: FileText, production: Factory,
  stock: Package, offers: Tag, stores: Store, reports: ChartColumn, team: Users, security: ShieldCheck,
};
const everyOrder = readAddress(new URLSearchParams());

/** In place of a part that this person may not see, or that could not be read. */
function Quiet({ why, lang }: { why: "denied" | "failed"; lang: Locale }) {
  return why === "denied" ? <p className={css.quiet}>{lang === "ar" ? "لا يظهر لك هذا الجزء. اطلب صلاحيته من مالك المتجر." : "This part is not shown to you. Ask the store's owner for the right to see it."}</p>
    : <p className={css.quiet}>{lang === "ar" ? "تعذّر تحميل هذا الجزء الآن." : "This part could not be loaded just now."} <a href="">{lang === "ar" ? "حاول مرة أخرى" : "Try again"}</a></p>;
}

export function VendorHome({ lang, store, name, active, rights, home, now, visit, art }: {
  lang: Locale;
  store: string;
  name: Text;
  /** False while Souqak has stopped the store. */
  active: boolean;
  rights: readonly string[];
  home: Home;
  now: number;
  /** The store's own public page, null while shoppers cannot open it. */
  visit: string | null;
  /** The approved drawings. They are private, so a server may have them or not. */
  art: { setup: string | null; transfer: string | null; balance: string | null };
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { orders, notices, email } = home, opening = home.opening.value, setup = settingUp(home, active);
  const missing = opening?.missing.length ?? 0;
  const may = active ? actions.filter(({ right }) => rights.includes(right)) : [];
  const at = "?store=" + store;
  const figure = <T,>(part: Part<T>, words: (value: T) => string) => part.why
    ? <span className={css.none}>{part.why === "denied" ? t("لا يظهر لك", "Not shown to you") : t("تعذّر تحميله", "Could not be loaded")}</span>
    : <b><bdi>{words(part.value)}</bdi></b>;

  return (
    <div className={shared.page}>
      <h1 className="spoken">{t("الرئيسية", "Home")}</h1>
      {!active && <p className={shared.closed}>{t("متجرك مغلق حاليًا. لا يراه المتسوقون.", "Your store is closed at the moment. Shoppers do not see it.")}</p>}

      <div className={css.top}>
        <div className={css.main}>
          {setup && (
            <section className={css.setup} aria-labelledby="home-setup">
              {art.setup ? <img src={art.setup} alt="" width={86} height={92} /> : <span className={css.sign}><Store size={44} strokeWidth={1.25} aria-hidden="true" /></span>}
              <div><h2 id="home-setup">{missing ? t("أكمل إعداد متجرك", "Finish setting up your store") : t("متجرك جاهز للافتتاح", "Your store is ready to open")}</h2>
                <p>{missing ? stepsLeft(missing, lang) : t("اكتملت كل الخطوات. يراه المتسوقون بعد أن تفتحه.", "All steps are done. Shoppers see it once you open it.")}</p></div>
              <a href={"/vendor/start" + at}><span>{missing ? t("أكمل إعداد متجرك", "Finish setup") : t("اذهب إلى الافتتاح", "Go to opening")}</span>
                <ArrowLeft className={css.turn} size={18} strokeWidth={1.75} aria-hidden="true" /></a>
            </section>
          )}
          {home.opening.why === "failed" && <div className={css.card + " " + css.alone}><Quiet why="failed" lang={lang} /></div>}
          {orders.value ? <OrderFigures lang={lang} counts={orders.value.all} small={setup} /> : <div className={css.card + " " + css.alone}><Quiet why={orders.why} lang={lang} /></div>}

          <section className={css.card + " " + css.payments} aria-labelledby="home-payments">
            <header><h2 id="home-payments">{t("المدفوعات", "Payments")}</h2>
              {home.money.value?.simulated && <p>{t("مبالغ تجريبية: لا يُدفع مال حقيقي بعد.", "Simulated amounts: no real money is paid yet.")}</p>}</header>
            {home.money.value ? (
              <ul>
                <li className={css.wait} data-money="transfer"><span><span>{t("قيد التحويل", "Being transferred")}</span><b><bdi>{money(home.money.value.inTransfer, lang)}</bdi></b></span>
                  {art.transfer ? <img src={art.transfer} alt="" width={117} height={95} /> : <Timer size={48} strokeWidth={1.25} aria-hidden="true" />}</li>
                <li className={css.free} data-money="available"><span><span>{t("الرصيد المتاح", "Available balance")}</span><b><bdi>{money(home.money.value.available, lang)}</bdi></b>
                  {home.money.value.onTheWay > 0 && <small>{t("في الطريق إليك: ", "On the way to you: ")}<bdi>{money(home.money.value.onTheWay, lang)}</bdi></small>}</span>
                  {art.balance ? <img src={art.balance} alt="" width={117} height={95} /> : <Wallet size={48} strokeWidth={1.25} aria-hidden="true" />}</li>
              </ul>
            ) : <Quiet why={home.money.why} lang={lang} />}
          </section>
        </div>

        <section className={css.card + " " + css.store} aria-labelledby="home-store">
          <span className={css.logo}><Store size={36} strokeWidth={1.5} aria-hidden="true" /></span>
          <h2 id="home-store"><bdi>{name[lang]}</bdi></h2>
          {(email.value || email.why === "failed") && <p><Mail size={16} strokeWidth={1.5} aria-hidden="true" />{email.value ? <bdi>{email.value}</bdi> : t("تعذّر تحميل بريد المتجر.", "The store's e-mail could not be loaded.")}</p>}
          {(setup || opening?.openedAt) && <p><CalendarDays size={16} strokeWidth={1.5} aria-hidden="true" />{opening?.openedAt ? since(opening.openedAt, lang) : t("لم يُفتح بعد", "Not open yet")}</p>}
          <ul>
            <li data-figure="products"><span><ShoppingBag size={18} strokeWidth={1.5} aria-hidden="true" /></span><span><span>{t("عدد المنتجات", "Products")}</span>{figure(home.products, count => countProducts(count, lang))}</span></li>
            <li data-figure="sales"><span><ChartColumn size={18} strokeWidth={1.5} aria-hidden="true" /></span><span><span>{t("المبيعات في آخر سنة", "Sales in the last year")}</span>{figure(home.sales, minor => money(minor, lang))}</span></li>
          </ul>
          {visit && <a href={visit}><ExternalLink size={18} strokeWidth={1.75} aria-hidden="true" />{t("عرض المتجر", "View store")}</a>}
        </section>
      </div>

      {may.length > 0 && (
        <section className={css.card + " " + css.quick} aria-labelledby="home-quick">
          <h2 id="home-quick">{t("إجراءات سريعة", "Quick actions")}</h2>
          <ul>{may.map(({ href, icon: Icon, ar, en }) => <li key={href}><a href={href + at}><span><Icon size={22} strokeWidth={1.75} aria-hidden="true" /></span>{t(ar, en)}</a></li>)}</ul>
        </section>
      )}

      <div className={css.bottom}>
        <section className={css.card + " " + css.latest} aria-labelledby="home-orders">
          <header><h2 id="home-orders">{t("آخر الطلبات", "Latest orders")}</h2>
            {orders.value && <a href={listAddress(store, everyOrder)}>{t("عرض الكل", "View all")}<ChevronLeft className={css.turn} size={16} strokeWidth={1.75} aria-hidden="true" /></a>}</header>
          {!orders.value ? <Quiet why={orders.why} lang={lang} /> : orders.value.orders.length ? (
            <table className={shared.list + " " + css.list} role="table" aria-labelledby="home-orders">
              <thead role="rowgroup"><tr role="row">
                {[t("رقم الطلب", "Order number"), t("العميل", "Customer"), t("السعر", "Price"), t("الحالة", "Status"), t("الإجراءات", "Actions")].map(title => <th role="columnheader" scope="col" key={title}>{title}</th>)}
              </tr></thead>
              <tbody role="rowgroup">
                {orders.value.orders.map(one => (
                  <tr role="row" key={one.id}>
                    <td role="cell" data-l={t("رقم الطلب", "Order number")}><bdi>{one.number}</bdi></td>
                    <td role="cell" data-l={t("العميل", "Customer")}><span className={shared.cutText} title={destination(one).name}><bdi>{destination(one).name}</bdi></span></td>
                    <td role="cell" data-l={t("السعر", "Price")}><bdi>{money(beforeDiscount(one), lang)}</bdi></td>
                    <td role="cell" data-l={t("الحالة", "Status")}><StagePill stage={one.stage} lang={lang} /></td>
                    <td role="cell" data-l={t("الإجراءات", "Actions")}><a className={shared.act} href={listAddress(store, everyOrder, { order: one.id })} aria-label={t("عرض تفاصيل الطلب ", "Show the details of order ") + one.number}><Eye size={18} strokeWidth={1.5} aria-hidden="true" /></a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className={css.quiet}>{t("لا توجد طلبات بعد. يظهر الطلب هنا بعد أن يدفع العميل ثمنه.", "No orders yet. An order appears here once the customer has paid for it.")}</p>}
        </section>

        <section className={css.card + " " + css.notices} aria-labelledby="home-notices">
          <header><h2 id="home-notices">{t("الإشعارات", "Notifications")}</h2></header>
          {!notices.value ? <Quiet why={notices.why} lang={lang} /> : notices.value.length ? (
            <ul>
              {notices.value.map(({ id, topic, titleAr, titleEn, textAr, textEn, at: when }) => {
                const Icon = topics[topic] ?? Bell;
                return (
                  <li key={id}><span className={css.dot} data-topic={topic}><Icon size={18} strokeWidth={1.5} aria-hidden="true" /></span>
                    <div><b>{t(titleAr, titleEn)}</b><span>{t(textAr, textEn)}</span></div><time dateTime={when}>{ago(when, now, lang)}</time></li>
                );
              })}
            </ul>
          ) : <p className={css.quiet}>{t("لا توجد إشعارات بعد.", "No notifications yet.")}</p>}
        </section>
      </div>
    </div>
  );
}
