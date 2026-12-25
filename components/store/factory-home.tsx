import { ArrowUpLeft, ArrowUpRight, ChevronLeft, ChevronRight, CircleCheck, ClipboardList, Eye, Factory, FilePlus2, Inbox } from "lucide-react";
import type { Locale, Text } from "../../lib/catalog";
import { countUnits, shown } from "../../lib/factories";
import { actionsOf, everything, figuresOf, homeAddress, requestsIn, shownProducts, shownRequests, type Action, type Figure, type Home } from "../../lib/factory-home";
import { offerWords, requestAddress } from "../../lib/factory-requests";
import { day } from "../../lib/supplier-orders";
import css from "./factory-home.module.css";
import shared from "./products.module.css";
import requests from "./supplier-requests.module.css";

const icons: Record<Figure["key"], typeof Eye> = { all: ClipboardList, completed: CircleCheck, new: Inbox, production: Factory };
const signs: Record<Action["key"], typeof Eye> = { requests: ClipboardList, quote: FilePlus2 };

/** The factory's home, F001. A part that this person may not see is left out. */
export function FactoryHome({ lang, store, name, permissions, home }: { lang: Locale; store: string; name: Text; permissions: readonly string[]; home: Home }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const Corner = lang === "ar" ? ArrowUpLeft : ArrowUpRight, Onward = lang === "ar" ? ChevronLeft : ChevronRight;
  const { fresh, asked, notices } = home, figures = figuresOf(store, home), actions = actionsOf(store, permissions, home), called = shown(name, lang);
  const head = [t("رقم الطلب", "Request no."), t("التاجر", "Trader"), t("المواصفات", "Specifications"), t("الكمية", "Quantity"), t("الحالة", "Status"), t("تاريخ الطلب", "Request date"), t("الإجراءات", "Actions")];
  const most = [t("المنتج", "Product"), t("عدد الطلبات", "Requests"), t("القطع المطلوبة", "Units requested")];
  const heads = (names: string[]) => <thead role="rowgroup"><tr role="row">{names.map(one => <th role="columnheader" scope="col" key={one}>{one}</th>)}</tr></thead>;
  const two = (first: string, second: string) => <span className={css.two}><span className={shared.cutText} title={first}><bdi>{first}</bdi></span>
    {second && <small className={shared.cutText} title={second}><bdi>{second}</bdi></small>}</span>;
  return (
    <div className={shared.page}>
      <div className={shared.head}><div><h1>{called ? <>{t("أهلاً، ", "Welcome, ")}<bdi>{called}</bdi></> : t("أهلاً بك", "Welcome")}</h1>
        <p>{t("إليك نظرة عامة على عمليات مصنعك اليوم.", "Here is an overview of your factory’s work today.")}</p></div></div>

      {Object.values(home).some(({ kind }) => kind === "failed") && (
        <div className={css.failed} role="alert"><p>{t("تعذّر تحميل جزء من هذه الصفحة الآن، وهو غير ظاهر هنا.", "A part of this page could not be loaded just now, so it is not shown here.")}</p>
          <a href={homeAddress(store)}>{t("حمّل الصفحة من جديد", "Load the page again")}</a></div>
      )}

      {figures.length > 0 && (
        <ul className={css.figures} aria-label={t("ملخص المصنع", "Factory summary")}>
          {figures.map(({ key, words, count, href }) => {
            const Icon = icons[key];
            return <li key={key}><a className={css.figure} href={href} data-tone={key}><span className={css.round}><Icon size={24} strokeWidth={1.5} aria-hidden="true" /></span>
              <span><span>{t(...words)}</span><b><bdi>{count.toLocaleString("en-US")}</bdi></b></span></a></li>;
          })}
        </ul>
      )}

      {actions.length > 0 && (
        <section className={css.quick} aria-labelledby="home-quick">
          <h2 id="home-quick">{t("إجراءات سريعة", "Quick actions")}</h2>
          <ul>{actions.map(({ key, words, more, count, href }) => {
            const Icon = signs[key];
            const inside = <><span className={css.round}><Icon size={24} strokeWidth={1.5} aria-hidden="true" /></span>
              <span><b>{t(...words)}</b><span>{t(...more)}{count !== undefined && <> <bdi>{count.toLocaleString("en-US")}</bdi></>}</span></span></>;
            return <li key={key}>{href ? <a className={css.action} href={href}>{inside}<Corner className={css.corner} size={16} strokeWidth={1.5} aria-hidden="true" /></a>
              : <div className={css.action + " " + css.later}>{inside}</div>}</li>;
          })}</ul>
        </section>
      )}

      {fresh.kind === "open" && (
        <section className={shared.panel + " " + css.part} aria-labelledby="home-new">
          <div className={css.bar}><h2 id="home-new">{t("طلبات جديدة", "New requests")}</h2>
            {everything(fresh.value) > 0 && <a href={requestsIn(store, fresh.value.items.length ? "new" : "")} aria-label={fresh.value.items.length ? t("عرض الكل: الطلبات الجديدة", "View all new requests") : t("عرض الكل: طلبات التصنيع", "View all requests")}>
              <span>{t("عرض الكل", "View all")}</span><Onward size={16} strokeWidth={1.5} aria-hidden="true" /></a>}</div>
          {fresh.value.items.length ? (
            <table className={shared.list + " " + css.list} role="table" aria-labelledby="home-new">{heads(head)}
              <tbody role="rowgroup">{fresh.value.items.slice(0, shownRequests).map(one => <tr role="row" key={one.id}>
                <td role="cell" data-l={head[0]}><b><bdi>#{one.number}</bdi></b></td>
                <td role="cell" data-l={head[1]}>{two(shown(one.trader?.name, lang) || t("بلا اسم منشور", "No public name"), shown(one.trader?.city, lang))}</td>
                <td role="cell" data-l={head[2]}>{two(shown(one.productType, lang) || "–", [one.sizes?.trim(), shown(one.color, lang)].filter(Boolean).join(" · "))}</td>
                <td role="cell" data-l={head[3]}>{countUnits(one.quantity, lang)}</td>
                <td role="cell" data-l={head[4]}><span className={shared.pill + " " + requests.pill} data-tone={one.status}>{t(...offerWords[one.status])}</span></td>
                <td role="cell" data-l={head[5]}>{day(one.sentAt, lang)}</td>
                <td role="cell" data-l={head[6]}><a className={shared.act + " " + css.act} aria-label={t("عرض تفاصيل الطلب ", "View request ") + one.number} href={requestAddress(store, one.id)}><Eye size={18} strokeWidth={1.5} aria-hidden="true" /></a></td>
              </tr>)}</tbody>
            </table>
          ) : <p className={shared.empty}>{everything(fresh.value) ? t("لا توجد طلبات جديدة الآن.", "No new requests right now.")
            : t("لا توجد طلبات بعد. يظهر الطلب هنا عندما يرسله تاجر إلى مصنعك.", "No requests yet. A request appears here when a trader sends it to your factory.")}</p>}
        </section>
      )}

      {asked.kind === "open" && (
        <section className={shared.panel + " " + css.part} aria-labelledby="home-most">
          <div className={css.bar}><h2 id="home-most">{t("أكثر المنتجات طلباً", "Most requested products")}</h2><p>{t("آخر 30 يوماً", "The last 30 days")}</p></div>
          {asked.value.mostRequested.length ? (
            <table className={shared.list + " " + css.most} role="table" aria-labelledby="home-most">{heads(most)}
              {/* The same product may stand in two categories: the category tells the rows apart. */}
              <tbody role="rowgroup">{asked.value.mostRequested.slice(0, shownProducts).map(({ productType, category, requests: times, units }, n) => <tr role="row" key={n}>
                <td role="cell" data-l={most[0]}>{two(shown(productType, lang) || "–", shown(category, lang))}</td>
                <td role="cell" data-l={most[1]}><bdi>{times.toLocaleString("en-US")}</bdi></td>
                <td role="cell" data-l={most[2]}>{countUnits(units, lang)}</td>
              </tr>)}</tbody>
            </table>
          ) : <p className={shared.empty}>{t("لم يصل إلى مصنعك أي طلب في آخر 30 يوماً.", "No request reached your factory in the last 30 days.")}</p>}
        </section>
      )}

      {notices.kind === "open" && (
        <section className={shared.panel + " " + css.part} aria-labelledby="home-notices">
          <div className={css.bar}><h2 id="home-notices">{t("الإشعارات", "Notifications")}</h2></div>
          {notices.value.items.length ? (
            <ul className={css.notices}>{notices.value.items.map(one => <li key={one.id}>
              <b>{shown({ ar: one.titleAr, en: one.titleEn }, lang)}</b><p>{shown({ ar: one.textAr, en: one.textEn }, lang)}</p><time dateTime={one.at}>{day(one.at, lang)}</time></li>)}</ul>
          ) : <p className={shared.empty}>{t("لا توجد إشعارات بعد.", "No notifications yet.")}</p>}
        </section>
      )}
    </div>
  );
}
