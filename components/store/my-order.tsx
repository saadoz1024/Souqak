"use client";
import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { cancelPart, day, partSteps, partWords, pressWords, receivePart, type Part, type PartAct } from "../../lib/my-orders";
import { isTest, paidWith } from "../../lib/payment";
import type { Order, ShipTo } from "../../lib/server/orders";
import { shownPhone } from "../../lib/checkout";
import { StoreHeader } from "./header";
import { Money, OrderMissing, OrderSum, Picture, useOrder, type OrderPage } from "./order-summary";
import { changed, openQuestion } from "./question";
import css from "./my-order.module.css";

const words = (value: unknown) => typeof value === "string" ? value : "";

/** W047 and W048: one order of the shopper, with one part for each store in it. */
export function MyOrder({ lang, categories, visitor, owner, count, here, order: first, why, pictures, reasons, noCancel }: OrderPage & {
  /** Why a store could not take its part, by the store. Only for parts that a store refused. */
  reasons: Record<string, string>;
  /** Stores whose part cannot be cancelled any more, whatever its state: a digital code of it went out. The server decides. */
  noCancel: string[];
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const router = useRouter();
  const { order, none, stale, look, take, lose } = useOrder(owner, first, why);
  // The question that is open, about the part as it was then.
  const [asked, setAsked] = useState<{ act: PartAct; part: Part } | null>(null);
  const [busy, setBusy] = useState(false);
  const [told, setTold] = useState("");
  const working = useRef(false);
  // What to say about a press that nobody knows the end of, as soon as the order is read again.
  const unsure = useRef<((now: Order) => string) | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  // A store may be called "about", so its id never stands alone.
  const uid = useId();
  const one = order?.stores.length === 1;
  const cancels = ({ status, merchantId }: Part) => status === "new" && !noCancel.includes(merchantId);
  const states = order?.stores.map(part => part.status + cancels(part)).join() ?? "";
  const seen = useRef(states);

  useLayoutEffect(() => {
    // Other buttons stand here now.
    if (seen.current !== states) changed();
    seen.current = states;
  }, [states]);
  useEffect(() => {
    // The reason comes with the page.
    if (order && order.stores.some(({ status, merchantId }) => status === "cancelled" && first?.stores.some(part => part.merchantId === merchantId && part.status !== "cancelled"))) router.refresh();
  }, [states]);

  useEffect(() => {
    if (!order || !unsure.current) return;
    setTold(unsure.current(order));
    unsure.current = null;
  }, [order]);

  async function act() {
    if (working.current || !asked || !order || owner === null) return;
    working.current = true;
    setBusy(true);
    setTold("");
    unsure.current = null;
    const { act, part } = asked;
    const answer = await (act === "cancel" ? cancelPart : receivePart)(owner, order.id, part);
    // The screen shows the order as it stands after this.
    const now = "order" in answer && answer.order ? take(answer.order) : await look();
    const tell = (now: Order | null) => pressWords(answer, now, act, part.merchantId, lang);
    if ("problem" in answer && ["signed_out", "other_account", "missing"].includes(answer.problem)) lose(answer.problem as "missing");
    else {
      setTold(tell(now));
      if (!now) unsure.current = tell;
      // What cannot be cancelled any more comes with the page too.
      if ("problem" in answer && answer.problem === "too_late") router.refresh();
    }
    working.current = false;
    setBusy(false);
    setAsked(null);
    // The button that opened the question may be gone.
    setTimeout(() => title.current?.focus());
  }

  if (!order) return (
    <>
      <StoreHeader lang={lang} categories={categories} basket={null} visitor={visitor} here={here} />
      <main className={css.page}><OrderMissing lang={lang} why={none ?? "unavailable"} here={here} /></main>
    </>
  );
  const shipped = order.stores.filter(({ status }) => status === "shipped");
  const open = order.stores.filter(cancels);
  const pieces = order.stores.reduce((all, { lines }) => all + lines.reduce((sum, { quantity }) => sum + quantity, 0), 0);
  // A name nobody translated comes as "": the other language stands in for it.
  const store = (part: Part) => <bdi>{t(part.nameAr || part.nameEn, part.nameEn || part.nameAr)}</bdi>;
  return (
    <>
      <StoreHeader lang={lang} categories={categories} basket={count} visitor={visitor} here={here} />
      <main className={css.page}>
        <nav className={css.trail} aria-label={t("مسار الصفحة", "Where this page is")}>
          <a href="/">{t("الرئيسية", "Home")}</a><span aria-hidden="true">/</span><span aria-current="page">{t("تفاصيل الطلب", "Order details")}</span>
        </nav>
        <h1 ref={title} tabIndex={-1}>{t("تفاصيل الطلب", "Order details")}</h1>
        <p role="status" className={css.told}>{told}</p>
        {stale && <p role="alert" className={css.stale}>{t("تعذّر تحديث الطلب الآن، وقد يكون ما تراه أقدم من حالته.", "The order could not be read again just now, so what you see may be older than it is.")} <button type="button" onClick={() => void look()}>{t("حاول مرة أخرى", "Try again")}</button></p>}
        <div className={css.layout}>
          <div className={css.primary}>
            {order.stores.map(part => (
              <section key={part.merchantId} className={css.panel} aria-labelledby={uid + "items-" + part.merchantId}>
                {part.status === "cancelled" ? (
                  <p className={css.cancelled}><strong>{t(...partWords.cancelled)}</strong>{reasons[part.merchantId] && <> {t("لم يستطع المتجر تنفيذ هذا الطلب:", "The store could not take this order:")} <bdi>{reasons[part.merchantId]}</bdi></>}</p>
                ) : (
                  <ol className={css.progress} aria-label={t("مراحل الطلب", "Order progress")}>
                    {partSteps.map((step, n) => (
                      <li key={step} aria-current={part.status === step ? "step" : undefined} data-done={n <= partSteps.indexOf(part.status as typeof step) || undefined}>
                        {t(...partWords[step])}
                        {n < partSteps.indexOf(part.status as typeof step) && <span className="spoken">{t("، انتهت", ", done")}</span>}
                      </li>
                    ))}
                  </ol>
                )}
                <h2 id={uid + "items-" + part.merchantId}>{one ? t("منتجات الطلب", "Order items") : store(part)}</h2>
                {one && <p className={css.merchant}>{store(part)}</p>}
                <ul>
                  {part.lines.map(line => (
                    <li key={line.line} className={css.item}>
                      <Picture className={css.shot} src={pictures[line.slug]} />
                      <div>
                        <p className={css.name}><bdi>{t(line.nameAr || line.nameEn, line.nameEn || line.nameAr)}</bdi></p>
                        {line.optionId && <p className={css.muted}><bdi>{lang === "ar" ? line.optionAr || line.optionEn : line.optionEn || line.optionAr}</bdi></p>}
                        <p>{t("الكمية", "Quantity")} {line.quantity} · <Money minor={line.amountMinor} lang={lang} /></p>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <OrderSum lang={lang} amounts={order} pieces={pieces} flat />
          </div>
          <div className={css.supporting}>
            {shipped.map(part => (
              <section key={part.merchantId} className={css.panel} aria-labelledby={uid + "way-" + part.merchantId}>
                <span className={css.parcel}><Icon name="box" size={32} /></span>
                <h2 id={uid + "way-" + part.merchantId}>{t("تم شحن طلبك.", "Your order has shipped.")}</h2>
                {!one && <p className={css.merchant}>{store(part)}</p>}
                <p className={css.muted}>{t("تأكد أن المنتجات وصلت كما طلبتها قبل تأكيد الاستلام.", "Check that the items arrived as ordered before confirming receipt.")}</p>
                <button type="button" className={css.main} onClick={() => setAsked({ act: "received", part })}>{t("استلمت الطلب", "Order received")}</button>
              </section>
            ))}
            <section className={css.panel} aria-labelledby={uid + "about"}>
              <h2 id={uid + "about"}>{t("عن الطلب", "About the order")}</h2>
              <p>{t("رقم الطلب", "Order number")} <bdi dir="ltr" className={css.number}>{order.number}</bdi></p>
              <dl className={css.facts}>
                {order.stores.map(part => (
                  <div key={part.merchantId}><dt>{one ? t("الحالة الآن", "Current status") : store(part)}</dt><dd>{t(...partWords[part.status])}</dd></div>
                ))}
                <div><dt>{t("تاريخ الطلب", "Order placed")}</dt><dd><time dateTime={order.placedAt}>{day(order.placedAt, lang)}</time></dd></div>
                {order.stores.filter(({ status }) => status !== "cancelled" && status !== "completed").map(part => (
                  <div key={part.merchantId + "-day"}><dt>{t("التوصيل المتوقع", "Expected delivery")}{!one && <> ({store(part)})</>}</dt><dd><time dateTime={part.expectedOn}>{day(part.expectedOn, lang)}</time></dd></div>
                ))}
                {order.stores.filter(({ receivedAt }) => receivedAt).map(part => (
                  <div key={part.merchantId + "-got"}><dt>{t("تاريخ الاستلام", "Received")}{!one && <> ({store(part)})</>}</dt><dd><time dateTime={part.receivedAt!}>{day(part.receivedAt!, lang)}</time></dd></div>
                ))}
              </dl>
              {open.map(part => <button key={part.merchantId} type="button" className={css.other} onClick={() => setAsked({ act: "cancel", part })}>{one ? t("إلغاء الطلب", "Cancel order") : <>{t("إلغاء طلب", "Cancel the order from")} {store(part)}</>}</button>)}
              {!!open.length && <p className={css.muted}>{t("يمكن إلغاء الطلب قبل أن يؤكده المتجر.", "Orders can be cancelled before the store confirms.")}</p>}
            </section>
            <section className={css.panel} aria-labelledby={uid + "paid"}>
              <h2 id={uid + "paid"}>{t("طريقة الدفع", "Payment method")}</h2>
              <p className={css.identity}><span className={css.sign}><Icon name="card" /></span><span>{paidWith(order.payment, lang)}{isTest(order.payment.provider) && <span className={css.muted}>{t("دفعة تجريبية: لم يُدفع أي مبلغ.", "Test payment: no money was taken.")}</span>}</span></p>
            </section>
            <Address lang={lang} to={order.shipTo} />
          </div>
        </div>
      </main>
      {asked && <Question lang={lang} act={asked.act} part={asked.part} test={isTest(order.payment.provider)} busy={busy} yes={() => void act()} no={() => setAsked(null)} />}
    </>
  );
}

function Address({ lang, to }: { lang: OrderPage["lang"]; to: ShipTo }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const id = useId();
  return (
    <section className={css.panel} aria-labelledby={id}>
      <h2 id={id}>{t("عنوان الشحن", "Shipping address")}</h2>
      <div className={css.identity}>
        <span className={css.sign}><Icon name="truck" /></span>
        <div><p className={css.name}><bdi>{to.name}</bdi></p>
          <p className={css.muted}><bdi>{words(to.fullAddress)}</bdi><br /><bdi>{words(to.city)}</bdi> <bdi dir="ltr">{words(to.postalCode)}</bdi></p>
          <p className={css.muted}><bdi dir="ltr">{shownPhone(to.phone)}</bdi></p></div>
      </div>
    </section>
  );
}

/** Neither answer can be taken back, so both are asked first. */
function Question({ lang, act, part, test, busy, yes, no }: { lang: OrderPage["lang"]; act: PartAct; part: Part; test: boolean; busy: boolean; yes: () => void; no: () => void }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const box = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    openQuestion(box.current!);
    return () => {
      changed();
      setTimeout(() => { if (opener?.isConnected && document.activeElement === document.body) opener.focus(); });
    };
  }, []);
  const cancel = act === "cancel";
  return (
    <dialog ref={box} className={css.ask} aria-labelledby="ask-title" aria-describedby="ask-text" onCancel={event => { if (busy) event.preventDefault(); }} onClose={no}>
      <h2 id="ask-title">{cancel ? t("إلغاء الطلب؟", "Cancel the order?") : t("هل استلمت الطلب؟", "Did you receive the order?")}</h2>
      <p id="ask-text"><bdi>{t(part.nameAr || part.nameEn, part.nameEn || part.nameAr)}</bdi>{t("، ", ", ")}<Money minor={part.totalMinor} lang={lang} />.{" "}
        {cancel
          ? test ? t("لا يمكن التراجع عن الإلغاء. كانت دفعة تجريبية، فلا يوجد مبلغ يُعاد.", "This cannot be undone. It was a test payment, so there is no money to give back.")
            : t("لا يمكن التراجع عن الإلغاء. يُعاد المبلغ بالطريقة التي دفعت بها.", "This cannot be undone. The money goes back the way you paid.")
          : t("أكّد فقط إذا كانت المنتجات معك وكما طلبتها. لا يمكن التراجع عن ذلك.", "Confirm only when the items are with you and are what you ordered. This cannot be undone.")}</p>
      <button type="button" className={cancel ? css.danger : css.main} aria-disabled={busy || undefined} onClick={yes}>{busy ? t("جارٍ الإرسال…", "Sending…") : cancel ? t("نعم، ألغِ الطلب", "Yes, cancel the order") : t("نعم، استلمته", "Yes, I received it")}</button>
      <button type="button" className={css.other} data-safe onClick={() => { if (!busy) no(); }}>{cancel ? t("لا، احتفظ بالطلب", "No, keep the order") : t("ليس بعد", "Not yet")}</button>
    </dialog>
  );
}

/** The path, its line width and its box, as on the checkout. */
const icons = {
  box: ["M2.2 8.2 3.6 3.4h16.2l1.4 4.8v11a1.6 1.6 0 0 1-1.6 1.6H3.8a1.6 1.6 0 0 1-1.6-1.6zM2.2 8.2h19M8.6 3.4v6.4c0 2.6 5.8 2.6 5.8 0V3.4M4.6 18.8l2-2", 1.3, 24],
  card: ["M6.5 5.2h12a2.8 2.8 0 0 1 2.8 2.8v8a2.8 2.8 0 0 1-2.8 2.8h-12A2.8 2.8 0 0 1 3.7 16V8a2.8 2.8 0 0 1 2.8-2.8zM3.7 9h17.6M7.3 13h2.6", 1.4, 24],
  truck: ["M1.6 3.1h4.6M8.2 3.1h4.5v9M1.6 5.6h3M1.6 8.1h1.2M1.6 10.6v3.9q0 1.6 1.6 1.6h.7M1.6 12.1h11.1M7.1 16.1h5.8M12.7 5.6h2.5q1 0 1.5.9l1.7 3.1v4.9q0 1.6-1.6 1.6h-.7M18.2 11h-2.7V8.2h1.9M3.9 16.1a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0M12.9 16.1a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0", 1.2, 20],
} as const;
function Icon({ name, size = 20 }: { name: keyof typeof icons; size?: number }) {
  const [path, width, box] = icons[name];
  return <svg viewBox={`0 0 ${box} ${box}`} width={size} height={size} fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}
