"use client";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronLeft, ChevronRight, Eye, FileText, Search, SquarePlus } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Locale } from "../../lib/catalog";
import { countDays, countUnits, factoryAddress, newRequestAddress, shown } from "../../lib/factories";
import { fileAddress, formAddress, packagingWords, requestAddress, requestsAddress, speedWords } from "../../lib/manufacturing";
import { pageNumbers } from "../../lib/search-results";
import type { Batch, Offer, Side, Specification, SupplierRequest, TimelineLine } from "../../lib/server/manufacturing";
import { day, money } from "../../lib/supplier-orders";
import { batchWords, countOf, eventStep, eventWords, listAddress, lookAgain, makerOf, mayEnd, missingOf, offerWords, readList, requestsTitle, requestTitle, stageWords, stages, stepRefusal, takeStep,
  type ListAddress, type Rows, type Step } from "../../lib/supplier-requests";
import { Said } from "./factories";
import { changed, openForm, openQuestion } from "./question";
import { SupplierNotice } from "./supplier-frame";
import { useList } from "./supplier-list";
import shared from "./products.module.css";
import quotes from "./supplier-quotes.module.css";
import css from "./supplier-requests.module.css";

type Words = readonly [string, string];
const inLang = (lang: Locale) => (ar: string, en: string) => lang === "ar" ? ar : en;

// ---------- the list ----------

export function SupplierRequests({ lang, store, address, list, mayWrite }: { lang: Locale; store: string; address: ListAddress; list: Rows; mayWrite: boolean }) {
  const { items, page, counts } = list, t = inLang(lang);
  const [message, setMessage] = useState<string[]>([]);
  const href = (now: ListAddress, change: Partial<ListAddress>) => listAddress("/supplier/manufacturing", store, now, change);
  const { waiting, chosen, words, setWords, panel, go, type } = useList({ lang, address, list, page, rows: items.map(({ id }) => id).join(), href, read: params => readList(params, stages), say: setMessage });
  const head = [t("رقم الطلب", "Request number"), t("المنتج", "Product"), t("الكمية", "Quantity"), t("المصنع", "Factory"), t("الحالة", "Status"), t("التاريخ", "Date"), t("الإجراءات", "Actions")];
  return (
    <div className={shared.page}>
      <div className={shared.head}>
        <div><h1 tabIndex={-1}>{requestsTitle[lang]}</h1><p>{t("تابع طلباتك لدى المصانع وعروض أسعارها", "Follow your requests to factories and their quotes")}</p></div>
        {mayWrite && <a className={quotes.main} href={newRequestAddress(store)}><SquarePlus size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("طلب تصنيع جديد", "New manufacturing request")}</span></a>}
      </div>
      <Filters lang={lang} label={t("ابحث برقم الطلب أو المنتج", "Search by request number or product")} words={words} type={type} search={() => go({}, true)} stage={chosen.stage} choose={stage => go({ stage })}
        options={stages.map(stage => [stage, `${t(...stageWords[stage])} (${counts[stage] ?? 0})`])} />
      <section ref={panel} className={waiting ? shared.panel + " " + shared.waiting : shared.panel} aria-label={t("قائمة الطلبات", "Request list")} aria-busy={waiting}>
        {items.length ? (
          <table className={shared.list + " " + css.list} role="table" aria-label={requestsTitle[lang]}>
            <thead role="rowgroup"><tr role="row">{head.map(name => <th role="columnheader" scope="col" key={name}>{name}</th>)}</tr></thead>
            <tbody role="rowgroup">{items.map(one => {
              const maker = shown(one.factory?.name, lang), product = shown(one.productType, lang) || t("لم يُكتب بعد", "Not written yet");
              return <tr role="row" key={one.id}>
                <td role="cell" data-l={head[0]}><b><bdi>#{one.number}</bdi></b></td>
                <td role="cell" data-l={head[1]}><span className={shared.cutText} title={product}><bdi>{product}</bdi></span></td>
                <td role="cell" data-l={head[2]}>{one.quantity ? countUnits(one.quantity, lang) : "–"}</td>
                <td role="cell" data-l={head[3]}>{maker ? <span className={shared.cutText} title={maker}><bdi>{maker}</bdi></span> : one.quotes ? t(`عروض بانتظارك: ${one.quotes}`, `Quotes waiting: ${one.quotes}`) : t(`مصانع سُئلت: ${one.asked}`, `Factories asked: ${one.asked}`)}</td>
                <td role="cell" data-l={head[4]}><span className={shared.pill + " " + css.pill} data-tone={one.status}>{t(...stageWords[one.status])}</span></td>
                <td role="cell" data-l={head[5]}>{day(one.sentAt ?? one.createdAt, lang)}</td>
                <td role="cell" data-l={head[6]}><a className={shared.act} aria-label={(one.status === "draft" ? t("متابعة المسودة ", "Go on with draft ") : t("عرض الطلب ", "View request ")) + one.number}
                  href={one.status === "draft" && mayWrite ? formAddress(store, { request: one.id }) : requestAddress(store, one.id)}><Eye size={18} strokeWidth={1.5} aria-hidden="true" /></a></td>
              </tr>; })}</tbody>
          </table>
        ) : address.search || address.stage ? (
          <div className={shared.empty}><p>{t("لا يوجد طلب مطابق. غيّر البحث أو الحالة.", "No request matches. Change the search or the status.")}</p>
            <button type="button" className={css.link} onClick={() => { setWords(""); go({ search: "", stage: "" }); }}>{t("عرض كل الطلبات", "Show all requests")}</button></div>
        ) : <p className={shared.empty}>{t("لا توجد طلبات بعد. اختر مصنعًا واطلب منه تصنيع منتجك.", "No requests yet. Choose a factory and ask it to make your product.")}</p>}
      </section>
      <Pages lang={lang} list={list} to={page => href(address, { page })} go={go} />
      <Said lang={lang} lines={message} close={() => setMessage([])} />
    </div>
  );
}

