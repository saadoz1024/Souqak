"use client";
import { GitCompareArrows, MapPin, MessageCircle, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { amountLines, chatAddress, compareAddress, enquiryWords, figure, gapWords, homeAddress, interests, interestWords, nameOf, periods, periodWords, readStoresAddress, reasonWords,
  refusalWords, refused, runs, sendEnquiry, shortDay, shortMoney, storeAddress, storesAddress, type Interest, type Kind, type Period, type Refusal } from "../../lib/investor";
import type { Enquiry, Measure, StoreView } from "../../lib/server/investor";
import { day } from "../../lib/supplier-orders";
import { InvestorNotice } from "./investor-frame";
import { Fact, Favourite } from "./investor-stores";
import { openForm } from "./question";
import css from "./investor-store.module.css";
import shared from "./products.module.css";

/** I005: one store that agreed to show investors its figures. */
export function InvestorStore({ lang, account, store, view, days, canCompare, canWatch, canWrite }: {
  lang: Locale; account: string; store: string; view: StoreView; days: Period; canCompare: boolean; canWatch: boolean;
  /** The right to write to a store, and the messages are open. */
  canWrite: boolean;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const name = nameOf(view.name, lang), [said, say] = useState<string[]>([]), [other, setOther] = useState(false);
  const [writing, setWriting] = useState(false), [sent, setSent] = useState<Enquiry | null>(null), answer = useRef<HTMLHeadingElement>(null);
  // Kept here, so that closing the window loses nothing that was written.
  const [draft, setDraft] = useState<Draft>(empty);
  useEffect(() => { if (sent) answer.current?.focus(); }, [sent]);
  if (other) return <InvestorNotice lang={lang} kind="other" title={view.name} />;
  const cell = (measure: Measure, kind: Kind) => <Figure lang={lang} measure={measure} kind={kind} />;

  return (
    <div className={shared.page + " " + css.touch}>
      <nav className={css.way} aria-label={t("مسار الصفحة", "Breadcrumb")}><ol>
        <li><a href={homeAddress(store)}>{t("الرئيسية", "Home")}</a></li>
        <li><a href={storesAddress(store, readStoresAddress(new URLSearchParams()))}>{t("استكشف المتاجر", "Explore stores")}</a></li>
        <li aria-current="page"><bdi>{name}</bdi></li></ol></nav>
      <section className={css.head}>
        <div className={css.who}><h1><bdi>{name}</bdi></h1>{view.city && <p><MapPin size={16} strokeWidth={1.5} aria-hidden="true" /><bdi>{view.city}</bdi></p>}</div>
        {canWatch && <Favourite {...{ lang, account, store, name, say }} target={view.store} watched={view.watched} gone={() => setOther(true)} />}
        <div className={css.acts}>
          {canCompare && <a className={css.main} href={compareAddress(store, [view.store], days)}><GitCompareArrows size={20} strokeWidth={1.5} aria-hidden="true" />{t("قارن بمتجر آخر", "Compare with a store")}</a>}
          {canWrite && <button type="button" className={css.soft} onClick={() => setWriting(true)}><MessageCircle size={20} strokeWidth={1.5} aria-hidden="true" />{t("مراسلة صاحب المتجر", "Message the owner")}</button>}
        </div>
      </section>
      <div role="alert" className={css.said}>{said.map(line => <p key={line}>{line}</p>)}</div>
      {sent && <section className={css.card} aria-labelledby="sent-title">
        <h2 id="sent-title" ref={answer} tabIndex={-1}>{t("وصلت رسالتك إلى صاحب المتجر", "Your message reached the owner")}</h2>
        <p className={css.letter} dir="auto">{sent.message}</p>
        <p>{t("الحالة: ", "State: ")}{enquiryWords(sent.state, lang)} · <a href={chatAddress(store, sent.chat)}>{t("افتح المحادثة", "Open the chat")}</a></p>
      </section>}
      <nav className={css.periods} aria-label={t("الفترة", "Period")}>
        {periods.map(one => <a key={one} href={storeAddress(store, view.store, one)} aria-current={one === days ? "true" : undefined}>{periodWords(one, lang)}</a>)}
        <p>{t(`أسابيع كاملة من ${day(view.from, lang)} إلى ${day(view.to, lang)}`, `Whole weeks from ${day(view.from, lang)} to ${day(view.to, lang)}`)}</p>
      </nav>
      <section className={css.card} aria-label={t("أرقام المتجر", "Store figures")}><dl className={css.facts}>
        <Fact lang={lang} name={t("الإيرادات", "Revenue")} measure={view.salesMinor} kind="money" />
        <Fact lang={lang} name={t("معدل النمو", "Growth rate")} measure={view.salesGrowthPercent} kind="growth" />
        <Fact lang={lang} name={t("متوسط قيمة الطلب", "Average order value")} measure={view.averageOrderMinor} kind="money" />
        <Fact lang={lang} name={t("معدل الإرجاع", "Return rate")} measure={view.returnPercent} kind="rate" />
        <Fact lang={lang} name={t("عدد الطلبات", "Orders")} measure={view.orders} kind="count" />
        <Fact lang={lang} name={t("عدد العملاء الجدد", "New customers")} measure={view.newCustomers} kind="count" />
        <Fact lang={lang} name={t("معدل إعادة الشراء", "Repurchase rate")} measure={view.repurchasePercent} kind="rate" />
      </dl></section>
      <section className={css.card} aria-labelledby="weeks-title"><h2 id="weeks-title">{t("الإيرادات أسبوعاً بأسبوع", "Revenue by week")}</h2>
        <WeeksChart lang={lang} stores={[{ id: view.store, name, weeks: view.weeks }]} />
        <div className={css.wide} tabIndex={0} role="group" aria-labelledby="weeks-title"><table>
          <thead><tr>{[t("الأسبوع", "Week"), t("الإيرادات", "Revenue"), t("نمو المبيعات", "Sales growth"), t("الطلبات", "Orders")].map(head => <th key={head} scope="col">{head}</th>)}</tr></thead>
          <tbody>{view.weeks.map(week => <tr key={week.from}><th scope="row">{t(`من ${day(week.from, lang)}`, `From ${day(week.from, lang)}`)}</th>
            <td>{cell(week.salesMinor, "money")}</td><td>{cell(week.salesGrowthPercent, "growth")}</td><td>{cell(week.orders, "count")}</td></tr>)}</tbody></table></div>
      </section>
      <section className={css.card} aria-labelledby="best-title"><h2 id="best-title">{t("أفضل المنتجات مبيعاً", "Best selling products")}</h2>
        {!view.products.value ? <p className={css.why}>{reasonWords(view.products.reason, lang)}</p> : !view.products.value.length ? <p>{t("لا يوجد منتج بعدد كافٍ من الطلبات في هذه الفترة.", "No product had enough orders in this period.")}</p>
          : <div className={css.wide} tabIndex={0} role="group" aria-labelledby="best-title"><table>
            <thead><tr>{[t("المنتج", "Product"), t("نمو المبيعات", "Sales growth"), t("الإيرادات", "Revenue"), t("المباع", "Sold")].map(head => <th key={head} scope="col">{head}</th>)}</tr></thead>
            <tbody>{view.products.value.map(product => <tr key={product.productId}><th scope="row"><bdi>{nameOf({ ar: product.nameAr, en: product.nameEn }, lang)}</bdi></th>
              <td>{cell(product.salesGrowthPercent, "growth")}</td><td>{cell(product.totalMinor, "money")}</td><td>{cell(product.sold, "count")}</td></tr>)}</tbody></table></div>}
      </section>
      {writing && <LetterWindow {...{ lang, account, store, name, draft, setDraft }} target={view.store} close={() => setWriting(false)} gone={() => setOther(true)}
        done={found => { setDraft(empty()); setWriting(false); setSent(found); }} />}
    </div>
  );
}

/** A figure in a table or beside a name, or in plain words why there is none. */
export function Figure({ lang, measure, kind }: { lang: Locale; measure: Measure; kind: Kind }) {
  const value = figure(measure, kind, lang);
  return value === null ? <span className={css.why}>{reasonWords(measure.reason, lang)}</span> : <bdi dir={kind === "money" ? undefined : "ltr"}>{value}</bdi>;
}

/** What stands for a store in the chart and beside its name. The shape tells it apart without the colour. */
export const Mark = ({ place }: { place: number }) => <i className={css.tone + " " + css.mark} data-place={place} aria-hidden="true" />;

export type ChartStore = { id: string; name: string; weeks: StoreView["weeks"] };
/** The revenue of one to four stores, week by week, from left to right in both languages as drawn. A week without a figure breaks the line, and
 * the words below say why. `table`: with the same figures as a table, for a page that has none of its own. */
export function WeeksChart({ lang, stores, table = false }: { lang: Locale; stores: ChartStore[]; table?: boolean }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const weeks = stores[0]!.weeks, last = weeks.length - 1, [chosen, choose] = useState(last), at = Math.min(chosen, last);
  const amounts = stores.map(store => store.weeks.map(week => week.salesMinor.value));
  const gaps = stores.map(store => ({ ...store, words: gapWords(store.weeks, lang) })).filter(({ words }) => words);
  const why = gaps.length > 0 && <ul className={css.gaps}>{gaps.map(({ id, name, words }) => <li key={id}>{stores.length > 1 && <><bdi>{name}</bdi>: </>}{words}</li>)}</ul>;
  const known = amounts.flat().filter(amount => amount !== null);
  if (!known.length) return why;
  if (!last) return <p className={css.gaps}>{t("تُحسب الأرقام بأسابيع كاملة، والأسبوع الواحد رقم واحد لا يُرسم خطاً. اختر 30 أو 90 يوماً لترى الرسم.",
    "Figures are counted in whole weeks, and a single week is one figure and no line. Choose 30 or 90 days to see the chart.")}</p>;

  const lines = amountLines(Math.max(...known)), top = lines.at(-1)!, across = (week: number) => week / last * 100, up = (amount: number) => amount / top * 100;
  const weekWords = (week: number) => t("الأسبوع من ", "Week from ") + day(weeks[week]!.from, lang);
  const said = (store: ChartStore, week: number) => figure(store.weeks[week]!.salesMinor, "money", lang) ?? reasonWords(store.weeks[week]!.salesMinor.reason, lang);
  const point = (event: React.PointerEvent<HTMLElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    choose(Math.max(0, Math.min(last, Math.round((event.clientX - left) / width * last))));
  };
  return (
    <div className={css.chart}>
      <div><p className={css.week}>{weekWords(at)}</p>
        <ul className={css.names}>{stores.map((store, i) => <li key={store.id}>{stores.length > 1 && <><Mark place={i} /><bdi>{store.name}</bdi></>}
          <b><Figure lang={lang} measure={store.weeks[at]!.salesMinor} kind="money" /></b></li>)}</ul></div>
      <div dir="ltr">
        <div className={css.field} aria-hidden="true" onPointerMove={point} onPointerDown={point}>
          {lines.map(amount => <span key={amount} className={css.line} style={{ bottom: up(amount) + "%" }}><small>{shortMoney(amount)}</small></span>)}
          <span className={css.now} style={{ left: across(at) + "%" }} />
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">{amounts.map((one, i) => runs(one).map(run => <polyline key={i + " " + run[0]} className={css.tone} data-place={i}
            points={run.map(week => across(week) + "," + (100 - up(one[week]!))).join(" ")} vectorEffect="non-scaling-stroke" />))}</svg>
          {amounts.map((one, i) => one.map((amount, week) => amount !== null && <span key={i + " " + week} className={css.dot} data-now={week === at || undefined}
            style={{ left: across(week) + "%", bottom: up(amount) + "%" }}><Mark place={i} /></span>))}
        </div>
        {/* Of 13 weeks every fourth has its day below, or they would not fit on a phone. */}
        <div className={css.days} aria-hidden="true">{weeks.map((week, i) => i % (last > 6 ? 4 : 1) === 0 && <small key={week.from} dir="auto"
          style={{ left: across(i) + "%", translate: -across(i) + "%" }}>{shortDay(week.from, lang)}</small>)}</div>
        <input type="range" className={css.slide} min={0} max={last} value={at} onChange={event => choose(Number(event.target.value))} aria-label={t("اختر أسبوعاً في الرسم", "Choose a week in the chart")}
          aria-valuetext={weekWords(at) + ": " + stores.map(store => (stores.length > 1 ? store.name + " " : "") + said(store, at)).join(t("، ", ", "))} />
      </div>
      {why}
      {table && <details className={css.figures}><summary>{t("الأرقام نفسها في جدول", "The same figures as a table")}</summary>
        <div className={css.wide} tabIndex={0} role="group" aria-label={t("الإيرادات أسبوعاً بأسبوع", "Revenue by week")}><table>
          <thead><tr><th scope="col">{t("الأسبوع", "Week")}</th>{stores.map(({ id, name }) => <th key={id} scope="col"><bdi>{name}</bdi></th>)}</tr></thead>
          <tbody>{weeks.map((week, i) => <tr key={week.from}><th scope="row">{t("من ", "From ") + day(week.from, lang)}</th>
            {stores.map(store => <td key={store.id}><Figure lang={lang} measure={store.weeks[i]!.salesMinor} kind="money" /></td>)}</tr>)}</tbody></table></div></details>}
    </div>
  );
}

