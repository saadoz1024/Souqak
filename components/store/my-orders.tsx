"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  canCancel, cancelOrder, orderTabs, orderWords, ordersAddress, pageNumbers, pagesOf, problemWords, readOrder, refused, weekday, type OrderTab,
} from "../../lib/my-account";
import { nameOrder, paidWith, townWords } from "../../lib/payment";
import type { Order } from "../../lib/server/orders";
import { AccountFrame, goneBy, type AccountPage, type Gone } from "./account-frame";
import { Money, Picture } from "./order-summary";
import { changed, openQuestion } from "./question";
import css from "./my-orders.module.css";

/** W046: the person's orders, by their state. */
export function MyOrders({ list, tab, pictures, ...page }: AccountPage & {
  /** Null when they could not be read. */
  list: { orders: Order[]; total: number; page: number; size: number } | null;
  tab: OrderTab;
  /** Today's picture of each product, by its slug. */
  pictures: Record<string, string | null>;
}) {
  const { lang, owner } = page;
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [rows, setRows] = useState(list?.orders ?? []);
  const [asked, setAsked] = useState<Order | null>(null);
  const [note, setNote] = useState<{ good: boolean; words: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState<Gone | null>(null);
  const working = useRef(false);
  useEffect(() => { setRows(list?.orders ?? []); setNote(null); }, [list]);
  const put = (now: Order) => setRows(all => all.map(order => order.id === now.id ? now : order));

  async function cancel({ id, number }: Order) {
    if (working.current || owner === null) return;
    working.current = true; setBusy(true); setNote(null);
    const told = await cancelOrder(owner, id);
    if (!refused(told)) {
      const { order, kept } = told.value;
      put(order);
      setNote({ good: !kept, words: kept
        ? t(`أُلغي ما لم يؤكده المتجر من الطلب ${number}. أكّد متجر آخر جزأه قبل ذلك، فبقي كما هو.`, `What no store had confirmed of order ${number} is cancelled. Another store had confirmed its part before that, so it stays.`)
        : t(`أُلغي الطلب ${number}.`, `Order ${number} is cancelled.`) });
    } else {
      const why = goneBy(told.problem);
      if (why) { setRows([]); setGone(why); } else {
        // What stands on the page is read again before anything is said about it.
        const now = await readOrder(owner, id);
        if (!refused(now)) put(now.value);
        setNote({ good: false, words: problemWords(told, "order", lang) });
      }
    }
    setAsked(null); setBusy(false); working.current = false;
  }

  const tabWords = (name: OrderTab) => name === "all" ? t("جميع الطلبات", "All orders") : t(...orderWords[name].words);
  const at = list?.page ?? 1, pages = list ? pagesOf(list.total, list.size) : 1;
  return (
    <AccountFrame {...page} here={ordersAddress(tab, at)} current="orders" gone={gone} title={t("طلباتي", "My orders")}
      intro={t("راقب طلباتك الحالية وتأكد من أنها تتطابق مع التوصيل.", "Follow your current orders and check that they match what is delivered.")}>
      <div className={css.body}>
        <nav aria-label={t("تصفية حسب الحالة", "Filter by state")}>
          <ul className={css.tabs}>{orderTabs.map(name => <li key={name}><a href={ordersAddress(name)} aria-current={name === tab ? "page" : undefined}>{tabWords(name)}</a></li>)}</ul>
        </nav>
        <div role="status">{note?.good && <p className={css.good}>{note.words}</p>}</div>
        <div role="alert">{note && !note.good && <p className={css.failed}>{note.words}</p>}</div>
        {!list ? (
          <div className={css.empty} role="alert"><p>{t("تعذّر قراءة طلباتك الآن. لم يتغيّر شيء فيها.", "Your orders could not be read just now. Nothing about them has changed.")}</p>
            <button type="button" className={css.press} onClick={() => location.reload()}>{t("حاول مرة أخرى", "Try again")}</button></div>
        ) : !rows.length ? (
          <div className={css.empty}><p>{at > 1 ? t("لا توجد طلبات في هذه الصفحة.", "There are no orders on this page.") : tab === "all" ? t("لا توجد طلبات بعد.", "There are no orders yet.") : t("لا توجد طلبات بهذه الحالة.", "There are no orders in this state.")}</p>
            <a className={css.press} href={at > 1 ? ordersAddress(tab) : "/"}>{at > 1 ? t("الصفحة الأولى", "First page") : t("تصفّح المنتجات", "Look at the products")}</a></div>
        ) : <ul className={css.orders}>{rows.map(order => <li key={order.id}>{card(order)}</li>)}</ul>}
        {pages > 1 && (
          <nav className={css.pages} aria-label={t("صفحات الطلبات", "Pages of orders")}>
            {pageNumbers(at, pages).map((n, i) => n ? <a key={i} href={ordersAddress(tab, n)} aria-current={n === at ? "page" : undefined}>{n}</a> : <span key={i} aria-hidden="true">…</span>)}
          </nav>
        )}
      </div>
      {asked && <Ask lang={lang} order={asked} busy={busy} close={() => { if (!working.current) setAsked(null); }} cancel={() => cancel(asked)} />}
    </AccountFrame>
  );

  function card(order: Order) {
    const { words, tone } = orderWords[order.status], under = order.stores.filter(({ status }) => status !== "completed" && status !== "cancelled");
    // Several stores send at their own time: the last one that is still under way.
    const last = under.map(({ expectedOn }) => expectedOn).sort().at(-1);
    return (
      <article className={css.order} aria-labelledby={"order-" + order.id}>
        <header className={css.head}>
          <div><h2 id={"order-" + order.id}>{t("رقم التعريف : ", "Order number: ")}<bdi dir="ltr">{order.number}</bdi></h2>
            <p>{last ? t("موعد الوصول المتوقع يوم ", "Expected to arrive on ") + weekday(last, lang) : t("طُلب يوم ", "Ordered on ") + weekday(order.placedAt, lang)}</p></div>
          <p className={css.chip} data-tone={tone}>{t(...words)}</p>
        </header>
        <div className={css.item}>
          <Picture src={pictures[order.stores[0]?.lines[0]?.slug ?? ""]} className={css.picture!} />
          <div>
            <p className={css.shop}>{order.stores.map(store => lang === "ar" ? store.nameAr : store.nameEn).join(t("، ", ", "))}</p>
            <p className={css.name}>{nameOrder(order, lang)}</p>
            <p className={css.total}>{t("الإجمالي : ", "Total: ")}<Money minor={order.totalMinor} lang={lang} /></p>
          </div>
        </div>
        <footer className={css.foot}>
          <div className={css.paid}><p>{paidWith(order.payment, lang)}</p><p>{t("الشحن إلى : ", "Ships to: ")}{townWords(order.shipTo, lang)}</p></div>
          <div className={css.buttons}>
            {canCancel(order) && <button type="button" className={css.cancel} onClick={() => setAsked(order)}>{t("إلغاء الطلب", "Cancel order")}</button>}
            <a className={css.press} href={"/account/orders/" + encodeURIComponent(order.id)}>{t("عرض التفاصيل", "View details")}</a>
          </div>
        </footer>
      </article>
    );
  }
}

/** The question before an order is cancelled. A component of its own, so that it stays the same one while the page changes. */
function Ask({ lang, order, busy, close, cancel }: { lang: AccountPage["lang"]; order: Order; busy: boolean; close: () => void; cancel: () => void }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    openQuestion(dialog.current!);
    return () => {
      // It leaves the page while it is open: the next press must not reach what lies below, and the keyboard gets its place back.
      changed();
      setTimeout(() => { if (opener?.isConnected && document.activeElement === document.body) opener.focus(); });
    };
  }, []);
  const part = order.stores.some(({ status }) => status !== "new" && status !== "cancelled");
  return (
    <dialog ref={dialog} className={css.ask} aria-labelledby="ask-title" onClose={close}>
      <h2 id="ask-title">{t("إلغاء الطلب ", "Cancel order ")}<bdi dir="ltr">{order.number}</bdi>{t("؟", "?")}</h2>
      <p>{part ? t("يُلغى فقط ما لم يؤكده متجره بعد. الباقي يصلك كالمعتاد.", "Only what its store has not confirmed yet is cancelled. The rest still comes to you.") : t("لا يمكن التراجع عن الإلغاء.", "This cannot be undone.")}</p>
      <div><button type="button" className={css.press} data-safe="" onClick={close}>{t("الاحتفاظ بالطلب", "Keep the order")}</button>
        <button type="button" className={css.cancel} aria-disabled={busy || undefined} onClick={cancel}>{busy ? t("جارٍ الإلغاء…", "Cancelling…") : t("إلغاء الطلب", "Cancel order")}</button></div>
    </dialog>
  );
}