/** One search and one choice of the state, for the lists of both sides. `children`: what only one of them can choose. */
export function Filters({ lang, label, words, type, search, stage, choose, options, children }: {
  lang: Locale; label: string; words: string; type: (text: string) => void; search: () => void; stage: string; choose: (stage: string) => void; options: [key: string, name: string][]; children?: ReactNode;
}) {
  const t = inLang(lang);
  return (
    <form className={shared.filters} role="search" aria-label={t("البحث والتصفية", "Search and filter")} onSubmit={event => { event.preventDefault(); search(); }}>
      <div className={shared.row}>
        <label className={shared.find}><Search size={20} strokeWidth={1.5} aria-hidden="true" /><input type="search" value={words} maxLength={100} enterKeyHint="search" aria-label={label} placeholder={label} onChange={event => type(event.target.value)} /></label>
        <label className={shared.pick + " " + css.stage}><span>{t("الحالة:", "Status:")}</span>
          <select value={stage} onChange={event => choose(event.target.value)}><option value="">{t("الكل", "All")}</option>{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
          <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></label>
        {children}
      </div>
    </form>
  );
}

/** `Pager` of supplier-list.tsx without its choice of sizes: the server gives 20 rows and takes no other size. */
export function Pages({ lang, list: { items, page, pageSize, total }, to, go }: {
  lang: Locale; list: { items: unknown[]; page: number; pageSize: number; total: number }; to: (page: string) => string; go: (change: { page: string }) => void;
}) {
  const t = inLang(lang), pages = Math.ceil(total / pageSize), first = (page - 1) * pageSize;
  const link = (n: number) => ({ href: to(String(n)), scroll: false, onNavigate: (event: { preventDefault: () => void }) => { event.preventDefault(); go({ page: String(n) }); } });
  const step = (n: number, children: ReactNode) => n < 1 || n > pages ? <a className={shared.step} role="link" aria-disabled="true">{children}</a> : <Link className={shared.step} {...link(n)}>{children}</Link>;
  const [Before, After] = lang === "ar" ? [ChevronRight, ChevronLeft] : [ChevronLeft, ChevronRight];
  return (
    <div className={shared.pager + " " + css.pages}>
      <p role="status">{total ? t(`عرض ${first + 1} إلى ${first + items.length} من ${total} نتيجة`, `Showing ${first + 1} to ${first + items.length} of ${total} results`) : t("0 نتيجة", "0 results")}</p>
      {pages > 1 && <nav aria-label={t("الصفحات", "Pages")}>
        {step(page - 1, <><Before size={16} aria-hidden="true" /><span>{t("السابق", "Previous")}</span></>)}
        {pageNumbers(page, pages).map((n, i) => !n ? <span key={"dots" + i} aria-hidden="true">....</span>
          : <Link key={n} className={shared.num} {...link(n)} aria-current={n === page ? "page" : undefined} aria-label={t("صفحة ", "Page ") + n}>{n}</Link>)}
        {step(page + 1, <><span>{t("التالي", "Next")}</span><After size={16} aria-hidden="true" /></>)}
      </nav>}
    </div>
  );
}

// ---------- the steps of one request, for both sides ----------

/** One step at a time. After a lost answer only the very same one may go out again. */
export function useSteps<T>({ lang, owner, side, store, id, took }: { lang: Locale; owner: string; side: Side; store: string; id: string; took: (now: T) => void }) {
  const [said, setSaid] = useState<{ text: string; code: string } | null>(null), [working, setWorking] = useState("");
  const [open, setOpen] = useState<Step | null>(null), [errors, setErrors] = useState<Record<string, string>>({}), [other, setOther] = useState(false);
  const busy = useRef(false);
  async function run(step: Step): Promise<boolean> {
    if (busy.current) return false;
    busy.current = true;
    setWorking(step.action); setSaid(null); setErrors({});
    const answer = await takeStep<T>(side, owner, store, id, step);
    busy.current = false;
    setWorking("");
    changed();
    if (answer.ok) { setOpen(null); took(answer.value); return true; }
    setOpen(answer.code === "unconfirmed" || open && answer.code === "signed_out" ? step : null);
    if (answer.code === "other_account") { setOther(true); dispatchEvent(new Event("focus")); return false; }
    setErrors(answer.fields);
    setSaid({ text: stepRefusal(answer.code, lang), code: answer.code });
    return false;
  }
  return { said, working, open, errors, setErrors, other, clear: () => { if (!open) setSaid(null); setErrors({}); }, again: () => open ? run(open) : Promise.resolve(false),
    take: (action: string, revision: string, fields: Record<string, unknown> = {}) => open ? Promise.resolve(false) : run({ ...fields, action, revision, key: crypto.randomUUID() }) };
}

export function StepSaid({ lang, steps: { said, open, working }, again, here }: { lang: Locale; steps: Pick<ReturnType<typeof useSteps>, "said" | "open" | "working">; again: () => void; here: string }) {
  const t = inLang(lang);
  return said && <div className={css.said} role="alert"><p>{said.text}</p>
    {open && <button type="button" className={css.link} aria-disabled={!!working || undefined} onClick={again}>{t("أعد المحاولة", "Try again")}</button>}
    {lookAgain(said.code) && <a className={css.link} href={here}>{t("اعرض الطلب كما هو الآن", "Show the request as it is now")}</a>}
    {said.code === "signed_out" && <a className={css.link} target="_blank" href={"/sign-in?next=" + encodeURIComponent(here) + "&ended=1"}>{t("تسجيل الدخول في نافذة جديدة", "Sign in, in a new window")}</a>}</div>;
}

/** A question before a step that cannot be taken back. `good`: nothing is lost by it. */
export function Ask({ lang, title, text, yes, good, working, act, close }: { lang: Locale; title: string; text: string; yes: string; good?: boolean; working: boolean; act: () => void; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (dialog.current && !dialog.current.open) openQuestion(dialog.current); }, []);
  return (
    <dialog ref={dialog} className={shared.ask} aria-labelledby="ask-title" onClose={close}><h2 id="ask-title">{title}</h2><p>{text}</p>
      <button type="button" className={shared.askYes + (good ? " " + css.good : "")} aria-disabled={working || undefined} onClick={act}>{yes}</button>
      <button type="button" className={shared.askNo} data-safe onClick={() => dialog.current?.close()}>{inLang(lang)("رجوع", "Go back")}</button></dialog>
  );
}

