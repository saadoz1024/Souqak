"use client";
import { ImageOff } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { isTest, nameOrder, noOrderWords, paidWith, readOrder, stateWords, sumRows, sumWords, townWords, type NoOrder } from "../../lib/payment";
import { price } from "../../lib/price";
import type { Amounts, Order } from "../../lib/server/orders";
import { countItems } from "../../lib/shop-basket";
import type { Visitor } from "../../lib/visitor";
import { StoreHeader } from "./header";
import css from "./order-summary.module.css";

/** An amount as the shop writes it. Null is one that is missing, never one that is free. */
export function Money({ minor, lang }: { minor: number | null; lang: Locale }) {
  return minor === null
    ? <><span aria-hidden="true">–</span><span className="spoken">{lang === "ar" ? "غير معروف الآن" : "Not known just now"}</span></>
    : <bdi dir="ltr">{price(minor)}</bdi>;
}

type Sum = { [K in keyof Amounts]: number | null };
const unknown: Sum = { itemsMinor: null, savingsMinor: null, discountMinor: null, shippingMinor: null, taxMinor: null, totalMinor: null };

/** The box with the sum: beside the steps of the checkout, and on the page of an order. */
export function OrderSum({ lang, amounts, pieces, estimated = false, busy = false, flat = false, children }: {
  lang: Locale;
  /** Null: not worked out yet, or nobody can. */
  amounts: Sum | null;
  /** How many pieces, for the first line. */
  pieces?: number;
  /** Until the order is made the total can still change. */
  estimated?: boolean;
  busy?: boolean;
  /** With a line around it, like the boxes beside it. */
  flat?: boolean;
  /** What stands under the total: a button and its reason. */
  children?: React.ReactNode;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const id = useId(), sum = amounts ?? unknown;
  return (
    <section className={flat ? css.sum + " " + css.flat : css.sum} aria-labelledby={id} aria-busy={busy || undefined}>
      <h2 id={id}>{t("ملخص الطلب", "Order summary")}</h2>
      <dl aria-live={estimated ? "polite" : undefined}>
        {sumRows(sum).map(({ name, minor }) => (
          <div key={name} className={[css.row, name !== "items" && name !== "tax" && css.good, name === "shipping" && css.ruled].filter(Boolean).join(" ")}>
            <dt>{t(...sumWords[name])}{name === "items" && pieces !== undefined && ` (${countItems(pieces, lang)})`}</dt>
            <dd><Money minor={minor} lang={lang} />{name === "shipping" && minor === 0 && ` ${t("(مجاني)", "(free)")}`}</dd>
          </div>
        ))}
        <div className={`${css.row} ${css.total} ${css.ruled}`}><dt>{estimated ? t("الإجمالي المقدر", "Estimated total") : t(...sumWords.total)}</dt><dd><Money minor={sum.totalMinor} lang={lang} /></dd></div>
      </dl>
      {children}
    </section>
  );
}

/** The order on the screen. It is read again when the person comes back to the page, and nothing of it stays when another
 * account is signed in, or nobody any more. */
export function useOrder(owner: string | null, first: Order | null, why: NoOrder | null) {
  const [order, setOrder] = useState(first);
  const [none, setNone] = useState(why);
  // The newest read did not come through. What is on the screen may be older than the order.
  const [stale, setStale] = useState(false);
  const turn = useRef(0);
  const id = first?.id;
  useEffect(() => { setOrder(first); setNone(why); setStale(false); }, [first, why]);

  /** Answers with the order, or with nothing when it could not be read. */
  async function look(): Promise<Order | null> {
    if (!id || owner === null) return null;
    const mine = ++turn.current, answer = await readOrder(owner, id);
    // A newer read is the one for the screen. What this one saw still answers who asked for it.
    if (mine !== turn.current) return "order" in answer ? answer.order : null;
    if ("order" in answer) return take(answer.order);
    const { code } = answer.problem;
    if (code === "signed_out" || code === "other_account" || code === "missing" || code === "denied") lose(code); else setStale(true);
    return null;
  }
  function take(now: Order) {
    turn.current++;
    setStale(false);
    setOrder(now);
    return now;
  }
  function lose(code: NoOrder) {
    turn.current++;
    setOrder(null);
    setNone(code);
  }
  useEffect(() => {
    const again = () => void look();
    // Coming back with the browser's button can show a page from an hour ago.
    const back = (event: PageTransitionEvent) => { if (event.persisted) again(); };
    addEventListener("focus", again);
    addEventListener("pageshow", back);
    return () => { removeEventListener("focus", again); removeEventListener("pageshow", back); };
  }, [owner, id]);
  return { order, none, stale, look, take, lose };
}

/** What stands in the place of an order that cannot be shown. */
export function OrderMissing({ lang, why, here }: { lang: Locale; why: NoOrder; here: string }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <div className={css.missing} role="alert">
      <h1>{noOrderWords(why, lang)}</h1>
      <div>
        {why === "signed_out" && <a className={css.main} href={"/sign-in?next=" + encodeURIComponent(here)}>{t("تسجيل الدخول", "Sign in")}</a>}
        {why === "other_account" && <button type="button" className={css.main} onClick={() => location.reload()}>{t("حمّل الصفحة من جديد", "Load the page again")}</button>}
        {why === "unavailable" && <button type="button" className={css.main} onClick={() => location.reload()}>{t("حاول مرة أخرى", "Try again")}</button>}
        <a className={css.other} href="/">{t("العودة إلى الصفحة الرئيسية", "Back to home")}</a>
      </div>
    </div>
  );
}

