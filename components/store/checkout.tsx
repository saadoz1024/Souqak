"use client";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import type { Locale } from "../../lib/catalog";
import {
  askReview, keepChoice, problemWords, readAddresses, readChoice, services, serviceWords, shownPhone, whenWords, whyNot, type Choice, type Problem, type Service,
} from "../../lib/checkout";
import { price } from "../../lib/price";
import type { Address } from "../../lib/server/addresses";
import type { Review, TickedLine } from "../../lib/server/checkout-submission";
import type { Visitor } from "../../lib/visitor";
import type { ShortRule } from "../../lib/short-address";
import { AddressDialog } from "./address-form";
import { StoreHeader } from "./header";
import { OrderSum } from "./order-summary";
import { PaymentStep } from "./payment";
import { changed } from "./question";
import css from "./checkout.module.css";

/** W039 and W040 over it, then W041 and W042. The steps are one page, so what was chosen and its sum go along. */
export function Checkout({ lang, step, categories, visitor, owner, count, all, book, shortAddress }: {
  lang: Locale;
  step: "shipping" | "payment";
  categories: { slug: string; ar: string; en: string }[];
  visitor: Visitor;
  /** The account that this page was drawn for. Null when nobody could check the session. */
  owner: string | null;
  /** For the address form, see there. */
  shortAddress?: ShortRule;
  /** The pieces in the basket. Null when it could not be read. */
  count: number | null;
  /** Everything in the basket that can be ordered. */
  all: TickedLine[];
  /** The address book, the default first. Null when it could not be read. */
  book: Address[] | null;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const router = useRouter();
  const [going, go] = useTransition();
  const [addresses, setAddresses] = useState(book);
  // Null until this tab has told what was chosen.
  const [choice, setChoice] = useState<Choice | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [asking, setAsking] = useState(true);
  const [tries, setTries] = useState(0);
  const [editing, setEditing] = useState<Address | "new" | null>(null);
  const [said, setSaid] = useState("");
  const turn = useRef(0);
  const title = useRef<HTMLHeadingElement>(null);

  const address = addresses?.find(({ id }) => id === choice?.address) ?? addresses?.[0] ?? null;
  const version = address && address.id + "/" + address.revision;
  // Without an address there is nothing to pay for yet, so the step before is shown.
  const paying = step === "payment" && !!address && owner !== null;
  const here = step === "payment" ? "/checkout?step=payment" : "/checkout";
  const drawn = useRef(paying);

  useLayoutEffect(() => {
    if (drawn.current === paying) return;
    drawn.current = paying;
    // Other buttons stand here now, and the one that was pressed is gone.
    changed();
    title.current?.focus();
  }, [paying]);
  useEffect(() => { if (book) setAddresses(book); }, [book]);
  useEffect(() => { setChoice(readChoice(owner, all)); }, []);
  // Without a known account nothing is written, so that what was chosen is still there after "Try again".
  useEffect(() => { if (choice && owner !== null) keepChoice(owner, choice); }, [choice]);
  useEffect(() => {
    // Coming back with the browser's button can show a page from an hour ago.
    const back = (event: PageTransitionEvent) => { if (event.persisted) router.refresh(), setTries(n => n + 1); };
    addEventListener("pageshow", back);
    return () => removeEventListener("pageshow", back);
  }, []);
  useEffect(() => {
    if (owner === null) return;
    // Somebody else may have signed in in another tab, or nobody is any more. Then nothing of this person stays.
    const look = async () => {
      const read = await readAddresses(owner);
      if ("problem" in read && (read.problem === "other_account" || read.problem === "signed_out")) lose(read.problem);
    };
    addEventListener("focus", look);
    return () => removeEventListener("focus", look);
  }, [owner]);
  useEffect(() => {
    if (!choice || visitor !== "in") return;
    // Every choice asks again, and only the newest answer counts.
    const mine = ++turn.current;
    setAsking(true);
    void (async () => {
      // Without a known account nothing private is asked. "Try again" loads the page.
      const answer = owner === null ? { problem: { code: "unavailable" as const } }
        : choice.lines.length || count === null ? await askReview(owner, choice, address) : { problem: { code: "empty" as const } };
      let fresh: Address[] | null = null;
      if (owner !== null && "problem" in answer && (answer.problem.code === "stale" || answer.problem.code === "missing")) {
        const read = await readAddresses(owner);
        if ("addresses" in read) fresh = read.addresses;
      }
      if (mine !== turn.current) return;
      setAsking(false);
      setReview("review" in answer ? answer.review : null);
      setProblem("problem" in answer ? answer.problem : null);
      if (fresh) setAddresses(fresh);
    })();
    return () => { turn.current++; };
  }, [choice?.lines, choice?.delivery, choice?.coupon, version, tries, visitor]);

  function lose(code: "other_account" | "signed_out") {
    turn.current++;
    setAsking(false);
    setReview(null);
    setEditing(null);
    setProblem({ code });
  }
  const change = (part: Partial<Choice>) => setChoice(now => now && { ...now, ...part });
  // An address that changed elsewhere is read again, and the page asks by itself.
  const told = problem && !((problem.code === "stale" || problem.code === "missing") && asking) ? problem : null;
  // In these states nothing on this page can be chosen, so only the message and the way back stay.
  const stopped = visitor !== "in" || !!told && ["open", "empty", "signed_out", "other_account", "denied"].includes(told.code);
  const left = told?.code === "signed_out" || told?.code === "other_account";
  const pieces = review?.lines.reduce((all, { quantity }) => all + quantity, 0);
  const why = review && !asking ? whyNot(review, !!address, lang) : null;
  const off = asking || !review || why !== null;

  return (
    <>
      <StoreHeader lang={lang} categories={categories} basket={left ? null : count} visitor={visitor} here={here} />
      <main className={css.checkout}>
        <ol className={css.progress} aria-label={t("مراحل إتمام الطلب", "Checkout steps")}>
          <li><Icon name="bag" /><span className={css.bar + " " + css.full} /><span>{t("السلة", "Cart")}</span></li>
          <li aria-current={paying ? undefined : "step"}><Icon name="truck" /><span className={css.bar + " " + css.full} /><span>{t("الشحن", "Shipping")}</span></li>
          <li aria-current={paying ? "step" : undefined}><Icon name="card" /><span className={paying ? css.bar + " " + css.part : css.bar} /><span>{t("الدفع", "Payment")}</span></li>
        </ol>
        {stopped && <h1 className="spoken">{t("إتمام الطلب", "Checkout")}</h1>}
        <p className="spoken" role="status">{said}</p>
        <div role="alert">{(visitor === "closed" || told) && (
          <div className={css.problem}>
            <p>{told ? problemWords(told, lang) : t("إتمام الطلب غير متاح هنا بعد.", "Checkout is not available here yet.")}</p>
            <div>
              {told?.code === "signed_out" && <a className={css.main} href={"/sign-in?next=" + encodeURIComponent(here)}>{t("تسجيل الدخول", "Sign in")}</a>}
              {told?.code === "open" && told.order && <a className={css.main} href={"/checkout/payment/" + told.order.id}>{t("أكمل دفع ذلك الطلب", "Go on to pay for that order")}</a>}
              {told?.code === "short_address" && address && <button type="button" className={css.main} aria-haspopup="dialog" onClick={() => setEditing(address)}>{t("تعديل هذا العنوان", "Edit this address")}</button>}
              {told && !["signed_out", "other_account", "empty", "denied", "short_address"].includes(told.code) && (
                <button type="button" className={told.code === "open" ? css.other : css.main} aria-disabled={asking || undefined} onClick={() => { if (!asking) owner === null ? location.reload() : setTries(tries + 1); }}>{t("حاول مرة أخرى", "Try again")}</button>)}
              {told?.code === "other_account" && <button type="button" className={css.main} onClick={() => location.reload()}>{t("حمّل الصفحة من جديد", "Load the page again")}</button>}
              <a className={css.other} href="/basket">{t("العودة إلى السلة", "Back to the basket")}</a>
            </div>
          </div>
        )}</div>
        {!stopped && paying && (
          // Until this tab has told what was chosen, it is what everybody starts with.
          <PaymentStep lang={lang} shortAddress={shortAddress} title={title} owner={owner} addresses={addresses!} address={address} choice={choice ?? readChoice(null, all)} change={change} review={review} asking={asking}
            again={() => setTries(n => n + 1)} refreshed={setAddresses} lost={lose} />
        )}
        {!stopped && !paying && (
          <div className={css.columns}>
            <div className={css.content}>
              <div className={css.segments} role="group" aria-label={t("طريقة الاستلام", "Delivery method")}>
                <button className={css.segment} type="button" disabled aria-pressed="false"><Icon name="box" size={16} /><span>{t("استلام", "Pickup")}</span><small>{t("غير متاح بعد", "Not available yet")}</small></button>
                <button className={css.segment + " " + css.current} type="button" aria-pressed="true"><Icon name="truck" size={16} /><span>{t("الشحن", "Shipping")}</span></button>
              </div>
              <div className={css.ships} role="radiogroup" aria-labelledby="ship-title">
                <h1 id="ship-title" ref={title} tabIndex={-1}>{t("نوع الشحن", "Shipping type")}</h1>
                <div className={css["ship-list"]} aria-busy={asking}>
                  {services.map(service => {
                    const offer = review?.deliveries.find(delivery => delivery.service === service);
                    const off = !!offer && offer.shippingMinor === null;
                    return (
                      <label key={service} className={css.ship} data-off={off || undefined}>
                        <input className="spoken" type="radio" name="ship" value={service} checked={choice?.delivery === service} disabled={off || !choice}
                          onChange={() => change({ delivery: service })} />
                        <Icon name={ships[service]} />
                        <span className={css["ship-text"]}>
                          <span className={css["ship-name"]}>{t(...serviceWords[service])}</span>
                          <span className={css.when}>{offer ? whenWords(offer, lang) : "\u00a0"}</span>
                          <span className={css.price}>{!offer ? asking ? t("جارٍ الحساب…", "Working it out…") : t("السعر غير معروف الآن", "Price not known just now")
                            : offer.shippingMinor === null ? t("غير متاح لهذا الطلب الآن", "Not available for this order now")
                              : offer.shippingMinor ? <bdi dir="ltr">+{price(offer.shippingMinor)}</bdi> : <><bdi dir="ltr">{price(0)}</bdi> {t("(مجاني)", "(free)")}</>}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <div className={css["address-head"]}>
                <h2 id="address-title">{t("اختر عنوان الشحن", "Choose a shipping address")}</h2>
                <button type="button" className={css.add} aria-haspopup="dialog" disabled={!addresses || owner === null} onClick={() => setEditing("new")}><Icon name="plus" size={16} /><span>{t("عنوان جديد", "New address")}</span></button>
              </div>
              {!addresses ? (
                <p className={css.plain}>{t("تعذّر تحميل عناوينك الآن.", "Your addresses cannot be loaded just now.")} <button type="button" onClick={() => router.refresh()}>{t("حاول مرة أخرى", "Try again")}</button></p>
              ) : !addresses.length ? (
                <p className={css.plain}>{t("لا يوجد عنوان محفوظ بعد. أضف عنوانًا لنعرف أين نوصل طلبك.", "No saved address yet. Add one so that we know where to deliver your order.")}</p>
              ) : (
                <div role="radiogroup" aria-labelledby="address-title">
                  {addresses.map(item => (
                    <div className={css.place} key={item.id}>
                      <label className={css["place-text"]}>
                        <input className="spoken" type="radio" name="address" value={item.id} checked={item.id === address?.id} onChange={() => change({ address: item.id })} />
                        <span className={css["place-head"]}><bdi className={css.name}>{item.firstName} {item.lastName}</bdi>{item.isDefault && <span className={css.tag}>{t("افتراضي", "Default")}</span>}</span>
                        <span className={css.street}><bdi>{item.fullAddress}</bdi><br /><bdi>{item.city}</bdi> <bdi dir="ltr">{item.postalCode}</bdi></span>
                        <span className={css.tel}><Icon name="phone" size={16} /><bdi dir="ltr">{shownPhone(item.phone)}</bdi></span>
                      </label>
                      <button className={css.edit} type="button" aria-haspopup="dialog" aria-label={t("تعديل عنوان ", "Edit the address of ") + item.firstName + " " + item.lastName + t("، ", ", ") + item.city}
                        onClick={() => setEditing(item)}><Icon name="pen" size={16} /><span>{t("تعديل", "Edit")}</span></button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className={css.side}>
              <OrderSum lang={lang} amounts={review} pieces={pieces} estimated busy={asking}>
                <button type="button" className={css.confirm} aria-disabled={off || going || undefined} aria-describedby={off ? "why-next" : undefined}
                  onClick={() => { if (!off && !going) go(() => router.push("/checkout?step=payment")); }}>{t("المتابعة إلى الدفع", "Continue to payment")}</button>
                {off && <p className={css.note} id="why-next">{why ?? (asking ? t("جارٍ الحساب…", "Working it out…") : t("الإجمالي غير معروف الآن.", "The total is not known just now."))}</p>}
                {review?.lines.some(({ availability }) => availability !== "sufficient") && <p className={css.note}><a href="/basket">{t("العودة إلى السلة", "Back to the basket")}</a></p>}
              </OrderSum>
            </div>
          </div>
        )}
      </main>
      {editing && owner !== null && <AddressDialog owner={owner} shortAddress={told?.code === "short_address" ? "required" : shortAddress} here="/checkout" lost={() => lose("other_account")} key={editing === "new" ? "new" : editing.id} lang={lang} editing={editing === "new" ? undefined : editing} first={!addresses?.length}
        close={() => setEditing(null)} saved={(book, id) => {
          setAddresses(book);
          change({ address: id });
          setSaid(t("حُفظ العنوان.", "The address is saved."));
          setEditing(null);
        }} refreshed={setAddresses} />}
    </>
  );
}

const ships: Record<Service, keyof typeof icons> = { standard: "truck", express: "express", "same-day": "bolt" };
/** The drawings of the approved page: the path and its line width. */
const icons = {
  bag: ["M3.7 11.5c0-3.3 1.6-4.7 4.6-4.7h7.4c3 0 4.8 1.4 4.8 4.7v5c0 3.4-1.6 4.9-5 4.9h-7c-3.3 0-4.8-1.5-4.8-4.9zM8.7 6.8v-.9a3.3 3 0 0 1 6.6 0v.9M8.5 10.6c1.4 3.6 5.6 3.6 7 0", 1.6],
  card: ["M6.5 5.2h12a2.8 2.8 0 0 1 2.8 2.8v8a2.8 2.8 0 0 1-2.8 2.8h-12A2.8 2.8 0 0 1 3.7 16V8a2.8 2.8 0 0 1 2.8-2.8zM3.7 9h17.6M7.3 13h2.6", 1.4],
  pen: ["M3.4 20.2v-5.4L15 3.2a1.6 1.6 0 0 1 2.2 0l3.6 3.4a1.6 1.6 0 0 1 0 2.2L9 20.2zM13.2 5.2l5.6 5.4M9.2 14.8l2.4-2.4", 1.5],
  plus: ["M4.5 12h15M12 4.5v15", 2.2],
  box: ["M2.2 8.2 3.6 3.4h16.2l1.4 4.8v11a1.6 1.6 0 0 1-1.6 1.6H3.8a1.6 1.6 0 0 1-1.6-1.6zM2.2 8.2h19M8.6 3.4v6.4c0 2.6 5.8 2.6 5.8 0V3.4M4.6 18.8l2-2", 1.3],
  bolt: ["M13 2 4 14h7l-1 8 10-13h-7z", 1.5],
  express: ["M7.8 3.9h12.6q1.5 0 1.2 1.6l-1.9 9.3q-.3 1.4-1.8 1.4H5.2q-1.5 0-1.2-1.6l1.9-9.3q.3-1.4 1.9-1.4zM11.2 3.9v1.6q0 1.4 1.4 1.4h1.8q1.4 0 1.4-1.4V3.9M7.8 12.8h1.8M2.4 19.8h14.4M1.4 3.8h1.4M1.4 6.8h.6", 1.6],
  phone: ["M5 3h4l2 5-2.5 2a12 12 0 0 0 5.5 5.5l2-2.5 5 2v4c0 3-6 2-10-1S2 7 5 3z", 1.5],
  truck: ["M1.6 3.1h4.6M8.2 3.1h4.5v9M1.6 5.6h3M1.6 8.1h1.2M1.6 10.6v3.9q0 1.6 1.6 1.6h.7M1.6 12.1h11.1M7.1 16.1h5.8M12.7 5.6h2.5q1 0 1.5.9l1.7 3.1v4.9q0 1.6-1.6 1.6h-.7M18.2 11h-2.7V8.2h1.9M3.9 16.1a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0M12.9 16.1a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0", 1.2],
} as const;
function Icon({ name, size = 20 }: { name: keyof typeof icons; size?: number }) {
  const [path, width] = icons[name];
  return <svg viewBox={name === "truck" ? "0 0 20 20" : "0 0 24 24"} width={size} height={size} fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}