/** A small form over the page. */
export function FormBox({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (dialog.current && !dialog.current.open) openForm(dialog.current); }, []);
  return <dialog ref={dialog} className={css.form} aria-labelledby="form-title" onClose={close}><h2 id="form-title">{title}</h2>{children}</dialog>;
}

// ---------- parts both sides show ----------

export function SpecificationCard({ lang, store, specification: s }: { lang: Locale; store: string; specification: Specification }) {
  const t = inLang(lang), files = [...s.picture ? [s.picture] : [], ...s.files ?? []];
  const facts: [string, string | null][] = [[t("فئة المنتج", "Product category"), shown(s.category, lang)], [t("نوع المنتج", "Product type"), shown(s.productType, lang)], [t("رمز المنتج", "SKU"), s.sku],
    [t("الكمية المطلوبة", "Quantity needed"), s.quantity ? countUnits(s.quantity, lang) : null], [t("اللون", "Colour"), shown(s.color, lang)], [t("المقاس", "Size"), s.sizes], [t("الطباعة / التطريز", "Printing / embroidery"), shown(s.print, lang)],
    [t("القماش", "Fabric"), shown(s.fabric, lang)], [t("مدة التسليم", "Delivery time"), s.speed && t(...speedWords[s.speed].name) + " · " + t(...speedWords[s.speed].days)], [t("مطلوب في", "Wanted on"), s.wishedOn && day(s.wishedOn, lang)],
    [t("التغليف", "Packaging"), s.packaging && t(...packagingWords[s.packaging].name)], [t("ملاحظات", "Notes"), s.notes], [t("متطلبات خاصة", "Special requirements"), s.requirements]];
  return (
    <section className={quotes.card}><div className={quotes.cardHead}><h2>{t("المواصفات", "Specifications")}</h2></div><Facts facts={facts} />
      {files.length > 0 && <ul className={css.files} aria-label={t("ملفات الطلب", "Files of the request")}>{files.map((id, n) => <li key={id}><a className={css.link} target="_blank" href={fileAddress(store, id)}><FileText size={18} strokeWidth={1.5} aria-hidden="true" />
        {id === s.picture ? t("صورة المنتج", "Product picture") : t(`ملف ${n + 1}`, `File ${n + 1}`)}</a></li>)}</ul>}</section>
  );
}
export const Facts = ({ facts }: { facts: [string, string | null | undefined][] }) => <dl className={css.facts}>{facts.filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd><bdi>{value}</bdi></dd></div>)}</dl>;