/** `lost`: it was sent and no answer came. The same words go again under the same key, so they cannot be changed until then. */
type Draft = { key: string; interest: Interest | ""; amount: string; goal: string; message: string; lost: boolean };
const empty = (): Draft => ({ key: "", interest: "", amount: "", goal: "", message: "", lost: false });

function LetterWindow({ lang, account, store, target, name, draft, setDraft, close, gone, done }: {
  lang: Locale; account: string; store: string; target: string; name: string; draft: Draft; setDraft: (draft: Draft) => void;
  close: () => void; gone: () => void; done: (found: Enquiry) => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, id = useId();
  const dialog = useRef<HTMLDialogElement>(null), form = useRef<HTMLFormElement>(null), working = useRef(false);
  const [busy, setBusy] = useState(false), [asked, setAsked] = useState(0), [problem, setProblem] = useState<Refusal | null>(null);
  useEffect(() => { if (!dialog.current!.open) openForm(dialog.current!); }, []);
  const wanting = { interest: !draft.interest, amount: !draft.amount.trim(), goal: !draft.goal.trim(), message: !draft.message.trim() };
  useEffect(() => { if (asked) form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(); }, [asked]);

  async function send() {
    if (working.current) return;
    setProblem(null);
    if (Object.values(wanting).some(Boolean)) return setAsked(asked + 1);
    working.current = true;
    setBusy(true);
    const { lost, interest, ...words } = draft, key = draft.key || crypto.randomUUID();
    const found = await sendEnquiry(account, store, { ...words, key, store: target, interest: interest as Interest, amount: words.amount.trim(), goal: words.goal.trim(), message: words.message.trim() });
    working.current = false;
    setBusy(false);
    if (!refused(found)) return done(found);
    if (found === "other_account") return gone();
    // After a clear no nothing was saved, and the next attempt may say something else.
    setDraft({ ...draft, key: found === "unconfirmed" ? key : "", lost: found === "unconfirmed" });
    setProblem(found);
  }

  const line = (field: "amount" | "goal" | "message", label: string, most: number, wide = false) => {
    const bad = asked > 0 && wanting[field];
    const props = { id: id + field, value: draft[field], maxLength: most, readOnly: draft.lost, "aria-invalid": bad || undefined, "aria-describedby": bad ? id + field + "-bad" : undefined,
      onChange: (event: { target: { value: string } }) => setDraft({ ...draft, [field]: event.target.value }) };
    return <div className={css.field}><label htmlFor={id + field}>{label}</label>{wide ? <textarea rows={5} {...props} /> : <input type="text" {...props} />}
      {bad && <p id={id + field + "-bad"} className={css.bad}>{t("اكتب هذا أولاً.", "Fill this in first.")}</p>}</div>;
  };
  return (
    <dialog ref={dialog} className={css.window} aria-labelledby={id + "title"} onClose={close}>
      <div className={css.top}><h2 id={id + "title"}>{t("رسالة إلى ", "Message to ")}<bdi>{name}</bdi></h2>
        <button type="button" className={css.x} aria-label={t("إغلاق", "Close")} onClick={() => dialog.current?.close()}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button></div>
      <form ref={form} noValidate onSubmit={event => { event.preventDefault(); void send(); }}>
        <fieldset className={css.kinds} aria-describedby={asked && wanting.interest ? id + "kind-bad" : undefined}><legend>{t("نوع الاهتمام", "Kind of interest")}</legend>
          {interests.map((one, i) => <label key={one}><input type="radio" name="interest" value={one} checked={draft.interest === one} disabled={draft.lost}
            aria-invalid={(asked > 0 && wanting.interest && !i) || undefined} onChange={() => setDraft({ ...draft, interest: one })} /><span>{interestWords(one, lang)}</span></label>)}
          {asked > 0 && wanting.interest && <p id={id + "kind-bad"} className={css.bad}>{t("اختر نوعاً أولاً.", "Choose one first.")}</p>}</fieldset>
        {line("amount", t("مبلغ الاستثمار", "Amount to invest"), 100)}
        {line("goal", t("هدف الاستثمار", "Goal of the investment"), 300)}
        {line("message", t("اكتب رسالتك", "Write your message"), 2000, true)}
        <p className={css.note}>{t("يقرأ صاحب المتجر اسم حسابك ورسالتك. لا يُدفع شيء من هنا.", "The owner reads the name of your account and your message. Nothing is paid here.")}</p>
        <div role="alert">{problem && <p className={css.bad}>{refusalWords(problem, lang)}{problem === "signed_out" && <> <a href={"/sign-in?next=" + encodeURIComponent(storeAddress(store, target))}>{t("تسجيل الدخول", "Sign in")}</a></>}</p>}</div>
        <button type="submit" className={css.main} aria-disabled={busy || undefined}>{busy ? t("جارٍ الإرسال…", "Sending…") : draft.lost ? t("إعادة المحاولة", "Try again") : t("إرسال", "Send")}</button>
      </form>
    </dialog>
  );
}
