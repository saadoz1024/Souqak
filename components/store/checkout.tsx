"use client";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useId, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import {
  addAddress, askReview, bookWords, buildingTypes, draftOf, editAddress, fieldWords, keepChoice, problemWords, readAddresses, readChoice, regions,
  services, serviceWords, shownPhone, whenWords, whyNot, type BookProblem, type Choice, type Draft, type FieldErrors, type Problem, type Service,
} from "../../lib/checkout";
import { price } from "../../lib/price";
import type { Address } from "../../lib/server/addresses";
import type { Review, TickedLine } from "../../lib/server/checkout-submission";
import { countItems } from "../../lib/shop-basket";
import type { Visitor } from "../../lib/visitor";
import { StoreHeader } from "./header";
import { changed, openQuestion } from "./question";
import css from "./checkout.module.css";

type Words = (ar: string, en: string) => string;

/** W039, and W040 over it. */
export function Checkout({ lang, categories, visitor, owner, count, all, book }: {
  lang: Locale;
  categories: { slug: string; ar: string; en: string }[];
  visitor: Visitor;
  /** The account that this page was drawn for. Null when nobody could check the session. */
  owner: string | null;
  /** The pieces in the basket. Null when it could not be read. */
  count: number | null;
  /** Everything in the basket that can be ordered. */
  all: TickedLine[];
  /** The address book, the default first. Null when it could not be read. */
  book: Address[] | null;
}) {
  const t: Words = (ar, en) => lang === "ar" ? ar : en;
  const router = useRouter();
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
  }, [choice?.lines, choice?.delivery, version, tries, visitor]);

  function lose(code: "other_account" | "signed_out") {
    turn.current++;
    setAsking(false);
    setReview(null);
    setEditing(null);
    setProblem({ code });
  }
  const change = (part: Partial<Choice>) => setChoice(now => now && { ...now, ...part });
  const sum = (minor: number | null | undefined) => minor === null || minor === undefined
    ? <><span aria-hidden="true">–</span><span className="spoken">{t("غير معروف الآن", "Not known just now")}</span></> : <bdi dir="ltr">{price(minor)}</bdi>;
  const charge = (minor: number) => minor ? <bdi dir="ltr">{price(minor)}</bdi> : <><bdi dir="ltr">{price(0)}</bdi> {t("(مجاني)", "(free)")}</>;
  // An address that changed elsewhere is read again, and the page asks by itself.
  const told = problem && !((problem.code === "stale" || problem.code === "missing") && asking) ? problem : null;
  // In these states nothing on this page can be chosen, so only the message and the way back stay.
  const stopped = visitor !== "in" || !!told && ["open", "empty", "signed_out", "other_account", "denied"].includes(told.code);
  const left = told?.code === "signed_out" || told?.code === "other_account";
  const pieces = review?.lines.reduce((all, { quantity }) => all + quantity, 0);
  const why = review && !asking ? whyNot(review, !!address, lang) : null;

  return (
    <>
      <StoreHeader lang={lang} categories={categories} basket={left ? null : count} visitor={visitor} here="/checkout" />
      <main className={css.checkout}>
        <ol className={css.progress} aria-label={t("مراحل إتمام الطلب", "Checkout steps")}>
          <li><Icon name="bag" /><span className={css.bar + " " + css.full} /><span>{t("السلة", "Cart")}</span></li>
          <li aria-current="step"><Icon name="truck" /><span className={css.bar + " " + css.full} /><span>{t("الشحن", "Shipping")}</span></li>
          <li><Icon name="card" /><span className={css.bar} /><span>{t("الدفع", "Payment")}</span></li>
        </ol>
        {stopped && <h1 className="spoken">{t("إتمام الطلب", "Checkout")}</h1>}
        <p className="spoken" role="status">{said}</p>
        <div role="alert">{(visitor === "closed" || told) && (
          <div className={css.problem}>
            <p>{told ? problemWords(told, lang) : t("إتمام الطلب غير متاح هنا بعد.", "Checkout is not available here yet.")}</p>
            <div>
              {told?.code === "signed_out" && <a className={css.main} href="/sign-in?next=%2Fcheckout">{t("تسجيل الدخول", "Sign in")}</a>}
              {told && !["signed_out", "other_account", "empty", "denied"].includes(told.code) && (
                <button type="button" className={css.main} aria-disabled={asking || undefined} onClick={() => { if (!asking) owner === null ? location.reload() : setTries(tries + 1); }}>{t("حاول مرة أخرى", "Try again")}</button>)}
              {told?.code === "other_account" && <button type="button" className={css.main} onClick={() => location.reload()}>{t("حمّل الصفحة من جديد", "Load the page again")}</button>}
              <a className={css.other} href="/basket">{t("العودة إلى السلة", "Back to the basket")}</a>
            </div>
          </div>
        )}</div>
        {!stopped && (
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
                              : offer.shippingMinor ? <bdi dir="ltr">+{price(offer.shippingMinor)}</bdi> : charge(0)}</span>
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
              <section className={css.summary} aria-labelledby="summary-title" aria-busy={asking}>
                <h2 id="summary-title">{t("ملخص الطلب", "Order summary")}</h2>
                <dl aria-live="polite">
                  <div className={css.row}><dt>{t("المجموع الفرعي", "Subtotal")}{pieces !== undefined && ` (${countItems(pieces, lang)})`}</dt>
                    <dd>{sum(review && review.itemsMinor !== null && review.savingsMinor !== null ? review.itemsMinor + review.savingsMinor : null)}</dd></div>
                  {!!review?.savingsMinor && <div className={css.row + " " + css.good}><dt>{t("التوفير", "Savings")}</dt><dd><bdi dir="ltr">-{price(review.savingsMinor)}</bdi></dd></div>}
                  <div className={`${css.row} ${css.good} ${css.ruled}`}><dt>{t("الشحن", "Shipping")}</dt><dd>{review?.shippingMinor == null ? sum(null) : charge(review.shippingMinor)}</dd></div>
                  <div className={`${css.row} ${css.total} ${css.ruled}`}><dt>{t("الإجمالي المقدر", "Estimated total")}</dt><dd>{sum(review?.totalMinor)}</dd></div>
                </dl>
                <button type="button" className={css.confirm} disabled aria-describedby="why-next">{t("المتابعة إلى الدفع", "Continue to payment")}</button>
                <p className={css.note} id="why-next">{why ?? (asking ? t("جارٍ الحساب…", "Working it out…") : t("الإجمالي غير معروف الآن.", "The total is not known just now."))}</p>
                {review?.lines.some(({ availability }) => availability !== "sufficient") && <p className={css.note}><a href="/basket">{t("العودة إلى السلة", "Back to the basket")}</a></p>}
              </section>
            </div>
          </div>
        )}
      </main>
      {editing && owner !== null && <AddressForm owner={owner} lost={lose} key={editing === "new" ? "new" : editing.id} lang={lang} t={t} editing={editing} first={!addresses?.length}
        close={() => setEditing(null)} saved={(book, id) => {
          setAddresses(book);
          change({ address: id });
          setSaid(t("حُفظ العنوان.", "The address is saved."));
          setEditing(null);
        }} refreshed={setAddresses} />}
    </>
  );
}