export function History({ lang, lines }: { lang: Locale; lines: TimelineLine[] }) {
  return lines.length > 0 && <section className={quotes.card}><div className={quotes.cardHead}><h2>{inLang(lang)("سجل الطلب", "History")}</h2></div>
    <ol className={css.history}>{lines.map((line, n) => { const step = eventStep(line, lang);
      return <li key={n}><span>{eventWords(line, lang)}{step && <>: <bdi>{step}</bdi></>}</span><time dateTime={line.at}>{day(line.at, lang)}</time></li>; })}</ol></section>;
}

// ---------- one request of the supplier ----------

type Asking = { kind: "accept"; offer: Offer } | { kind: "receive"; batch: Batch } | { kind: "withdraw" | "end" | "delete" };

export function SupplierRequestPage({ lang, owner, store, request: given, rights }: {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string; request: SupplierRequest; rights: { write: boolean; send: boolean; accept: boolean; receive: boolean };
}) {
  const [request, setRequest] = useState(given), [asking, setAsking] = useState<Asking | null>(null), t = inLang(lang), here = requestAddress(store, given.id);
  const steps = useSteps<SupplierRequest | null>({ lang, owner, side: "supplier", store, id: given.id, took(now) {
    if (!now) return location.assign(requestsAddress(store));
    // Somebody who may do a step and not read gets only a short answer.
    if (now.specification) setRequest(now); else location.reload();
  } });
  const maker = makerOf(request.offers), locked = !!steps.open || !!steps.working, Back = lang === "ar" ? ArrowRight : ArrowLeft;
  const ask = (next: Asking) => { if (!locked) { steps.clear(); setAsking(next); } };
  const answer = async (action: string, revision: string, fields?: Record<string, unknown>) => { await steps.take(action, revision, fields); setAsking(null); };
  if (steps.other) return <SupplierNotice lang={lang} kind="other" title={requestTitle} />;
  const kind = asking?.kind, question = (title: Words, text: Words, yes: Words, act: () => void, good = false) =>
    <Ask key={kind} lang={lang} title={t(...title)} text={t(...text)} yes={t(...yes)} good={good} working={!!steps.working} act={act} close={() => setAsking(null)} />;
  return (
    <div className={shared.page}>
      <div className={css.top}><a className={shared.act} href={requestsAddress(store)} aria-label={t("كل الطلبات", "All requests")}><Back size={18} strokeWidth={1.5} aria-hidden="true" /></a>
        <h1>{requestTitle[lang]} <bdi>#{request.number}</bdi></h1><span className={shared.pill + " " + css.pill} data-tone={request.status}>{t(...stageWords[request.status])}</span></div>
      {!asking && <StepSaid lang={lang} steps={steps} again={() => void steps.again()} here={here} />}
      <div className={css.parts}>
        <div className={css.main}>
          {request.offers.map(offer => <OfferCard key={offer.id} lang={lang} store={store} offer={offer}>
            {offer.status === "quoted" && request.status === "sent" && rights.accept && <button type="button" className={quotes.main} aria-disabled={locked || undefined} onClick={() => ask({ kind: "accept", offer })}>{t("قبول العرض", "Accept the quote")}</button>}
            {offer.batches.map(batch => <BatchCard key={batch.id} lang={lang} batch={batch}>
              {batch.status === "handed_over" && rights.receive && <button type="button" className={quotes.main} aria-disabled={locked || undefined} onClick={() => ask({ kind: "receive", batch })}>{t("تم استلام البضاعة", "Goods received")}</button>}</BatchCard>)}
          </OfferCard>)}
          <SpecificationCard lang={lang} store={store} specification={request.specification} />
        </div>
        <div className={css.side}>
          {request.status === "draft" && rights.write && <section className={quotes.card}><a className={quotes.main} href={formAddress(store, { request: request.id })}>{t("متابعة المسودة", "Go on with the draft")}</a>
            <button type="button" className={quotes.line} aria-disabled={locked || undefined} onClick={() => ask({ kind: "delete" })}>{t("حذف المسودة", "Delete the draft")}</button></section>}
          {request.status === "sent" && rights.send && <section className={quotes.card}><button type="button" className={quotes.line} aria-disabled={locked || undefined} onClick={() => ask({ kind: "withdraw" })}>{t("سحب الطلب", "Withdraw the request")}</button></section>}
          {request.status === "accepted" && mayEnd(maker) && rights.receive && <section className={quotes.card}><p className={quotes.hint}>{t("استلمت جزءًا من الكمية. أنهِ الطلب إن لم يصلك الباقي.", "You have received a part. End the request if the rest will not come.")}</p>
            <button type="button" className={quotes.line} aria-disabled={locked || undefined} onClick={() => ask({ kind: "end" })}>{t("إنهاء الطلب", "End the request")}</button></section>}
          <History lang={lang} lines={request.timeline} />
        </div>
      </div>
      {asking?.kind === "accept" && asking.offer.quote && question(["قبول هذا العرض؟", "Accept this quote?"],
        [`${shown(asking.offer.factory.name, "ar")}: ${money(asking.offer.quote.totalMinor, "ar")} مقابل ${countUnits(asking.offer.quote.quantity, "ar")}. يُغلق الطلب لدى المصانع الأخرى.`,
          `${shown(asking.offer.factory.name, "en")}: ${money(asking.offer.quote.totalMinor, "en")} for ${countUnits(asking.offer.quote.quantity, "en")}. The request closes for every other factory.`],
        ["قبول العرض", "Accept the quote"], () => void answer("accept", asking.offer.revision, { offer: asking.offer.id }), true)}
      {kind === "withdraw" && question(["سحب هذا الطلب؟", "Withdraw this request?"], ["يُغلق الطلب لدى كل المصانع، ولا يمكن إرساله من جديد.", "It closes for every factory and cannot be sent again."], ["سحب الطلب", "Withdraw the request"], () => void answer("withdraw", request.revision))}
      {kind === "end" && maker && question(["إنهاء هذا الطلب؟", "End this request?"], ["لن يصنع المصنع الكمية الباقية.", "The factory will not make the rest."], ["إنهاء الطلب", "End the request"], () => void answer("end", maker.revision))}
      {kind === "delete" && question(["حذف هذه المسودة؟", "Delete this draft?"], ["تُحذف مع ملفاتها، ولا يمكن استرجاعها.", "It goes with its files and cannot be brought back."], ["حذف المسودة", "Delete the draft"], () => void answer("delete", request.revision))}
      {asking?.kind === "receive" && <Receive key={asking.batch.id} lang={lang} batch={asking.batch} steps={steps} here={here} close={() => setAsking(null)} />}
    </div>
  );
}

