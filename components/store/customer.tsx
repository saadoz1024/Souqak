"use client";
import { MapPin, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { month, orderWord, readCustomer, refusalWords, setBlock, stateOf, type Refusal, type Shown } from "../../lib/customers";
import type { CustomerDetail } from "../../lib/server/customers";
import { day, money } from "../../lib/supplier-orders";
import { changed, openQuestion } from "./question";
import shared from "./products.module.css";
import drawer from "./supplier-orders.module.css";
import css from "./customer.module.css";

const pills: Record<Shown, readonly [string, string, string]> = {
  active: [shared.on!, "عميل نشط", "Active customer"], inactive: [shared.off!, "عميل غير نشط", "Inactive customer"], blocked: [shared.out!, "عميل محظور", "Blocked customer"],
};
const orderTones: Record<string, string> = { completed: shared.on!, cancelled: shared.out!, accepted: shared.wait!, shipped: shared.wait! };

/** V014, and V015 on top of it. `first`: the customer as the server read it, with the newest orders. */
export function CustomerDrawer({ lang, owner, store, first, block, here, close, took, other }: {
  lang: Locale; owner: string; store: string; first: CustomerDetail; block: boolean;
  here: string; close: () => void; took: () => void; other: () => void;
}) {
  const [customer, setCustomer] = useState(first);
  const [rows, setRows] = useState(first.orderList);
  const [busy, setBusy] = useState<"orders" | "block" | null>(null);
  const [said, setSaid] = useState<{ text: string; refusal?: Refusal } | null>(null);
  const [reason, setReason] = useState("");
  const [short, setShort] = useState(false);
  const box = useRef<HTMLDialogElement>(null), title = useRef<HTMLHeadingElement>(null), list = useRef<HTMLHeadingElement>(null);
  const ask = useRef<HTMLDialogElement>(null), field = useRef<HTMLTextAreaElement>(null), foot = useRef<HTMLButtonElement>(null);
  // `pages`: how many long pages of the orders are here. 0: only the newest ones that came with the page.
  const working = useRef(false), closing = useRef(false), pages = useRef(0);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  useLayoutEffect(() => {
    box.current!.showModal();
    title.current!.focus({ preventScroll: true });
    // The second press of a double click must not reach what has just come under the pointer.
    changed();
  }, []);
  function leave() {
    if (closing.current) return;
    closing.current = true;
    box.current?.close();
    changed();
    close();
  }

  async function more() {
    if (working.current) return;
    working.current = true;
    setBusy("orders");
    setSaid(null);
    const next = pages.current + 1, answer = await readCustomer(owner, store, customer.id, next, "50");
    working.current = false;
    setBusy(null);
    if (answer === "other_account") return other();
    if (typeof answer === "string") return setSaid({ text: refusalWords(answer, lang), refusal: answer });
    pages.current = next;
    const known = next === 1 ? [] : rows, all = [...known, ...answer.orderList.filter(({ id }) => !known.some(one => one.id === id))];
    setRows(all);
    setCustomer(answer);
    // The button goes away with the last order, and the keyboard's place with it.
    if (all.length >= answer.orderTotal) list.current?.focus({ preventScroll: true });
  }

  async function set(why?: string) {
    if (working.current) return;
    working.current = true;
    setBusy("block");
    setSaid(null);
    const { id, revision } = customer;
    const answer = await setBlock(owner, store, id, why === undefined ? { action: "unblock", revision } : { action: "block", reason: why, revision });
    if (answer === "other_account") return other();
    if (typeof answer === "string") {
      if (answer === "stale") {
        const now = await readCustomer(owner, store, id, 1, "10");
        if (typeof now !== "string") { setCustomer(now); ask.current?.close(); took(); }
      }
      setSaid({ text: refusalWords(answer, lang), refusal: answer });
    } else {
      setCustomer(now => ({ ...now, blocked: answer.blocked, revision: answer.revision, blockReason: why ?? null }));
      setSaid({ text: why === undefined ? t("أُلغي الحظر. يستطيع العميل أن يطلب من متجرك.", "The block is lifted. The customer can order from your store.")
        : t("حُظر العميل. لا يستطيع أن يطلب من متجرك.", "The customer is blocked and cannot order from your store.") });
      ask.current?.close();
      setReason("");
      took();
    }
    working.current = false;
    setBusy(null);
    // The button at the bottom means the opposite now.
    changed();
    if (!ask.current?.open) (foot.current ?? title.current)?.focus({ preventScroll: true });
  }
  function confirm() {
    const why = reason.trim();
    if (!why) { setShort(true); field.current?.focus(); return; }
    void set(why);
  }

  const [tone, ar, en] = pills[stateOf(customer)];
  const alert = said && <p className={drawer.said} data-bad={said.refusal ? "" : undefined} role={said.refusal ? "alert" : "status"}>{said.text}
    {said.refusal === "signed_out" && <> <a href={"/sign-in?next=" + encodeURIComponent(here) + "&ended=1"}>{t("تسجيل الدخول", "Sign in")}</a></>}</p>;
  return (
    <dialog ref={box} className={drawer.drawer} aria-labelledby="customer-title" data-revision={customer.revision}
      onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); leave(); }}
      onClose={event => { if (event.target === event.currentTarget) leave(); }}
      onClick={event => { if (event.target === event.currentTarget) leave(); }}>
      <div className={drawer.sheet}>
        <header className={drawer.head}>
          <div><h2 id="customer-title" ref={title} tabIndex={-1}>{t("تفاصيل العميل", "Customer details")}</h2></div>
          <span className={shared.pill + " " + tone}>{t(ar, en)}</span>
          <button type="button" className={drawer.x} aria-label={t("إغلاق", "Close")} onClick={leave}><X size={24} strokeWidth={1.5} aria-hidden="true" /></button>
        </header>
        {/* It scrolls, so the keyboard has to reach it. */}
        <div className={drawer.body} tabIndex={0} role="group" aria-labelledby="customer-title">
          <div className={css.who}><span className={css.initial} aria-hidden="true">{[...customer.name.trim()][0]?.toUpperCase()}</span>
            <div><p><bdi>{customer.name}</bdi></p>
              <small>{customer.city && <span><MapPin size={14} strokeWidth={1.5} aria-hidden="true" /><bdi>{customer.city}</bdi></span>}<span>{t("منذ ", "Since ") + month(customer.since, lang)}</span></small></div></div>
          <dl className={drawer.facts}>
            <div><dt>{t("آخر طلب", "Last order")}</dt><dd>{day(customer.lastOrderAt, lang)}</dd></div>
            <div><dt>{t("عدد الطلبات", "Number of orders")}</dt><dd><bdi>{customer.orders.toLocaleString("en-US")}</bdi></dd></div>
            <div className={drawer.wide}><dt>{t("إجمالي الإنفاق", "Total spent")}</dt><dd><bdi>{money(customer.spentMinor, lang)}</bdi></dd></div>
            {customer.blocked && customer.blockReason && <div className={drawer.wide}><dt>{t("سبب الحظر", "Reason for blocking")}</dt><dd><bdi>{customer.blockReason}</bdi></dd></div>}
          </dl>

          <h3 ref={list} tabIndex={-1}>{t("الطلبات", "Orders")} (<bdi>{customer.orderTotal.toLocaleString("en-US")}</bdi>)</h3>
          {rows.length > 0 ? <ul className={css.orders}>
            {rows.map(one => (
              <li key={one.id}><span className={css.number}><bdi>#{one.number}</bdi></span><span className={shared.pill + " " + (orderTones[one.status] ?? shared.off)}>{orderWord(one.status, lang)}</span>
                <span className={css.day}>{day(one.placedAt, lang)}</span><b><bdi>{money(one.totalMinor, lang)}</bdi></b></li>
            ))}
          </ul> : <p className={drawer.small}>{t("لا توجد طلبات لعرضها.", "There are no orders to show.")}</p>}
          {rows.length < customer.orderTotal && <button type="button" className={css.more} aria-disabled={busy ? true : undefined} onClick={() => void more()}>
            {busy === "orders" ? t("جارٍ التحميل…", "Loading…") : rows.length > 10 ? t("عرض المزيد من الطلبات", "Show more orders") : t("عرض كل الطلبات", "View all orders")}</button>}
        </div>
        <footer className={drawer.foot + " " + css.foot}>
          {alert}
          {block && (customer.blocked
            ? <button ref={foot} type="button" className={css.free} aria-disabled={busy ? true : undefined} onClick={() => void set()}>{busy === "block" ? t("جارٍ الحفظ…", "Saving…") : t("إلغاء حظر العميل", "Unblock customer")}</button>
            : <button ref={foot} type="button" className={drawer.refuse + " " + css.block} aria-disabled={busy ? true : undefined}
              onClick={() => { if (working.current) return; setSaid(null); setShort(false); openQuestion(ask.current!); }}>{t("حظر العميل", "Block customer")}</button>)}
        </footer>
      </div>

      <dialog ref={ask} className={shared.ask + " " + drawer.ask} aria-labelledby="block-title" aria-describedby="block-text"
        onCancel={event => { event.stopPropagation(); if (working.current) event.preventDefault(); }} onClose={event => event.stopPropagation()}>
        <h2 id="block-title">{t("متأكد من حظر هذا العميل ؟", "Block this customer?")}</h2>
        <p id="block-text">{t("لن يتمكن هذا العميل من إجراء طلبات جديدة بعد الحظر", "This customer will no longer be able to place new orders after being blocked.")}</p>
        <label htmlFor="block-why">{t("سبب الحظر", "Reason")}</label>
        <textarea id="block-why" ref={field} value={reason} maxLength={500} rows={3} aria-invalid={short || undefined} aria-describedby={short ? "block-error" : undefined}
          onChange={event => { setReason(event.target.value); setShort(false); }} />
        {short && <p id="block-error" className={drawer.error} role="alert">{t("اكتب سبب الحظر.", "Write the reason.")}</p>}
        {said?.refusal && alert}
        <button type="button" className={shared.askYes} aria-disabled={busy ? true : undefined} onClick={confirm}>{busy === "block" ? t("جارٍ الحظر…", "Blocking…") : t("حظر العميل", "Block customer")}</button>
        <button type="button" className={shared.askNo} data-safe onClick={() => { if (!working.current) ask.current?.close(); }}>{t("إلغاء", "Cancel")}</button>
      </dialog>
    </dialog>
  );
}
