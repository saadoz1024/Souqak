"use client";
import { ArrowLeft, ArrowRight, Eye, ImageOff, Printer, ShoppingBag, SquarePen, Trash2, Wallet, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Locale } from "../../lib/catalog";
import type { ListedProduct, Product } from "../../lib/server/products";
import type { ProductFigures } from "../../lib/server/reports";
import { can, categoryName, refusalWords, shownStatus, statusWords } from "../../lib/vendor-products";
import type { WaitingParcel } from "../../lib/server/orders";
import { readOwn, waitingAddress, type Read, type WaitingParcels } from "../../lib/waybill";
import { Choice } from "../choice";
import { changed } from "./question";
import shared from "./products.module.css";
import css from "./product-panel.module.css";

const tones = { published: shared.on, draft: shared.off, archived: shared.off, waiting: shared.wait, out: shared.out, low: shared.wait };
const money = (minor: number) => (minor / 100).toLocaleString("en-US", { minimumFractionDigits: minor % 100 ? 2 : 0 });

/** V054: one product beside the list, with "Print waybill". The list behind it stays as it is. */
export function ProductPanel({ lang, owner, store, product, picture, rights, open, close, remove }: {
  lang: Locale;
  /** The account that the page was drawn for. */
  owner: string;
  store: string;
  /** Not read any more: the waybill names the store as the buyer saw it. Goes when `products.tsx` stops giving it (WISHES.md). */
  storeName?: { ar: string; en: string };
  product: ListedProduct;
  picture: string | null;
  rights: { delete: boolean; orders: boolean; figures: boolean };
  /** Whether the store itself is open. A closed one cannot delete. */
  open: boolean;
  close: () => void;
  /** Asks first, as in the list. */
  remove: () => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const box = useRef<HTMLDialogElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState<"product" | "parcels">("product");
  const [days, setDays] = useState("30"), [again, setAgain] = useState(0), [whole, setWhole] = useState(false);
  const [details, setDetails] = useState<Read<{ product: Product | null }> | null>(null);
  const [figures, setFigures] = useState<Read<ProductFigures> | null>(null);
  const [ready, setReady] = useState<Read<WaitingParcels> | null>(null), [page, setPage] = useState(1);
  const [chosen, setChosen] = useState("");
  const { id } = product, path = `/api/vendor/products/${store}/${id}`;

  // The second press of a double click must not reach what comes under the pointer.
  useEffect(() => { box.current?.showModal(); changed(); return () => changed(); }, []);
  /** Reads while the panel shows this, and lets go of an answer that comes too late. */
  function useRead<T>(wanted: boolean, address: string, set: (read: Read<T> | null) => void) {
    useEffect(() => {
      if (!wanted) return;
      const stop = new AbortController();
      set(null);
      void readOwn<T>(owner, address, stop.signal).then(read => { if (!stop.signal.aborted) set(read); });
      return () => stop.abort();
    }, [wanted, address, again]);
  }
  useRead(true, path, setDetails);
  useRead(rights.figures, `/api/vendor/reports/${store}/products/${id}?days=${days}`, setFigures);
  // Read anew each time it is opened: another person may have shipped one meanwhile.
  useRead(rights.orders && step === "parcels", waitingAddress(store, id, page), setReady);

  // Somebody shipped the last ones of this part meanwhile: show the part before.
  useEffect(() => {
    if (ready && "value" in ready && !ready.value.parcels.length && ready.value.total) setPage(Math.ceil(ready.value.total / ready.value.size));
  }, [ready]);

  /** `part`: of the waiting parcels, when there are more than one answer holds. */
  function show(next: typeof step, part = 1) {
    changed();
    setStep(next);
    setChosen("");
    setPage(part);
    requestAnimationFrame(() => { box.current?.scrollTo(0, 0); heading.current?.focus(); });
  }
  const name = t(product.nameAr, product.nameEn), state = shownStatus(product);
  const waits = ready && "value" in ready ? ready.value : null, parcels = waits?.parcels ?? [], first = waits ? (waits.page - 1) * waits.size : 0;
  const parcel = parcels.find(({ number }) => number === chosen) ?? (waits?.total === 1 ? parcels[0] : undefined);
  const found = details && "value" in details ? details.value.product : null;
  const words = found ? t(found.descriptionAr, found.descriptionEn).trim() : "", long = words.length > 160;
  /** In place of what could not be read. */
  const trouble = (read: { refusal: string }) => <div className={css.trouble} role="alert">
    <p>{read.refusal === "denied" ? t("ليست لديك صلاحية لرؤية هذا.", "You do not have the right to see this.")
      : read.refusal === "signed_out" || read.refusal === "other_account" ? refusalWords(read.refusal, lang)
        : t("تعذّر تحميل هذا الجزء الآن.", "This part could not be loaded just now.")}</p>
    {read.refusal === "signed_out" ? <a href={"/sign-in?next=" + encodeURIComponent("/vendor/products?store=" + store) + "&ended=1"}>{t("تسجيل الدخول", "Sign in")}</a>
      : read.refusal === "other_account" ? <a href="" onClick={event => { event.preventDefault(); location.reload(); }}>{t("حمّل الصفحة من جديد", "Load the page again")}</a>
        : read.refusal !== "denied" && <button type="button" onClick={() => setAgain(again + 1)}>{t("حاول مرة أخرى", "Try again")}</button>}
  </div>;
  const waiting = <p className={css.quiet} role="status">{t("جارٍ التحميل...", "Loading...")}</p>;
  // The server deletes a product only while it is hidden.
  const kept = !can("delete", product) ? t("أخفِ المنتج أولًا لتتمكن من حذفه.", "Hide the product first, then you can delete it.") : !open ? t("متجرك مغلق الآن.", "Your store is closed now.") : "";

  return (
    <dialog ref={box} className={css.panel} aria-labelledby="panel-title" onClose={close}
      onClick={event => { if (event.target === event.currentTarget) box.current?.close(); }}>
      <div className={css.inside}>
        <header className={css.top}>
          {step === "parcels" && <button type="button" className={css.icon} aria-label={t("رجوع إلى المنتج", "Back to the product")} onClick={() => show("product")}>{lang === "ar" ? <ArrowRight size={20} aria-hidden="true" /> : <ArrowLeft size={20} aria-hidden="true" />}</button>}
          <div><h2 id="panel-title" ref={heading} tabIndex={-1}>{step === "product" ? t("تفاصيل المنتج", "Product details") : t("طباعة البوليصة", "Print waybill")}</h2><p><bdi>#{product.number}</bdi></p></div>
          <button type="button" className={css.icon} aria-label={t("إغلاق", "Close")} onClick={() => box.current?.close()}><X size={22} aria-hidden="true" /></button>
        </header>

        {step === "product" ? <>
          <div className={css.name}><h3><bdi>{name}</bdi></h3><span className={shared.pill + " " + tones[state]}>{t(...statusWords[state])}</span></div>
          <div className={css.picture}>{picture ? <img src={picture} alt="" /> : <span><ImageOff size={28} strokeWidth={1.5} aria-hidden="true" />{t("لا توجد صورة", "No picture")}</span>}</div>
          <section><h3>{t("معلومات المنتج", "Product information")}</h3>
            <dl className={css.facts}>
              <div><dt>{t("السعر", "Price")}</dt><dd className={css.price}><bdi>{money(product.priceMinor)}</bdi> {t("ر.س", "SAR")}</dd></div>
              <div><dt>{t("المخزون", "Stock")}</dt><dd>{product.stock === null ? t("لم يُدخل بعد", "Not entered yet") : <bdi>{product.stock.toLocaleString("en-US")}</bdi>}</dd></div>
              <div><dt>{t("الفئة", "Category")}</dt><dd>{categoryName(product.category, lang)}</dd></div>
            </dl></section>
          <section><h3>{t("الوصف", "Description")}</h3>
            {!details ? waiting : "refusal" in details ? trouble(details) : <><p className={css.words} data-short={long && !whole || undefined}>{words || t("لا يوجد وصف.", "No description.")}</p>
              {long && <button type="button" className={css.link} aria-expanded={whole} onClick={() => setWhole(!whole)}>{whole ? t("عرض أقل", "Show less") : t("عرض المزيد", "Show more")}</button>}</>}</section>
          {rights.figures && <section><div className={css.row}><h3>{t("إحصائيات المنتج", "Product figures")}</h3>
            <Choice className={css.choice} aria-label={t("المدة", "Period")} value={days} onChange={event => setDays(event.target.value)}>
              {["7", "30", "90"].map(n => <option key={n} value={n}>{n === "7" ? t("آخر 7 أيام", "Last 7 days") : t(`آخر ${n} يومًا`, `Last ${n} days`)}</option>)}</Choice></div>
            {!figures ? waiting : "refusal" in figures ? trouble(figures) : <ul className={css.figures}>
              <li><ShoppingBag size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("الطلبات", "Orders")}</span><b><bdi>{figures.value.orders.toLocaleString("en-US")}</bdi></b></li>
              <li><Eye size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("المشاهدات", "Views")}</span><b><bdi>{figures.value.visits.toLocaleString("en-US")}</bdi></b></li>
              <li><Wallet size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("المبيعات", "Sales")}</span><b><bdi>{money(figures.value.totalMinor)}</bdi> {t("ر.س", "SAR")}</b></li>
            </ul>}</section>}
          <footer className={css.answers}>
            <button type="button" className={css.main} disabled aria-describedby="panel-note"><SquarePen size={18} strokeWidth={1.5} aria-hidden="true" />{t("تعديل المنتج", "Edit product")}</button>
            {rights.orders && <button type="button" className={css.print} onClick={() => show("parcels")}><Printer size={18} strokeWidth={1.5} aria-hidden="true" />{t("طباعة بوليصة", "Print waybill")}</button>}
            {rights.delete && <button type="button" className={css.bad} disabled={!!kept} aria-describedby={kept ? "panel-note" : undefined} onClick={() => { box.current?.close(); remove(); }}><Trash2 size={18} strokeWidth={1.5} aria-hidden="true" />{t("حذف المنتج", "Delete product")}</button>}
            <p id="panel-note">{t("التعديل غير متاح بعد.", "Editing is not available yet.")}{rights.delete && kept && " " + kept}</p>
          </footer>
        </> : <>
          <p className={css.lead}><bdi>{name}</bdi></p>
          {!ready ? waiting : "refusal" in ready ? trouble(ready) : <>
            {parcels.length ? <fieldset className={css.parcels}><legend>{t("لأي طلب؟ هذه الطرود مغلّفة وجاهزة للشحن.", "For which order? These parcels are packed and ready to ship.")}</legend>
              {parcels.map(one => {
                const mine = one.lines.filter(({ productId }) => productId === id).reduce((sum, { quantity }) => sum + quantity, 0);
                // An order can be packed in several parcels. Only the shipment number tells them apart here.
                const several = parcels.filter(({ orderId }) => orderId === one.orderId).length > 1;
                return (
                <label key={one.number}><input type="radio" name="parcel" checked={parcel?.number === one.number} onChange={() => setChosen(one.number)} />
                  <span><b><bdi>{one.order}</bdi></b><span><bdi>{one.to.name}</bdi>{one.to.city && <> · <bdi>{one.to.city}</bdi></>}</span>
                    <small>{t("الكمية من هذا المنتج: ", "Of this product: ")}<bdi>{mine}</bdi> · <bdi>{new Date(one.placedAt).toLocaleDateString(lang === "ar" ? "ar-u-nu-latn-ca-gregory" : "en-GB", { day: "numeric", month: "long", timeZone: "Asia/Riyadh" })}</bdi>{several && <> · <bdi>{one.number}</bdi></>}</small></span></label>); })}
            </fieldset> : <div className={css.none}><Printer size={28} strokeWidth={1.5} aria-hidden="true" /><p>{t("لا يوجد طلب جاهز للشحن لهذا المنتج.", "No order of this product is ready to ship.")}</p>
              <p className={css.quiet}>{t("تظهر البوليصة هنا بعد قبول الطلب وتغليفه.", "The waybill appears here once the order is accepted and packed.")}</p></div>}
            {ready.value.total > ready.value.size && <div className={css.row}>
              <button type="button" className={css.link} disabled={page === 1} onClick={() => show("parcels", page - 1)}>{t("السابق", "Previous")}</button>
              <p className={css.quiet} role="status">{t(`${first + 1} - ${first + parcels.length} من ${ready.value.total}، الأقدم أولًا`, `${first + 1} - ${first + parcels.length} of ${ready.value.total}, oldest first`)}</p>
              <button type="button" className={css.link} disabled={first + parcels.length >= ready.value.total} onClick={() => show("parcels", page + 1)}>{t("التالي", "Next")}</button>
            </div>}
            {parcel && <section><h3>{t("البوليصة", "The waybill")}</h3><Waybill lang={lang} parcel={parcel} /></section>}
            {parcels.length > 0 && <footer className={css.answers} data-one="">
              <button type="button" className={css.main} disabled={!parcel} aria-describedby={parcel ? undefined : "print-note"} onClick={() => window.print()}><Printer size={18} strokeWidth={1.5} aria-hidden="true" />{t("طباعة", "Print")}</button>
              {!parcel && <p id="print-note">{t("اختر الطلب أولًا.", "Choose the order first.")}</p>}
            </footer>}
            {/* What the printer gets: the waybill alone, without the page. */}
            {parcel && createPortal(<div className={css.sheet} aria-hidden="true"><Waybill lang={lang} parcel={parcel} /></div>, document.body)}
          </>}
        </>}
      </div>
    </dialog>
  );
}