function OfferCard({ lang, store, offer: { factory, status, quote, reason, plannedOn, unplanned }, children }: { lang: Locale; store: string; offer: Offer; children: ReactNode }) {
  const t = inLang(lang);
  return (
    <section className={quotes.card}><div className={quotes.cardHead}><div><h2><a href={factoryAddress(store, factory.id)}><bdi>{shown(factory.name, lang)}</bdi></a></h2><p><bdi>{shown(factory.city, lang)}</bdi> · {t("مدة الإنتاج", "Production time")}: {countDays(factory.leadDays, lang)}</p></div>
      <span className={shared.pill + " " + css.pill} data-tone={status}>{t(...offerWords[status])}</span></div>
      {quote && <Facts facts={[[t("السعر الإجمالي", "Total price"), money(quote.totalMinor, lang)], [t("الكمية", "Quantity"), countUnits(quote.quantity, lang)], [t("تاريخ الجاهزية", "Ready on"), day(quote.readyOn, lang)],
        [t("العرض صالح حتى", "Quote valid until"), status === "quoted" && quote.validUntil ? day(quote.validUntil, lang) : null], [t("الموعد المخطط", "Planned for"), plannedOn && plannedOn !== quote.readyOn ? day(plannedOn, lang) : null],
        [t("لم يُخطط بعد", "Not planned yet"), status !== "completed" && unplanned ? countUnits(unplanned, lang) : null], [t("ملاحظات المصنع", "Notes of the factory"), quote.notes]]} />}
      {reason && <p className={quotes.hint}>{t("السبب: ", "Reason: ")}<bdi>{reason}</bdi></p>}{children}</section>
  );
}

