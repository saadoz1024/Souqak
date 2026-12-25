"use client";
import { ChevronDown, CreditCard, ImageOff, MapPin, UserRound, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { addressLines, countPieces, day, deliveryWords, destination, lineWords, money, parcelWords, paymentWords, pieces, place, readPieces, refusalWords, stepsOf, takeStep, unpacked,
  type Attempt, type ListedOrder, type OrderDetails, type Refusal, type Rights, type Step } from "../../lib/vendor-orders";
import { changed, openForm, openQuestion } from "./question";
import { StagePill } from "./vendor-order-parts";
import shared from "./products.module.css";
import drawer from "./supplier-orders.module.css";
import css from "./vendor-order.module.css";

/** A row of the list knows neither the parcels nor why an order was rejected. Both come with the server's answer. */
export type ShownOrder = ListedOrder & Partial<Pick<OrderDetails, "parcels" | "declineReason" | "shipping">>;
type Given = Pick<Attempt, "reason" | "lines">;

/** V012, in the look of the supplier's S011. A new one for each order, so that nothing of the last one stays. */
export function VendorOrder({ lang, owner, store, order, rights, here, close, took, missed, other }: {
  lang: Locale; owner: string; store: string; order: ShownOrder | null; rights: Rights;
  here: string; close: () => void; took: (order: OrderDetails) => void; other: () => void;
  /** A step was refused, or its answer was lost, after this order was closed. */
  missed: (id: string, words: string) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [sending, setSending] = useState<Step | null>(null);
  const [said, setSaid] = useState<{ text: string; refusal?: Refusal } | null>(null);
  const [reason, setReason] = useState("");
  const [short, setShort] = useState(false);
  // What is typed for a part of the order, by line, and the lines that cannot be right. An empty list: nothing was chosen.
  const [parts, setParts] = useState<Readonly<Record<number, string>>>({});
  const [wrong, setWrong] = useState<readonly number[] | null>(null);
  const box = useRef<HTMLDialogElement>(null), title = useRef<HTMLHeadingElement>(null), main = useRef<HTMLButtonElement>(null), more = useRef<HTMLButtonElement>(null);
  const ask = useRef<HTMLDialogElement>(null), field = useRef<HTMLTextAreaElement>(null), part = useRef<HTMLDialogElement>(null);
  const busy = useRef(false), closing = useRef(false);
  // An answer was lost: the very same request goes out again, and the server does it once.
  const again = useRef<Attempt | null>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const parcels = order?.parcels, known = !!parcels;

  useLayoutEffect(() => {
    if (!order) return;
    closing.current = false;
    box.current!.showModal();
    title.current!.focus({ preventScroll: true });
    // The second press of a double click must not reach what has just come under the pointer.
    changed();
    // The browser's Back takes the order away without `leave`.
    return () => { closing.current = true; };
  }, []);
  // The buttons arrive with the parcels.
  useEffect(() => { if (known) changed(); }, [known]);
  if (!order) return null;

  const { stage } = order, to = destination(order);
  const steps = parcels ? stepsOf({ stage, parcels, shipping: order.shipping }, rights) : [], moves = steps.filter(step => step !== "decline"), declines = steps.includes("decline");
  const [first, ...others] = moves;
  const rest = parcels ? unpacked({ lines: order.lines, parcels }) : [], waits = !!parcels?.some(({ shippedAt }) => !shippedAt);
  const divides = steps.includes("pack") && pieces(rest) > 1;
  const open = stage === "new" || stage === "being_prepared" || stage === "ready_to_ship";
  const noCompany = open && rights.ship && order.shipping === "off";
  const wordsOf = (line: number) => { const one = order.lines.find(item => item.line === line); return one ? lineWords(one, lang) : { name: "", option: "" }; };
  const nameOf = (line: number) => wordsOf(line).name, optionOf = (line: number) => wordsOf(line).option;
  const stepWords: Record<Step, readonly [string, string]> = {
    accept: ["تأكيد الطلب", "Confirm the order"],
    pack: parcels?.length ? ["تجهيز الباقي للشحن", "Pack the rest"] : ["جاهز للشحن", "Ready to ship"],
    // With a parcel that waits, the server sends only what is packed.
    ship: waits && rest.length ? ["شحن الطرود الجاهزة", "Ship the packed parcels"] : ["تم الشحن", "Shipped"],
    decline: ["رفض الطلب", "Reject the order"],
  };
  const done = (step: Step, now: OrderDetails["stage"]) => step === "accept" ? t("أكّدت الطلب. جهّزه الآن.", "You confirmed the order. Prepare it now.")
    : step === "decline" ? t("رفضت الطلب. يرى العميل السبب.", "You rejected the order. The customer sees the reason.")
      : step === "pack" ? now === "ready_to_ship" ? t("الطلب جاهز للشحن.", "The order is ready to ship.") : t("جُهّز الطرد، وبقي جزء من الطلب.", "The parcel is packed. A part of the order is left.")
        : now === "shipped" ? t("سُجّل الطلب مشحونًا. يكتمل عندما يؤكد العميل وصوله.", "The order is marked as shipped. It is complete when the customer confirms that it arrived.")
          : t("سُجّلت الطرود الجاهزة مشحونة، وبقي جزء من الطلب.", "The packed parcels are marked as shipped. A part of the order is left.");
  function leave() {
    if (closing.current) return;
    closing.current = true;
    box.current?.close();
    // The second press must not open the row below.
    changed();
    close();
  }
  function toggle(next: boolean) { setMenu(next); changed(); }

  async function move(action: Step, given: Given = {}) {
    if (busy.current || !order) return;
    busy.current = true;
    setMenu(false);
    setSending(action);
    setSaid(null);
    const last = again.current;
    const attempt: Attempt = last && last.action === action && last.reason === given.reason && JSON.stringify(last.lines) === JSON.stringify(given.lines) ? last
      : { action, key: crypto.randomUUID(), revision: order.revision, ...given };
    const { order: now, refusal, late } = await takeStep(owner, store, order, attempt, lang, () => !closing.current);
    again.current = refusal === "unconfirmed" ? attempt : null;
    if (refusal === "other_account") return other();
    if (now) took(now);
    // Closed meanwhile: nobody would read it here. What was done, the list shows by itself.
    if (late) missed(order.id, late);
    if (closing.current) return;
    if (refusal) setSaid({ text: refusalWords(refusal, lang), refusal });
    else {
      setSaid({ text: done(action, now.stage) });
      ask.current?.close();
      part.current?.close();
      setReason("");
      setParts({});
    }
    busy.current = false;
    setSending(null);
    // The buttons mean something else now, and the one that was pressed may be gone.
    changed(() => (main.current ?? title.current)?.focus({ preventScroll: true }));
  }
  function reject() {
    const why = reason.trim();
    if (!why) { setShort(true); field.current?.focus(); return; }
    void move("decline", { reason: why });
  }
  function packPart() {
    const typed = rest.map(({ line, quantity }) => ({ line, quantity: readPieces(parts[line] ?? "", quantity) }));
    const bad = typed.filter(({ quantity }) => quantity === null).map(({ line }) => line);
    const lines = typed.flatMap(({ line, quantity }) => quantity ? [{ line, quantity }] : []);
    if (bad.length || !lines.length) {
      setWrong(bad);
      part.current?.querySelector<HTMLElement>("#part-" + (bad[0] ?? rest[0]?.line))?.focus();
      return;
    }
    void move("pack", { lines });
  }
  const off = sending ? true : undefined;
  const alert = said && <p className={drawer.said} data-bad={said.refusal ? "" : undefined} role={said.refusal ? "alert" : "status"}>{said.text}
    {said.refusal === "signed_out" && <> <a href={"/sign-in?next=" + encodeURIComponent(here) + "&ended=1"}>{t("تسجيل الدخول", "Sign in")}</a></>}</p>;
  const inside = (question: React.RefObject<HTMLDialogElement | null>) => ({
    ref: question,
    onCancel: (event: React.SyntheticEvent) => { event.stopPropagation(); if (busy.current) event.preventDefault(); },
    onClose: (event: React.SyntheticEvent) => event.stopPropagation(),
  });

  return (
    <dialog ref={box} className={drawer.drawer} aria-labelledby="order-title" data-revision={order.revision}
      onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); if (menu) { toggle(false); more.current?.focus(); } else leave(); }}
      onClose={event => { if (event.target === event.currentTarget) leave(); }}
      onClick={event => { if (event.target === event.currentTarget) leave(); }}>
      <div className={drawer.sheet + " " + css.sheet}>
        <header className={drawer.head}>
          <div><h2 id="order-title" ref={title} tabIndex={-1}>{t("تفاصيل الطلب", "Order details")}</h2><p><bdi>{order.number}</bdi></p><p className={css.placed}>{day(order.placedAt, lang)}</p></div>
          <StagePill stage={stage} lang={lang} />
          <button type="button" className={drawer.x} aria-label={t("إغلاق", "Close")} onClick={leave}><X size={24} strokeWidth={1.5} aria-hidden="true" /></button>
        </header>
        {/* It scrolls, so the keyboard has to reach it. */}
        <div className={drawer.body + " " + css.body} tabIndex={0} role="group" aria-labelledby="order-title">
          {order.declineReason && <section className={css.declined}><h3>{t("سبب الرفض", "Reason for rejecting")}</h3><p><bdi>{order.declineReason}</bdi></p></section>}

          <h3>{t("معلومات العميل", "Customer")}</h3>
          <section className={drawer.card + " " + css.person}><span className={css.round}><UserRound size={24} strokeWidth={1.5} aria-hidden="true" /></span>
            <div><p className={css.name}><bdi>{to.name}</bdi></p><p className={drawer.small + " " + css.pin}><MapPin size={14} strokeWidth={1.5} aria-hidden="true" /><bdi>{place(to, lang)}</bdi></p></div></section>

          <h3>{t("التوصيل", "Delivery")}</h3>
          <dl className={drawer.facts}>
            <div className={drawer.wide}><dt>{t("عنوان التوصيل", "Delivery address")}</dt><dd>{addressLines(to, lang).map(line => <bdi key={line} className={css.line}>{line}</bdi>)}</dd></div>
            <div className={stage === "cancelled" ? drawer.wide : undefined}><dt>{t("نوع الشحن", "Shipping type")}</dt><dd>{deliveryWords[order.delivery]?.[lang === "ar" ? 0 : 1] ?? <bdi>{order.delivery}</bdi>}</dd></div>
            {stage !== "cancelled" && <div><dt>{order.receivedAt ? t("وصل في", "Arrived on") : t("موعد الوصول المتوقع", "Expected on")}</dt><dd>{day(order.receivedAt ?? order.expectedOn, lang)}</dd></div>}
          </dl>

          <h3>{t("المنتجات", "Products")} (<bdi>{order.lines.length}</bdi>)</h3>
          <ul className={drawer.lines}>
            {order.lines.map(line => (
              <li key={line.line}>
                <span className={drawer.picture}><ImageOff size={24} strokeWidth={1.5} aria-hidden="true" /></span>
                <div>
                  {optionOf(line.line) && <span className={drawer.tag}><bdi>{optionOf(line.line)}</bdi></span>}
                  <p><bdi>{nameOf(line.line)}</bdi></p>
                  <div className={drawer.price}><span className={drawer.tag}>{t("الكمية:", "Quantity:")} <bdi>{line.quantity.toLocaleString("en-US")}</bdi></span>
                    <span>{line.quantity > 1 && <small><bdi>{money(line.unitPriceMinor, lang)}</bdi> {t("للقطعة", "each")}</small>}<b><bdi>{money(line.amountMinor, lang)}</bdi></b></span></div>
                </div>
              </li>
            ))}
          </ul>

          {!!parcels?.length && <>
            <h3>{t("الطرود", "Parcels")} (<bdi>{parcels.length}</bdi>)</h3>
            <ul className={css.parcels}>
              {parcels.map(parcel => (
                <li key={parcel.number}>
                  <p className={css.name}><bdi>{parcel.number}</bdi></p>
                  <ul className={drawer.small}>{parcel.lines.map(({ line, quantity }) => <li key={line}><bdi>{[nameOf(line), optionOf(line)].filter(Boolean).join(" · ")}</bdi> <bdi>× {quantity.toLocaleString("en-US")}</bdi></li>)}</ul>
                  <ol className={css.track}>{parcel.steps.map(({ step, at }) => <li key={step}><span>{t(...parcelWords[step])}</span><time dateTime={at}>{day(at, lang)}</time></li>)}</ol>
                </li>
              ))}
            </ul>
          </>}

          <h3>{t("ملخص الطلب", "Order summary")}</h3>
          <dl className={drawer.sum}>
            <div><dt>{t("المجموع الفرعي", "Subtotal")} ({countPieces(pieces(order.lines), lang)})</dt><dd><bdi>{money(order.itemsMinor, lang)}</bdi></dd></div>
            {order.discountMinor > 0 && <div className={drawer.good}><dt>{t("التوفير", "Savings")}{order.couponCode && <> <span className={drawer.tag}><bdi>{order.couponCode}</bdi></span></>}</dt><dd><bdi>-{money(order.discountMinor, lang)}</bdi></dd></div>}
            <div className={order.shippingMinor ? undefined : drawer.good}><dt>{t("الشحن", "Shipping")}</dt><dd>{order.shippingMinor ? <bdi>{money(order.shippingMinor, lang)}</bdi> : t("مجاني", "Free")}</dd></div>
            {order.taxMinor > 0 && <div><dt>{t("الضريبة", "Tax")}</dt><dd><bdi>{money(order.taxMinor, lang)}</bdi></dd></div>}
            <div className={drawer.total}><dt>{t("الإجمالي", "Total")}</dt><dd><bdi>{money(order.totalMinor, lang)}</bdi></dd></div>
          </dl>

          <h3>{t("طريقة الدفع", "Payment method")}</h3>
          <section className={drawer.card + " " + css.person}><span className={css.pay}><CreditCard size={24} strokeWidth={1.5} aria-hidden="true" /></span><p className={css.name}>{t(...paymentWords[order.paymentMethod])}</p></section>
        </div>
        <footer className={drawer.foot}>
          {alert}
          {!parcels && <p className={drawer.small} role="status">{t("جارٍ تحميل التفاصيل…", "Loading the details…")}</p>}
          {stage === "shipped" && !said && <p className={drawer.small}>{t("يكتمل الطلب عندما يؤكد العميل وصوله.", "The order is complete when the customer confirms that it arrived.")}</p>}
          {noCompany && <p className={drawer.small}>{t("لا توجد شركة شحن مرتبطة بعد. يمكنك شحن هذا الطلب بعد أن يربط سوقك شركة شحن.", "No delivery company is connected yet. You can ship this order once Souqak has connected one.")}</p>}
          {parcels?.some(({ simulated }) => simulated) && <p className={drawer.small}>{t("الشحن تجريبي: لا تستلم أي شركة شحن الطرود بعد.", "Shipping is a trial: no delivery company collects the parcels yet.")}</p>}
          {parcels && open && !steps.length && !noCompany && <p className={drawer.small}>{t("ليست لديك صلاحية لتغيير حالة الطلب.", "You do not have the right to change this order.")}</p>}
          {first && <button ref={main} type="button" className={drawer.main} data-step={first} aria-disabled={off} onClick={() => void move(first)}>{sending === first ? t("جارٍ الحفظ…", "Saving…") : t(...stepWords[first])}</button>}
          {(declines || others.length > 0 || divides) && (
            <div className={drawer.buttons}>
              {declines && <button type="button" className={drawer.refuse} data-step="decline" aria-disabled={off} onClick={() => { if (busy.current) return; setSaid(null); setMenu(false); setShort(false); openQuestion(ask.current!); }}>{t(...stepWords.decline)}</button>}
              {(others.length > 0 || divides) && <div className={drawer.menuBox}>
                <button ref={more} type="button" className={css.change} aria-expanded={menu} aria-controls="order-steps" aria-disabled={off} onClick={() => { if (!busy.current) toggle(!menu); }}>
                  <span>{sending && sending !== first && sending !== "decline" ? t("جارٍ الحفظ…", "Saving…") : t("تغيير الحالة", "Change status")}</span><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></button>
                <ul id="order-steps" className={drawer.steps} hidden={!menu}>
                  {others.map(step => <li key={step}><button type="button" data-step={step} onClick={() => void move(step)}>{t(...stepWords[step])}</button></li>)}
                  {divides && <li><button type="button" data-step="part" onClick={() => { setSaid(null); setMenu(false); setWrong(null); openForm(part.current!); }}>{t("تجهيز جزء من الطلب", "Pack a part of the order")}</button></li>}
                </ul>
              </div>}
            </div>
          )}
        </footer>
      </div>

      {/* The server wants a reason, and there is no way back. */}
      <dialog {...inside(ask)} className={shared.ask + " " + drawer.ask} aria-labelledby="ask-title" aria-describedby="ask-text">
        <h2 id="ask-title">{t("رفض الطلب؟", "Reject this order?")}</h2>
        <p id="ask-text">{t("لا يمكن التراجع عن الرفض. يرى العميل السبب الذي تكتبه.", "This cannot be undone. The customer sees the reason you write.")}</p>
        <label htmlFor="why">{t("سبب الرفض", "Reason")}</label>
        <textarea id="why" ref={field} value={reason} maxLength={500} rows={3} aria-invalid={short || undefined} aria-describedby={short ? "why-error" : undefined}
          onChange={event => { setReason(event.target.value); setShort(false); }} />
        {short && <p id="why-error" className={drawer.error} role="alert">{t("اكتب سبب الرفض ليعرفه العميل.", "Write the reason, so that the customer knows it.")}</p>}
        {said?.refusal && alert}
        <button type="button" className={shared.askYes} aria-disabled={off} onClick={reject}>{sending === "decline" ? t("جارٍ الرفض…", "Rejecting…") : t("رفض الطلب", "Reject the order")}</button>
        <button type="button" className={shared.askNo} data-safe onClick={() => { if (!busy.current) ask.current?.close(); }}>{t("لا، احتفظ بالطلب", "No, keep the order")}</button>
      </dialog>

      <dialog {...inside(part)} className={shared.ask + " " + drawer.ask} aria-labelledby="part-title" aria-describedby="part-text">
        <h2 id="part-title">{t("تجهيز جزء من الطلب", "Pack a part of the order")}</h2>
        <p id="part-text">{t("اكتب كم قطعة من كل منتج في هذا الطرد. الباقي ينتظر طردًا آخر.", "Write how many pieces of each product are in this parcel. The rest waits for another one.")}</p>
        <form noValidate onSubmit={event => { event.preventDefault(); packPart(); }}>
          {rest.map(({ line, quantity }) => {
            const bad = !!wrong && (wrong.includes(line) || !wrong.length && line === rest[0]!.line);
            return (
              <div key={line} className={css.field}>
                <label htmlFor={"part-" + line}><bdi>{[nameOf(line), optionOf(line)].filter(Boolean).join(" · ")}</bdi></label>
                <span><input id={"part-" + line} inputMode="numeric" autoComplete="off" maxLength={6} placeholder="0" value={parts[line] ?? ""} aria-invalid={bad || undefined}
                  aria-describedby={"of-" + line + (bad ? " part-error" : "")} onChange={event => { setParts(now => ({ ...now, [line]: event.target.value })); setWrong(null); }} />
                  <span id={"of-" + line}>{t(`من ${quantity.toLocaleString("en-US")}`, `of ${quantity.toLocaleString("en-US")}`)}</span></span>
              </div>
            );
          })}
          {wrong && <p id="part-error" className={drawer.error} role="alert">{wrong.length ? t("اكتب رقمًا لا يزيد على ما بقي من المنتج.", "Write a number that is not more than what is left of the product.")
            : t("اكتب قطعة واحدة على الأقل.", "Write at least one piece.")}</p>}
          {said?.refusal && alert}
          <button type="submit" className={drawer.main} aria-disabled={off}>{sending === "pack" ? t("جارٍ الحفظ…", "Saving…") : t("تجهيز الطرد", "Pack the parcel")}</button>
          <button type="button" className={shared.askNo} onClick={() => { if (!busy.current) part.current?.close(); }}>{t("إلغاء", "Cancel")}</button>
        </form>
      </dialog>
    </dialog>
  );
}