function Waybill({ lang, parcel: { order, number, simulated, from, to, lines } }: { lang: Locale; parcel: WaitingParcel }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <div className={css.bill}>
      {simulated && <p className={css.trial}>{t("بوليصة تجريبية: لا تصلح للشحن", "Trial waybill: not valid for shipping")}</p>}
      <dl>
        <div data-wide=""><dt>{t("رقم الشحنة", "Shipment number")}</dt><dd className={css.number}><bdi>{number}</bdi></dd></div>
        <div data-wide=""><dt>{t("رقم الطلب", "Order number")}</dt><dd><bdi>{order}</bdi></dd></div>
        <div><dt>{t("من", "From")}</dt><dd><bdi>{t(from.nameAr, from.nameEn)}</bdi></dd></div>
        <div><dt>{t("إلى", "To")}</dt><dd><bdi>{to.name}</bdi>{[to.address, to.district, [to.city, to.postalCode].filter(Boolean).join(" "), to.shortAddress].filter(Boolean).map((line, i) => <span key={i}><bdi>{line}</bdi></span>)}</dd></div>
        <div data-wide=""><dt>{t("المحتويات", "Contents")}</dt><dd><ul>{lines.map((line, i) => <li key={i}><bdi>{t(line.nameAr, line.nameEn)}{line.optionAr && ` (${t(line.optionAr, line.optionEn ?? line.optionAr)})`}</bdi> <bdi>× {line.quantity}</bdi></li>)}</ul></dd></div>
      </dl>
    </div>
  );
}