/** One batch as both sides see it. What the other side may not know is not in the answer. */
export function BatchCard({ lang, batch: { number, status, quantity, steps, handed, handedAt, handoverNotes, accepted, damaged, missing, receiptNotes }, children, step }: {
  lang: Locale; batch: Batch; children?: ReactNode; step?: (one: Batch["steps"][number]) => ReactNode;
}) {
  const t = inLang(lang), units = (count: number | null) => count === null ? null : countUnits(count, lang);
  return (
    <section className={css.batch} aria-label={t(`الدفعة ${number}`, `Batch ${number}`)}><div className={quotes.cardHead}><h3>{t(`الدفعة ${number}`, `Batch ${number}`)} · {countUnits(quantity, lang)}</h3><span className={shared.pill + " " + css.pill} data-tone={status}>{t(...batchWords[status])}</span></div>
      <ol className={css.steps}>{steps.map(one => <li key={one.number} data-state={one.finishedAt ? "past" : one.startedAt ? "now" : undefined}><div><b><bdi>{shown(one.name, lang)}</bdi></b>
        <span>{day(one.startsOn, lang)} – {day(one.endsOn, lang)}{one.line && <> · <bdi>{one.line}</bdi></>}</span></div><span>{one.finishedAt ? t("انتهت", "Finished") : one.startedAt ? t("جارية", "Under way") : t("لم تبدأ", "Not started")}</span>{step?.(one)}</li>)}</ol>
      {handed !== null && <Facts facts={[[t("سُلّم", "Handed over"), units(handed) + (handedAt ? " · " + day(handedAt, lang) : "")], [t("ملاحظات التسليم", "Handover notes"), handoverNotes], [t("مقبول", "Accepted"), units(accepted)],
        [t("تالف", "Damaged"), damaged ? units(damaged) : null], [t("ناقص", "Missing"), missing ? units(missing) : null], [t("ملاحظات الاستلام", "Receipt notes"), receiptNotes]]} />}{children}</section>
  );
}