/** W040. The same form edits an address. */
function AddressForm({ owner, lost, lang, t, editing, first, close, saved, refreshed }: {
  owner: string;
  /** The account of this page is not signed in any more. */
  lost: (code: "other_account") => void;
  lang: Locale; t: Words;
  editing: Address | "new";
  /** The first address is the default one, whatever the switch says. */
  first: boolean;
  close: () => void;
  saved: (book: Address[], id: string) => void;
  /** The book was read again because it had changed elsewhere. */
  refreshed: (book: Address[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState<Draft>(() => editing === "new" ? { ...draftOf(), isDefault: first } : draftOf(editing));
  // Null: it is a new one. After a change elsewhere it is the newest version.
  const [target, setTarget] = useState<Address | null>(editing === "new" ? null : editing);
  // One key for each opened form, so a double click or a repeated request adds one address.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [problem, setProblem] = useState<BookProblem | null>(null);
  const [wrong, setWrong] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const open = useRef(true);
  const id = useId();
  const locked = target ? target.isDefault : first;

  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    openQuestion(dialog.current!);
    open.current = true;
    return () => {
      open.current = false;
      // The second press on "Save" must not choose what lies below.
      changed(true);
      // The form leaves the page while it is open, so the browser does not give the place back by itself.
      setTimeout(() => { if (opener?.isConnected && document.activeElement === document.body) opener.focus(); });
    };
  }, []);
  useEffect(() => { if (Object.keys(wrong).length) form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(); }, [wrong]);

  async function save() {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setProblem(null);
    setWrong({});
    const answer = target ? await editAddress(owner, target, draft) : await addAddress(owner, key, draft);
    if ("addresses" in answer) {
      // Closed meanwhile: it is saved all the same.
      if (open.current) saved(answer.addresses, target?.id ?? key); else refreshed(answer.addresses);
      return;
    }
    // What was typed is this person's too. After "signed out" it stays, because the same person may come back.
    if (answer.problem === "other_account") return lost("other_account");
    if (answer.problem === "stale" || answer.problem === "used" || answer.problem === "missing") {
      const book = await readAddresses(owner);
      if ("addresses" in book) {
        refreshed(book.addresses);
        const now = book.addresses.find(item => item.id === (target?.id ?? key)) ?? null;
        setTarget(now);
        // The default cannot be given up here.
        if (now?.isDefault) setDraft(words => ({ ...words, isDefault: true }));
        if (!now) setKey(crypto.randomUUID());
      }
    }
    working.current = false;
    setBusy(false);
    setProblem(answer.problem);
    setWrong(answer.fields ?? {});
  }

  const set = (name: keyof Draft) => (event: { target: { value: string } }) => {
    const { value } = event.target;
    setDraft(now => ({ ...now, [name]: value }));
  };
  const field = (name: Exclude<keyof Draft, "isDefault">, label: string, control: (props: object) => React.ReactNode, wide = false) => (
    <div className={wide ? css.f + " " + css.wide : css.f}>
      <label htmlFor={id + name}>{label}</label>
      {control({ id: id + name, name, value: draft[name], onChange: set(name), "aria-invalid": !!wrong[name] || undefined, "aria-describedby": wrong[name] ? id + name + "-wrong" : undefined })}
      {wrong[name] && <p className={css.wrong} id={id + name + "-wrong"}>{fieldWords(name, wrong[name], lang)}</p>}
    </div>
  );
  const line = (more: object) => (props: object) => <input type="text" {...props} {...more} />;
  const pick = (options: Record<string, readonly [string, string]>) => (props: object) => (
    <span className={css.pick}>
      <select {...props}>
        <option value="" disabled>{t("اختر", "Choose")}</option>
        {Object.entries(options).map(([value, words]) => <option key={value} value={value}>{t(...words)}</option>)}
      </select>
      <Icon name="down" />
    </span>
  );

  return (
    <dialog ref={dialog} className={css["new-address"]} aria-labelledby={id + "title"} onClose={close}>
      <div className={css["dialog-head"]}>
        <h2 id={id + "title"}>{editing === "new" ? t("إضافة عنوان شحن جديد", "Add a new shipping address") : t("تعديل عنوان الشحن", "Edit the shipping address")}</h2>
        <button type="button" className={css.close} aria-label={t("إغلاق", "Close")} onClick={close}><Icon name="close" /></button>
      </div>
      <form ref={form} noValidate onSubmit={event => { event.preventDefault(); void save(); }}>
        <div className={css.form}>
          {field("country", t("الدولة/المنطقة", "Country/region"), pick({ SA: ["السعودية", "Saudi Arabia"] }), true)}
          {field("firstName", t("الاسم الأول", "First name"), line({ autoComplete: "given-name", maxLength: 100 }))}
          {field("lastName", t("اسم العائلة", "Last name"), line({ autoComplete: "family-name", maxLength: 100 }))}
          {field("city", t("المدينة", "City"), line({ autoComplete: "address-level2", maxLength: 100 }))}
          {field("region", t("المنطقة", "Region"), pick(regions))}
          {field("building", t("رقم المبنى (اختياري)", "Building number (optional)"), line({ maxLength: 40 }))}
          {field("buildingType", t("نوع المبنى", "Building type"), pick(buildingTypes))}
          {field("postalCode", t("الرمز البريدي", "Postal code"), line({ inputMode: "numeric", autoComplete: "postal-code", maxLength: 20 }))}
          {field("phone", t("رقم الهاتف", "Phone number"), props => (
            <span className={css.phone}><bdi className={css.prefix} dir="ltr">+966</bdi><input type="tel" autoComplete="tel-national" maxLength={40} placeholder={t("أدخل رقمك", "Enter your number")} {...props} /></span>
          ))}
          {field("fullAddress", t("العنوان الكامل", "Full address"), props => <textarea autoComplete="street-address" maxLength={500} {...props} />, true)}
        </div>
        <div role="alert">{problem && <p className={css.failed}>{bookWords(problem, lang)}{problem === "signed_out" && <> <a href="/sign-in?next=%2Fcheckout">{t("تسجيل الدخول", "Sign in")}</a></>}</p>}</div>
        <div className={css["dialog-foot"]}>
          <label className={css["switch-row"]}>
            <span className={css.switch}><input type="checkbox" role="switch" checked={draft.isDefault || locked} disabled={locked} aria-describedby={locked ? id + "locked" : undefined}
              onChange={event => { const { checked } = event.target; setDraft(now => ({ ...now, isDefault: checked })); }} /><span className={css.thumb} aria-hidden="true" /></span>
            <span>{t("تعيين كعنوان افتراضي", "Set as default address")}{locked && <small id={id + "locked"}>{target ? t("يبقى الافتراضي حتى تختار عنوانًا آخر.", "It stays the default until you choose another address.") : t("عنوانك الأول هو الافتراضي.", "Your first address is the default one.")}</small>}</span>
          </label>
          <button className={css.save} type="submit" aria-disabled={busy || undefined}>{busy ? t("جارٍ الحفظ…", "Saving…") : t("تأكيد وحفظ", "Confirm and save")}</button>
        </div>
      </form>
    </dialog>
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
  down: ["m6 9 6 6 6-6", 1.5],
  close: ["m5 5 14 14M19 5 5 19", 1.5],
  truck: ["M1.6 3.1h4.6M8.2 3.1h4.5v9M1.6 5.6h3M1.6 8.1h1.2M1.6 10.6v3.9q0 1.6 1.6 1.6h.7M1.6 12.1h11.1M7.1 16.1h5.8M12.7 5.6h2.5q1 0 1.5.9l1.7 3.1v4.9q0 1.6-1.6 1.6h-.7M18.2 11h-2.7V8.2h1.9M3.9 16.1a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0M12.9 16.1a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0", 1.2],
} as const;
function Icon({ name, size = 20 }: { name: keyof typeof icons; size?: number }) {
  const [path, width] = icons[name];
  return <svg viewBox={name === "truck" ? "0 0 20 20" : "0 0 24 24"} width={size} height={size} fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}