/** What every page of one order gets from the server, see lib/order-page.ts. */
export type OrderPage = {
  lang: Locale;
  categories: { slug: string; ar: string; en: string }[];
  visitor: Visitor;
  /** The account that the page was drawn for. Null when nobody could check the session. */
  owner: string | null;
  /** The pieces in the basket. Null when it could not be read. */
  count: number | null;
  /** This page's own address. */
  here: string;
  order: Order | null;
  /** Why there is no order. */
  why: NoOrder | null;
  /** Today's picture of each product, by its slug. Many have none yet. */
  pictures: Record<string, string | null>;
};

export function Picture({ src, className }: { src: string | null | undefined; className: string }) {
  return <span className={className}>{src ? <img src={src} alt="" /> : <ImageOff size={28} strokeWidth={1.2} aria-hidden="true" />}</span>;
}

/** W044: the order is paid. It has an address of its own, so a reload shows it again. */
export function OrderDone({ lang, categories, visitor, owner, count, here, order: first, why, pictures }: OrderPage) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { order, none } = useOrder(owner, first, why);
  const { title, text } = stateWords("paid", { number: "" }, lang);
  return (
    <>
      <StoreHeader lang={lang} categories={categories} basket={order ? count : null} visitor={visitor} here={here} />
      {!order ? <main className={css.page}><OrderMissing lang={lang} why={none ?? "unavailable"} here={here} /></main> : (
        <main className={css.done}>
          <article className={css.receipt}>
            <div className={css.art} aria-hidden="true"><svg viewBox="0 0 24 24" width={96} height={96} fill="none" stroke="currentColor" strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9.5" /><path d="m7.8 12.4 2.9 2.9 5.6-6" /></svg></div>
            <h1>{title}</h1>
            <p className={css.thanks}>{text}</p>
            {isTest(order.payment.provider) && <p className={css.test}>{t("دفعة تجريبية: لم يُدفع أي مبلغ.", "Test payment: no money was taken.")}</p>}
            <div className={css.order}>
              <div className={css.product}>
                <Picture className={css.shot} src={pictures[order.stores[0]?.lines[0]?.slug]} />
                <div className={css["product-text"]}>
                  <p className={css.number}>{t("رقم الطلب:", "Order ID:")} <bdi dir="ltr">{order.number}</bdi></p>
                  <h2>{nameOrder(order, lang)}</h2>
                  <p className={css["order-total"]}>{t("الإجمالي:", "Total:")} <Money minor={order.totalMinor} lang={lang} /></p>
                </div>
              </div>
              <dl>
                <div><dt><Icon name="card" />{t("طريقة الدفع", "Payment method")}</dt><dd>{paidWith(order.payment, lang)}</dd></div>
                <div><dt><Icon name="truck" />{t("الشحن إلى", "Ship to")}</dt><dd><bdi>{townWords(order.shipTo, lang)}</bdi></dd></div>
              </dl>
            </div>
          </article>
          <div className={css.actions}>
            <a className={css.other} href="/">{t("العودة إلى الصفحة الرئيسية", "Back to home")}</a>
            <a className={css.main} href={"/account/orders/" + order.id}>{t("تتبع الطلب", "Track order")}</a>
          </div>
        </main>
      )}
    </>
  );
}

/** The drawings of the approved page: the path, its line width and its box. */
const icons = {
  card: ["M6.5 5.2h12a2.8 2.8 0 0 1 2.8 2.8v8a2.8 2.8 0 0 1-2.8 2.8h-12A2.8 2.8 0 0 1 3.7 16V8a2.8 2.8 0 0 1 2.8-2.8zM3.7 9h17.6M7.3 13h2.6", 1.4, 24],
  truck: ["M1.6 3.1h4.6M8.2 3.1h4.5v9M1.6 5.6h3M1.6 8.1h1.2M1.6 10.6v3.9q0 1.6 1.6 1.6h.7M1.6 12.1h11.1M7.1 16.1h5.8M12.7 5.6h2.5q1 0 1.5.9l1.7 3.1v4.9q0 1.6-1.6 1.6h-.7M18.2 11h-2.7V8.2h1.9M3.9 16.1a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0M12.9 16.1a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0", 1.2, 20],
} as const;
function Icon({ name }: { name: keyof typeof icons }) {
  const [path, width, box] = icons[name];
  return <svg viewBox={`0 0 ${box} ${box}`} width={16} height={16} fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}