function Receive({ lang, batch, steps, here, close }: { lang: Locale; batch: Batch; steps: ReturnType<typeof useSteps<SupplierRequest | null>>; here: string; close: () => void }) {
  const handed = batch.handed ?? 0, t = inLang(lang);
  const [form, setForm] = useState({ accepted: String(handed), damaged: "0", notes: "" }), [wrong, setWrong] = useState(false);
  const accepted = countOf(form.accepted), damaged = countOf(form.damaged), missing = missingOf(handed, accepted, damaged), locked = !!steps.open || !!steps.working;
  const edit = (change: Partial<typeof form>) => { setForm(now => ({ ...now, ...change })); setWrong(false); steps.clear(); };
  async function save() {
    if (missing === null) return setWrong(true);
    if (await steps.take("receive", batch.revision, { batch: batch.id, accepted, damaged, ...(form.notes.trim() && { notes: form.notes.trim() }) })) close();
  }
  const box = (name: "accepted" | "damaged", label: string) => <div><label htmlFor={name}>{label}</label><span className={quotes.box}><input id={name} inputMode="numeric" autoComplete="off" maxLength={10} value={form[name]} disabled={locked}
    aria-invalid={wrong || !!steps.errors[name] || undefined} aria-describedby="receive-sum" onChange={event => edit({ [name]: event.target.value })} /><span className={quotes.unit}>{t("قطعة", "pieces")}</span></span></div>;
  return (
    <FormBox title={t("ماذا استلمت؟", "What did you receive?")} close={close}>
      <p className={quotes.hint}>{t(`سلّم المصنع ${countUnits(handed, "ar")}. لا يمكن تغيير هذه الأرقام بعد حفظها.`, `The factory handed over ${countUnits(handed, "en")}. These numbers cannot be changed after saving.`)}</p>
      <div className={quotes.terms}>{box("accepted", t("سليم", "In good order"))}{box("damaged", t("تالف", "Damaged"))}
        <div className={quotes.wide}><label htmlFor="receive-notes">{t("ملاحظات (اختياري)", "Notes (optional)")}</label><textarea id="receive-notes" rows={3} maxLength={2000} value={form.notes} disabled={locked} onChange={event => edit({ notes: event.target.value })} /></div></div>
      <p id="receive-sum" className={missing === null ? quotes.error : quotes.hint} role="status">{missing === null ? t(`اكتب أرقامًا مجموعها ${handed} على الأكثر.`, `Enter numbers that add up to ${handed} at most.`) : t(`ناقص: ${countUnits(missing, "ar")}`, `Missing: ${countUnits(missing, "en")}`)}</p>
      <StepSaid lang={lang} steps={steps} again={() => void steps.again().then(done => done && close())} here={here} />
      <div className={quotes.buttons}><button type="button" className={quotes.second} data-safe onClick={close}>{t("رجوع", "Go back")}</button>
        <button type="button" className={quotes.main} aria-disabled={locked || undefined} onClick={() => void save()}>{steps.working ? t("جارٍ الحفظ…", "Saving…") : t("تأكيد الاستلام", "Confirm receipt")}</button></div>
    </FormBox>
  );
}
