"use client";
import { ChevronDown, Clock3, Eye, Inbox, ScanSearch, Tag } from "lucide-react";
import { useState } from "react";
import type { Locale } from "../../lib/catalog";
import { groups, groupWords, offerWords, readRequests, requestAddress, requestsAddress, requestsTitle, underWay, type RequestsAddress, type Rows } from "../../lib/factory-requests";
import { countDays, countUnits, shown } from "../../lib/factories";
import { fileAddress } from "../../lib/manufacturing";
import { day } from "../../lib/supplier-orders";
import { months, monthWords } from "../../lib/supplier-quotes";
import { Said } from "./factories";
import { useList } from "./supplier-list";
import { Filters, Pages } from "./supplier-requests";
import css from "./factory-requests.module.css";
import shared from "./products.module.css";
import orders from "./supplier-orders.module.css";
import requests from "./supplier-requests.module.css";

/** F002: what traders asked this factory to make. */
export function FactoryRequests({ lang, store, address, list }: { lang: Locale; store: string; address: RequestsAddress; list: Rows }) {
  const { items, total, page, pageSize, counts, averageDays, skus } = list, t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [message, setMessage] = useState<string[]>([]);
  const href = (now: RequestsAddress, change: Partial<RequestsAddress>) => requestsAddress(store, now, change);
  const { waiting, chosen, words, setWords, panel, go, type } = useList({ lang, address, list, page, rows: items.map(({ id }) => id).join(), href, read: readRequests, say: setMessage });
  const number = (count = 0) => count.toLocaleString("en-US");
  const figures = [
    [Inbox, t("طلبات جديدة", "New requests"), number(counts.new)], [ScanSearch, t("قيد المراجعة", "In review"), number(counts.review)], [Tag, t("جاهزة للتسعير", "Ready to price"), number(counts.ready)],
    [Clock3, t("متوسط مدة التنفيذ", "Average production time"), averageDays === null ? t("لم يكتمل طلب بعد", "Nothing completed yet") : averageDays ? countDays(averageDays, lang) : t("أقل من يوم", "Less than a day")],
  ] as const;
  const head = [t("رقم الطلب", "Request no."), t("التاجر", "Trader"), t("المنتج", "Product"), t("المواصفات", "Specifications"), t("الحالة", "Status"), t("الكمية", "Quantity"), t("الحد الأدنى للطلب", "Minimum order"), t("تاريخ الطلب", "Request date"), t("الإجراءات", "Actions")];
  const cut = (text: string) => text && <span className={shared.cutText} title={text}><bdi>{text}</bdi></span>, small = (text: string) => text && <small className={shared.cutText} title={text}><bdi>{text}</bdi></small>;
  return (
    <div className={shared.page}>
      <div className={shared.head}><div><h1 tabIndex={-1}>{requestsTitle[lang]}</h1><p>{t("راجع طلبات التجار وابدأ مشاريع التصنيع الجديدة", "Review what traders ask for and start new production")}</p></div></div>
      <ul className={orders.figures}>{figures.map(([Icon, name, value]) => <li key={name}><span className={orders.round}><Icon size={24} strokeWidth={1.5} aria-hidden="true" /></span>
        <span><span>{name}</span><b><bdi>{value}</bdi></b></span></li>)}</ul>
      <Filters lang={lang} label={t("ابحث باسم التاجر أو رقم الطلب", "Trader or request number")} words={words} type={type} search={() => go({}, true)} stage={chosen.stage} choose={stage => go({ stage })}
        options={groups.map(group => [group, (underWay.includes(group) ? "– " : "") + t(...groupWords[group]) + (counts[group] === undefined ? "" : ` (${counts[group]})`)])}>
        {(skus.length > 0 || chosen.sku) && <label className={shared.pick + " " + css.sku}><select aria-label={t("المنتج", "Product")} value={chosen.sku} onChange={event => go({ sku: event.target.value })}><option value="">{t("كل المنتجات", "All products")}</option>
          {[...new Set([...skus, ...chosen.sku ? [chosen.sku] : []])].map(sku => <option key={sku} value={sku}>{sku}</option>)}</select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></label>}
        <label className={shared.pick + " " + css.month}><select aria-label={t("الفترة", "Period")} value={chosen.month} onChange={event => go({ month: event.target.value })}><option value="">{t("كل الفترات", "All periods")}</option>
          {/* An old link may name an older month. */}
          {[...new Set([...months(), ...chosen.month ? [chosen.month] : []])].map(month => <option key={month} value={month}>{monthWords(month, lang)}</option>)}</select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></label>
      </Filters>
      <section ref={panel} className={waiting ? shared.panel + " " + shared.waiting : shared.panel} aria-label={t("قائمة الطلبات", "Request list")} aria-busy={waiting}>
        {items.length ? (
          <table className={shared.list + " " + css.list} role="table" aria-label={requestsTitle[lang]}>
            <thead role="rowgroup"><tr role="row">{head.map(name => <th role="columnheader" scope="col" key={name}>{name}</th>)}</tr></thead>
            <tbody role="rowgroup">{items.map(one => <tr role="row" key={one.id}>
              <td role="cell" data-l={head[0]}><b><bdi>#{one.number}</bdi></b></td>
              <td role="cell" data-l={head[1]}><span className={css.two}>{cut(shown(one.trader?.name, lang) || t("بلا اسم منشور", "No public name"))}{small(shown(one.trader?.city, lang))}</span></td>
              <td role="cell" data-l={head[2]}><span className={css.product}>{one.picture && <img src={fileAddress(store, one.picture)} alt="" loading="lazy" />}<span className={css.two}>{cut(shown(one.productType, lang))}{small(one.sku ? "SKU: " + one.sku : "")}</span></span></td>
              <td role="cell" data-l={head[3]}>{one.sizes || shown(one.color, lang) ? <span className={css.two}>{small(one.sizes ? t("المقاسات: ", "Sizes: ") + one.sizes : "")}{small(shown(one.color, lang) && t("اللون: ", "Colour: ") + shown(one.color, lang))}</span> : "–"}</td>
              <td role="cell" data-l={head[4]}><span className={shared.pill + " " + requests.pill} data-tone={one.status}>{t(...offerWords[one.status])}</span></td>
              <td role="cell" data-l={head[5]}>{countUnits(one.quantity, lang)}</td>
              <td role="cell" data-l={head[6]}>{countUnits(one.minimumUnits, lang)}</td>
              <td role="cell" data-l={head[7]}>{day(one.sentAt, lang)}</td>
              <td role="cell" data-l={head[8]}><a className={shared.act} aria-label={t("عرض تفاصيل الطلب ", "View request ") + one.number} href={requestAddress(store, one.id)}><Eye size={18} strokeWidth={1.5} aria-hidden="true" /></a></td>
            </tr>)}</tbody>
          </table>
        ) : address.search || address.stage || address.month || address.sku ? (
          <div className={shared.empty}><p>{t("لا يوجد طلب مطابق. غيّر البحث أو التصفية.", "No request matches. Change the search or the filter.")}</p>
            <button type="button" className={requests.link} onClick={() => { setWords(""); go({ search: "", stage: "", month: "", sku: "" }); }}>{t("عرض كل الطلبات", "Show all requests")}</button></div>
        ) : <p className={shared.empty}>{t("لا توجد طلبات بعد. يظهر الطلب هنا عندما يرسله تاجر إلى مصنعك.", "No requests yet. A request appears here when a trader sends it to your factory.")}</p>}
      </section>
      <Pages lang={lang} page={page} pages={Math.ceil(total / pageSize)} to={n => href(address, { page: String(n) })} />
      <Said lang={lang} lines={message} close={() => setMessage([])} />
    </div>
  );
}
