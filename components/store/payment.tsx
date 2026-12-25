"use client";
import { CreditCard, Smartphone, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { readAddresses, type Choice } from "../../lib/checkout";
import {
  couponWords, endTestPayment, endTry, findOrder, isTest, methodWords, methods, noteAway, pauseBefore, payWords, placeOrder, startPayment, stateOf, stateWords,
  stuckWords, waitWords, wasAway, whyNotPay, type PaymentChoice, type PayProblem, type TestResult,
} from "../../lib/payment";
import type { ShortRule } from "../../lib/short-address";
import type { Address } from "../../lib/server/addresses";
import type { Review } from "../../lib/server/checkout-submission";
import type { Order, PaymentMethod } from "../../lib/server/orders";
import { AddressDialog } from "./address-form";
import { StoreHeader } from "./header";
import { OrderMissing, OrderSum, useOrder, type OrderPage } from "./order-summary";
import { changed } from "./question";
import css from "./payment.module.css";

/** The order needs no more payment here, or it is paid on this page. Otherwise the person goes to the payment company. */
async function payFor(owner: string, order: Order, open: (address: string) => void) {
  if (stateOf(order) === "waiting" && order.payment.provider !== "simulated") {
    const start = await startPayment(owner, order.id);
    if ("url" in start && start.url) {
      noteAway(order.id);
      return location.assign(start.url);
    }
  }
  // It says how the payment stands, and offers the way to the company once more.
  open("/checkout/payment/" + order.id);
}

/** W041 and W042: the last step of the checkout. It is drawn inside components/store/checkout.tsx, which asks for the sum. */
export function PaymentStep({ lang, title, owner, addresses, address, choice, change, review, asking, again, shortAddress, refreshed, lost }: {
  lang: Locale;
  /** Who comes from the step before goes on reading here. */
  title?: React.Ref<HTMLHeadingElement>;
  owner: string;
  /** The address book, the default first. */
  addresses: Address[];
  /** Where the order goes. */
  address: Address;
  choice: Choice & PaymentChoice;
  change: (part: Partial<PaymentChoice>) => void;
  review: Review | null;
  /** The sum is being asked for again. */
  asking: boolean;
  again: () => void;
  /** For the address form, see there. */
  shortAddress?: ShortRule;
  /** The address book was read again. */
  refreshed: (book: Address[]) => void;
  lost: (code: "other_account" | "signed_out") => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const router = useRouter();
  const [problem, setProblem] = useState<PayProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState(choice.coupon);
  // Why the last code did not work. The order goes on without it.
  const [refused, setRefused] = useState<Review["coupon"]>(null);
  const working = useRef(false);
  const id = useId();
  const applied = choice.coupon && review?.coupon?.outcome === "ok" ? review.coupon : null;
  const billing = addresses.find(({ id }) => id === choice.billing) ?? address;
  const why = asking || !review ? null : whyNotPay(review, lang);
  const off = busy || asking || !review || why !== null;

  useEffect(() => {
    if (!choice.coupon || !review?.coupon || review.coupon.outcome === "ok") return;
    setRefused(review.coupon);
    setCode(choice.coupon);
    change({ coupon: "" });
  }, [review]);
  useEffect(() => {
    // The browser's own way back from the payment company can show this page as it was left.
    const back = (event: PageTransitionEvent) => { if (event.persisted) rest(); };
    addEventListener("pageshow", back);
    return () => removeEventListener("pageshow", back);
  }, []);

  function rest() {
    working.current = false;
    setBusy(false);
  }
  /** What is on its way is the choice that was confirmed. Until its answer is here nobody changes it. */
  const choose: typeof change = part => { if (!working.current) change(part); };
  /** One order for one press, however often it is pressed. */
  async function send(ask: () => ReturnType<typeof placeOrder>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setProblem(null);
    const answer = await ask();
    if ("order" in answer) return payFor(owner, answer.order, address => router.push(address));
    const { code } = answer.problem;
    if (code === "signed_out" || code === "other_account") return lost(code);
    if (code === "stale" || code === "missing") {
      const book = await readAddresses(owner);
      if ("addresses" in book) refreshed(book.addresses);
    }
    // What the person sees next is what the order costs now.
    if (code !== "unconfirmed") again();
    changed();
    setProblem(answer.problem);
    rest();
  }
  const pay = () => {
    if (off || !review.review) return;
    const { lines, delivery, method, coupon } = choice;
    void send(() => placeOrder(owner, { review: review.review!, lines, delivery, method, address, ...(billing.id !== address.id && { billing }), ...(coupon && { coupon }) }));
  };

  return (
    <div className={css.columns}>
      <div className={css.payment}>
        <div role="radiogroup" aria-labelledby={id + "method"}>
          <h1 id={id + "method"} ref={title} tabIndex={-1}>{t("طريقة الدفع", "Payment method")}</h1>
          <div className={css.methods}>
            {methods.map(method => (
              <label key={method} className={css.method}>
                <input className="spoken" type="radio" name="method" value={method} checked={choice.method === method} aria-disabled={busy || undefined} onChange={() => choose({ method })} />
                <MethodIcon method={method} /><span>{t(...methodWords[method])}</span>
              </label>
            ))}
          </div>
        </div>
        {review?.payment && <p className={css.where}>{isTest(review.payment)
          ? t("هذه دفعة تجريبية: لن يُدفع أي مبلغ.", "This is a test payment: no money will be taken.")
          : t("تدفع في صفحة شركة الدفع نفسها. لا يرى سوقك بيانات بطاقتك ولا يحفظها.", "You pay on the payment company's own page. Souqak never sees your card details and never keeps them.")}</p>}
        <div className={css["billing-head"]}>
          <h2 id={id + "billing"}>{t("عنوان الفواتير", "Billing address")}</h2>
          <button type="button" className={css.add} aria-haspopup="dialog" aria-disabled={busy || undefined} onClick={() => { if (!working.current) setAdding(true); }}><Icon name="plus" size={16} /><span>{t("عنوان جديد", "New address")}</span></button>
        </div>
        <div role="radiogroup" aria-labelledby={id + "billing"}>
          {addresses.map(item => (
            <label key={item.id} className={css.address}>
              <span className={css.round}><input type="radio" name="billing" value={item.id} checked={item.id === billing.id} aria-disabled={busy || undefined} onChange={() => choose({ billing: item.id === address.id ? null : item.id })} /><Icon name="check" size={12} /></span>
              <span className={css["address-text"]}>
                <span className={css.name}><bdi>{item.firstName} {item.lastName}</bdi>{item.id === address.id && <span className={css.tag}>{t("عنوان الشحن", "Shipping address")}</span>}</span>
                <span className={css.street}><bdi>{item.fullAddress}</bdi><br /><bdi>{item.city}</bdi> <bdi dir="ltr">{item.postalCode}</bdi></span>
              </span>
            </label>
          ))}
        </div>
      </div>
      <div className={css.side}>
        <OrderSum lang={lang} amounts={review} pieces={review?.lines.reduce((all, { quantity }) => all + quantity, 0)} estimated busy={asking}>
          <button type="button" className={css.confirm} aria-disabled={off || undefined} aria-describedby={why || asking || !review ? id + "why" : undefined} onClick={pay}>{busy ? t("جارٍ الإرسال…", "Sending…") : t("تأكيد الدفع", "Confirm payment")}</button>
          {(why || asking || !review) && <p className={css.note} id={id + "why"}>{why ?? (asking ? t("جارٍ الحساب…", "Working it out…") : t("الإجمالي غير معروف الآن.", "The total is not known just now."))}</p>}
          <div role="alert">{problem && (
            <div className={css.problem}>
              <p>{payWords(problem, lang)}</p>
              {problem.code === "open" && problem.order && <a className={css.link} href={"/checkout/payment/" + problem.order.id}>{t("أكمل دفع ذلك الطلب", "Go on to pay for that order")}</a>}
              {problem.code === "unconfirmed" && <button type="button" className={css.link} aria-disabled={busy || undefined} onClick={() => void send(() => findOrder(owner))}>{t("تحقق الآن", "Look now")}</button>}
              {(problem.code === "empty" || problem.code === "cannot_order") && <a className={css.link} href="/basket">{t("العودة إلى السلة", "Back to the basket")}</a>}
            </div>
          )}</div>
        </OrderSum>
        <section className={css.promo} aria-labelledby={id + "promo"}>
          <h2 id={id + "promo"}>{t("رمز الترويج", "Promo code")}</h2>
          <p>{t("إذا كان لديك رمز ترويجي، يمكنك إدخاله هنا.", "If you have a promo code, you can enter it here.")}</p>
          <form className={css["promo-row"]} onSubmit={event => {
            event.preventDefault();
            if (asking || busy || applied || !code.trim()) return;
            setRefused(null);
            change({ coupon: code.trim() });
          }}>
            <span className={css.code}><Icon name="discount" /><input aria-labelledby={id + "promo"} aria-describedby={refused ? id + "code" : undefined} aria-invalid={!!refused || undefined} dir="auto" maxLength={40} autoComplete="off" autoCapitalize="characters" spellCheck={false}
              placeholder={t("أدخل رمز الترويج", "Enter promo code")} value={applied ? choice.coupon : code} readOnly={!!applied} onChange={event => { setCode(event.target.value); setRefused(null); }} /></span>
            {applied
              ? <button key="remove" type="button" className={css.remove} aria-disabled={busy || undefined} onClick={() => { if (working.current) return; changed(); setCode(""); change({ coupon: "" }); }}>{t("إزالة الرمز", "Remove code")}</button>
              : <button key="apply" type="submit" className={css.apply} aria-disabled={asking || busy || !code.trim() || undefined}>{choice.coupon && asking ? t("جارٍ التحقق…", "Checking…") : t("تطبيق الرمز", "Apply code")}</button>}
          </form>
          <div role="status">
            {applied && <p className={css.success}><Icon name="done" /><span>{couponWords(applied, lang)}</span></p>}
            {refused && <p className={css.refused} id={id + "code"}>{couponWords(refused, lang)}</p>}
          </div>
        </section>
      </div>
      {adding && <AddressDialog lang={lang} owner={owner} shortAddress={shortAddress} here="/checkout?step=payment" title={t("إضافة عنوان فواتير جديد", "Add a new billing address")} close={() => setAdding(false)}
        saved={(book, id) => { refreshed(book); change({ billing: id }); setAdding(false); }} refreshed={refreshed} lost={() => lost("other_account")} />}
    </div>
  );
}

/** W043: the payment company sends the person back to this page. It only looks. The server alone says what became of the payment. */
export function PaymentPage({ lang, categories, visitor, owner, count, here, order: first, why }: OrderPage) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const router = useRouter();
  const { order, none, look, take, lose } = useOrder(owner, first, why);
  // Only the browser knows whether the person was at the payment company. null: it has not told yet, and somebody who has just paid must not read "not paid yet".
  const [away, setAway] = useState<boolean | null>(null);
  const [looks, setLooks] = useState(0);
  const [busy, setBusy] = useState<TestResult | "company" | null>(null);
  const [told, setTold] = useState("");
  // The server said that nobody can pay here now, so no button offers it until the page is opened again.
  const [closed, setClosed] = useState(false);
  const working = useRef(false);
  const state = order && stateOf(order);
  const test = order?.payment.provider === "simulated";
  // About twenty seconds of looking. Then the person hears what else can be done.
  const wait = state !== "waiting" ? null : test && !closed ? "test" as const : test || away === false ? "start" as const : looks < 8 ? "away" as const : "late" as const;
  const over = state === "failed" || state === "abandoned" || state === "expired";
  const view = wait && closed ? "closed" : wait ?? state;
  const seen = useRef(view);

  useEffect(() => {
    // The order of the last try is known now.
    endTry();
    const back = (event: PageTransitionEvent) => { if (event.persisted) rest(); };
    addEventListener("pageshow", back);
    return () => removeEventListener("pageshow", back);
  }, []);
  useLayoutEffect(() => setAway(!!first && wasAway(first.id)), []);
  useLayoutEffect(() => {
    // Other buttons stand here now, and the finger may already be on its way.
    if (seen.current !== view) changed();
    seen.current = view;
  }, [view]);
  useEffect(() => { if (state === "paid") router.replace("/checkout/done/" + order!.id); }, [state]);
  useEffect(() => {
    if (state !== "waiting" || test) return;
    let on = true;
    const timer = setTimeout(async () => {
      if (!document.hidden) await look();
      if (on) setLooks(n => n + 1);
    }, pauseBefore(looks));
    return () => { on = false; clearTimeout(timer); };
  }, [state, test, looks]);

  function rest() {
    working.current = false;
    setBusy(null);
  }
  async function act(what: TestResult | "company") {
    if (working.current || !order || owner === null) return;
    working.current = true;
    setBusy(what);
    setTold("");
    if (what === "company") {
      const start = await startPayment(owner, order.id);
      if ("url" in start && start.url) {
        noteAway(order.id);
        return location.assign(start.url);
      }
      if ("problem" in start && !settle(start.problem)) stuck(start.problem, what);
      // Nothing is left to pay.
      if ("url" in start) await look();
    } else {
      const answer = await endTestPayment(owner, order.id, what);
      if ("order" in answer) take(answer.order);
      else if (!settle(answer.problem)) {
        // Saved or not: the order itself tells.
        const now = await look();
        if (!now || stateOf(now) === "waiting") stuck(answer.problem, what);
      }
    }
    rest();
  }
  function stuck({ code }: PayProblem, what: TestResult | "company") {
    setClosed(code === "payment_closed");
    setTold(stuckWords(code, what, lang));
  }
  /** Whether the refusal already tells how the order stands. */
  function settle({ code, order }: PayProblem): boolean {
    if (order) take(order);
    else if (code === "signed_out" || code === "other_account" || code === "missing" || code === "denied") lose(code);
    else return false;
    return true;
  }

  const words = !order ? null : wait ? waitWords(wait, order, lang) : stateWords(state!, order, lang);
  const spinning = wait === "away" || wait === "late" || state === "paid";
  return (
    <>
      <StoreHeader lang={lang} categories={categories} basket={order ? count : null} visitor={visitor} here={here} />
      <main className={css.page}>
        {!order || !words ? <OrderMissing lang={lang} why={none ?? "unavailable"} here={here} /> : (
          <div className={css.box}>
            {spinning && <Spinner />}
            <div role="status">
              <h1>{words.title}</h1>
              <p>{words.text}</p>
            </div>
            <div className={css.actions}>
              {wait === "test" && results.map(([result, ar, en]) => (
                <button key={result} type="button" className={result === "succeeded" ? css.main : css.other} aria-disabled={!!busy || undefined} onClick={() => void act(result)}>{busy === result ? t("جارٍ الإرسال…", "Sending…") : t(ar, en)}</button>))}
              {(wait === "start" || wait === "late") && !closed && <button type="button" className={css.main} aria-disabled={!!busy || undefined} onClick={() => void act("company")}>{busy ? t("جارٍ الفتح…", "Opening…") : t("المتابعة إلى الدفع", "Go on to payment")}</button>}
              {over && <a className={css.main} href="/checkout?step=payment">{t("حاول مرة أخرى", "Try again")}</a>}
              {(over || wait && closed) && <a className={css.other} href="/basket">{t("العودة إلى السلة", "Back to the basket")}</a>}
            </div>
            <p role="alert" className={css.told}>{told}</p>
          </div>
        )}
      </main>
    </>
  );
}
const results = [["succeeded", "نجح الدفع", "It succeeds"], ["failed", "فشل الدفع", "It fails"], ["abandoned", "أوقفه المشتري", "The shopper stops it"]] as const;

/** The waiting circle of the approved page. */
const dots = [[40, 13.35, "#392265"], [58.9, 21.15, "#f4eaff"], [66.7, 40.05, "#e2d2f3"], [58.85, 58.95, "#bba5d3"], [40, 66.65, "#8d6eae"], [21.15, 58.95, "#8257ac"], [13.35, 40.05, "#7444a4"], [21.15, 21.15, "#643494"]] as const;
const Spinner = () => <svg className={css.spinner} width={80} height={80} viewBox="0 0 80 80" aria-hidden="true">{dots.map(([x, y, fill]) => <circle key={fill} cx={x} cy={y} r={6.65} fill={fill} />)}</svg>;

/** Neutral pictures, until the companies' own marks may be used. */
function MethodIcon({ method }: { method: PaymentMethod }) {
  const Shape = method === "card" ? CreditCard : method === "paypal" ? Wallet : Smartphone;
  return <Shape size={28} strokeWidth={1.3} aria-hidden="true" />;
}

/** The drawings of the approved page: the path and its line width. */
const icons = {
  plus: ["M4.5 12h15M12 4.5v15", 2.2],
  check: ["m4 12 5 5 11-11", 3],
  done: ["M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22zM7 12l3.5 3.5L17 9", 1.8],
  discount: ["m12 2 3 2.5 4 .5.5 4L22 12l-2.5 3-.5 4-4 .5-3 2.5-3-2.5-4-.5-.5-4L2 12l2.5-3L5 5l4-.5zM9 15l6-6M9 9h.01M15 15h.01", 1.5],
} as const;
function Icon({ name, size = 20 }: { name: keyof typeof icons; size?: number }) {
  const [path, width] = icons[name];
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}
