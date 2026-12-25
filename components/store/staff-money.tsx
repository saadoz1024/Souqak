"use client";
import { FlaskConical } from "lucide-react";
import { useState } from "react";
import type { Locale } from "../../lib/catalog";
import { price } from "../../lib/price";
import { say, waited } from "../../lib/staff-applications";
import { amountIn, closeWithdrawal, differenceWords, endedOrderWords, inWords, lateStates, lateStateWords, methodWords, moneyAddress, moneyParts, moneyPartWords, mostHow, mostOfOneProblem, paidElsewhere, paymentStep, paymentTroubleName, paymentTroubleText, requestStates, requestStateWords, returnLate, solvePayment, troublesCut,
  type LatePage, type LatePayment, type LateState, type LedgerCheck, type MoneyPart, type PaymentStep, type PaymentTrouble, type RequestPage, type RequestState, type TroublePage, type Withdrawal } from "../../lib/staff-pages";
import { changed } from "./question";
import { When } from "./staff-applications";
import css from "./staff-applications.module.css";
import { Facts, Nothing, Pages, Problem, ReasonField, Said, Tabs, useWork, Window, type Work } from "./staff-parts";
import own from "./staff-parts.module.css";
import look from "./staff-money.module.css";

const Money = ({ minor }: { minor: number }) => <bdi>{price(minor)}</bdi>;
const Code = ({ children }: { children: string }) => <bdi dir="ltr">{children}</bdi>;

export const MoneyTabs = ({ lang, part }: { lang: Locale; part: MoneyPart }) =>
  <Tabs label={say(lang)("قوائم المال", "Money lists")} tabs={moneyParts.map(one => ({ href: moneyAddress(one), words: inWords(moneyPartWords[one], lang), now: one === part }))} />;

/** Nobody may take these amounts for money that moved. */
function Simulated({ lang, shown }: { lang: Locale; shown: boolean }) {
  return shown && <p className={look.simulated}><FlaskConical size={20} strokeWidth={1.5} aria-hidden="true" />{say(lang)("لا يوجد بنك ولا شركة دفع متصلة بعد. هذه المبالغ تجريبية، وما تسجّله هنا لا يحوّل أي مال.", "No bank and no payment company is connected yet. These amounts are simulated, and what you record here moves no money.")}</p>;
}
const ReadOnly = ({ lang, may }: { lang: Locale; may: boolean }) => !may && <p className={own.help + " " + look.line}>{say(lang)("لديك صلاحية القراءة فقط. التسجيل هنا يحتاج صلاحية أخرى.", "You may only read. Recording something here needs another right.")}</p>;
const PageGone = ({ lang, first }: { lang: Locale; first: string }) =>
  <Nothing title={say(lang)("لم يبقَ شيء في هذه الصفحة", "Nothing is left on this page")}><a className={css.second} href={first}>{say(lang)("الصفحة الأولى", "The first page")}</a></Nothing>;

/** What stores want to have paid out, the longest waiting first. */
export function Requests({ lang, state, found, account, mayClose, now }: { lang: Locale; state: RequestState; found: RequestPage; account: string; mayClose: boolean; now: string }) {
  const t = say(lang), work = useWork(), here = moneyAddress("requests", state, found.page), open = state === "in_transfer";
  const [closing, setClosing] = useState<Withdrawal | null>(null);
  const names = { store: t("المتجر والحساب", "Store and account"), amount: t("المبلغ", "Amount"), asked: t("تاريخ الطلب", "Requested"), end: open ? mayClose ? t("الإجراء", "Action") : t("الحالة", "State") : t("تاريخ الإغلاق", "Closed") };
  const nothing: Record<RequestState, [string, string]> = {
    in_transfer: [t("لا يوجد طلب سحب مفتوح", "No withdrawal request is open"), t("عندما يطلب متجر سحب رصيده يظهر الطلب هنا.", "When a store asks for its balance, the request appears here.")],
    paid: [t("لم يُدفع أي طلب سحب بعد", "No withdrawal has been paid yet"), t("الطلبات التي وصل مبلغها تظهر هنا.", "Requests whose money arrived appear here.")],
    cancelled: [t("لم يُلغَ أي طلب سحب", "No withdrawal was cancelled"), t("الطلبات الملغاة تظهر هنا.", "Cancelled requests appear here.")],
  };
  return (
    <>
      <Tabs small label={t("حالة الطلب", "State of the request")} tabs={requestStates.map(one => ({ href: moneyAddress("requests", one), words: inWords(requestStateWords[one], lang), now: one === state }))} />
      <Simulated lang={lang} shown={found.simulated} />
      {open && found.withdrawals.length > 0 && <ReadOnly lang={lang} may={mayClose} />}
      <div className={look.said}><Said work={work} /></div>
      {!found.withdrawals.length ? found.total ? <PageGone lang={lang} first={moneyAddress("requests", state)} /> : <Nothing title={nothing[state][0]} text={nothing[state][1]} /> : (
        <div className={css.rows}>
          <div className={css.row + " " + css.names} aria-hidden="true"><span>{names.store}</span><span>{names.amount}</span><span>{names.asked}</span><span>{names.end}</span></div>
          <ul>
            {found.withdrawals.map(one => (
              <li className={css.row} key={one.id}>
                <span className={css.store}><span className={own.names}>{one.merchantId && <Code>{one.merchantId}</Code>}<span className={own.sub}><bdi>{one.bankName}</bdi> <Code>{"•••• " + one.lastFour}</Code></span></span></span>
                <span><small>{names.amount}</small><Money minor={one.receiveMinor} />{one.feeMinor > 0 && <span className={own.sub}>{t("بعد رسوم ", "After a fee of ")}<Money minor={one.feeMinor} /></span>}</span>
                <span><small>{names.asked}</small><When at={one.requestedAt} lang={lang} />{open && <span className={own.sub}>{waited(one.requestedAt, now, lang)}</span>}</span>
                {open && mayClose ? <span className={css.act}><button type="button" className={css.open} aria-disabled={work.blocked || undefined} aria-label={t("إغلاق طلب السحب: ", "Close the withdrawal: ") + (one.merchantId ?? one.bankName)} onClick={() => { if (!work.blocked) { work.forget(); setClosing(one); } }}>{t("إغلاق الطلب", "Close request")}</button></span>
                  : <span><small>{names.end}</small>{one.closedAt ? <When at={one.closedAt} lang={lang} /> : inWords(requestStateWords[one.state], lang)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Pages lang={lang} page={found.page} size={found.size} total={found.total} to={n => moneyAddress("requests", state, n)} />
      {closing && <CloseWindow key={closing.id} lang={lang} request={closing} account={account} work={work} here={here} closed={() => setClosing(null)} />}
    </>
  );
}

/** Both ends are final, so each one is asked once more, in the same window as the facts. */
function CloseWindow({ lang, request, account, work, here, closed }: { lang: Locale; request: Withdrawal; account: string; work: ReturnType<typeof useWork>; here: string; closed: () => void }) {
  const t = say(lang), [end, setEnd] = useState<"paid" | "cancelled" | null>(null);
  const step = (to: "paid" | "cancelled" | null) => { changed(); setEnd(to); work.forget(); };
  async function send(state: "paid" | "cancelled", close: () => void) {
    if (await work.work("request", () => closeWithdrawal(account, request, state),
      () => state === "paid" ? t("سُجّل أن المبلغ وصل إلى المتجر.", "It is recorded that the store has the money.") : t("أُلغي الطلب، وعاد المبلغ إلى رصيد المتجر.", "The request was cancelled, and the amount is back in the store's balance."))) close();
  }
  return (
    <Window lang={lang} form closed={closed} title={t("إغلاق طلب السحب", "Close this withdrawal request")}>
      {close => <>
        <Facts list={[
          [t("المبلغ الذي يصل", "Amount that arrives"), <Money key="v" minor={request.receiveMinor} />], [t("المبلغ المطلوب", "Amount asked for"), <Money key="v" minor={request.amountMinor} />], [t("الرسوم", "Fee"), <Money key="v" minor={request.feeMinor} />],
          [t("اسم الحساب", "Account name"), <bdi key="v">{request.label}</bdi>], [t("البنك", "Bank"), <bdi key="v">{request.bankName}</bdi>], [t("آخر أربعة أرقام", "Last four digits"), <Code key="v">{request.lastFour}</Code>],
          ...(request.merchantId ? [[t("رمز المتجر", "Store code"), <Code key="v">{request.merchantId}</Code>] as [string, React.ReactNode]] : []), [t("تاريخ الطلب", "Requested"), <When key="v" at={request.requestedAt} lang={lang} />],
        ]} />
        {end && <p className={look.ask} role="status">{end === "paid" ? t("سجّل هذا فقط إذا وصل المبلغ إلى هذا الحساب. لا يمكن التراجع.", "Record this only if the money reached this account. It cannot be undone.")
          : <>{t("يعود المبلغ كاملًا إلى رصيد المتجر، ولا يمكن التراجع: ", "The whole amount goes back to the store's balance, and this cannot be undone: ")}<Money minor={request.amountMinor} /></>}</p>}
        <Problem lang={lang} work={work} at="request" here={here} />
        <div className={own.buttons}>
          {end ? <>
            <button type="button" className={css.main + (end === "cancelled" ? " " + css.delete : "")} aria-disabled={work.blocked || undefined} onClick={() => send(end, close)}>{work.busy ? t("جارٍ الحفظ…", "Saving…") : end === "paid" ? t("نعم، وصل المبلغ", "Yes, it arrived") : t("نعم، ألغِ الطلب", "Yes, cancel it")}</button>
            <button type="button" className={css.second + " " + css.quiet} disabled={!!work.busy} onClick={() => step(null)}>{t("رجوع", "Back")}</button>
          </> : <>
            <button type="button" className={css.main} onClick={() => step("paid")}>{t("وصل المبلغ", "The money arrived")}</button>
            <button type="button" className={css.second + " " + css.bad} onClick={() => step("cancelled")}>{t("إلغاء الطلب", "Cancel the request")}</button>
          </>}
        </div>
      </>}
    </Window>
  );
}

/** Payments that came after their order was over. The goods are not sold, so the buyer gets the money back. */
export function LatePayments({ lang, state, found, account, mayRecord, now }: { lang: Locale; state: LateState; found: LatePage; account: string; mayRecord: boolean; now: string }) {
  const t = say(lang), work = useWork(), here = moneyAddress("late", state, found.page), open = state === "to_return";
  const [asking, setAsking] = useState<LatePayment | null>(null);
  const names = { order: t("الطلب", "Order"), amount: t("المبلغ", "Amount"), came: t("تاريخ الوصول", "Received"), end: open ? mayRecord ? t("الإجراء", "Action") : t("الحالة", "State") : t("تاريخ الإعادة", "Given back") };
  return (
    <>
      <Tabs small label={t("حالة الدفعة", "State of the payment")} tabs={lateStates.map(one => ({ href: moneyAddress("late", one), words: inWords(lateStateWords[one], lang), now: one === state }))} />
      <Simulated lang={lang} shown={found.simulated} />
      {open && found.payments.length > 0 && <ReadOnly lang={lang} may={mayRecord} />}
      <div className={look.said}><Said work={work} /><Problem lang={lang} work={work} at="late" here={here} /></div>
      {!found.payments.length ? found.total ? <PageGone lang={lang} first={moneyAddress("late", state)} />
        : open ? <Nothing title={t("لا يوجد مبلغ يجب إعادته", "No payment has to be given back")} text={t("إذا وصلت دفعة بعد انتهاء طلبها تظهر هنا، ليعود المبلغ إلى المشتري.", "When a payment comes after its order is over, it appears here so that the buyer gets it back.")} />
          : <Nothing title={t("لم يُعَد أي مبلغ بعد", "Nothing has been given back yet")} text={t("الدفعات التي أُعيدت إلى المشترين تظهر هنا.", "Payments given back to buyers appear here.")} /> : (
        <div className={css.rows}>
          <div className={css.row + " " + css.names} aria-hidden="true"><span>{names.order}</span><span>{names.amount}</span><span>{names.came}</span><span>{names.end}</span></div>
          <ul>
            {found.payments.map(one => (
              <li className={css.row} key={one.orderId}>
                <span className={css.store}><span className={own.names}><Code>{one.orderId}</Code><span className={own.sub}>{endedOrderWords[one.orderStatus] ? inWords(endedOrderWords[one.orderStatus]!, lang) : one.orderStatus}</span></span></span>
                <span><small>{names.amount}</small><Money minor={one.amountMinor} /><span className={own.sub}>{methodWords[one.method] ? inWords(methodWords[one.method]!, lang) : one.method}</span></span>
                <span><small>{names.came}</small><When at={one.receivedAt} lang={lang} />{open && <span className={own.sub}>{waited(one.receivedAt, now, lang)}</span>}</span>
                {open && mayRecord ? <span className={css.act}><button type="button" className={css.open} aria-disabled={work.blocked || undefined} aria-label={t("أُعيد المبلغ للطلب ", "Given back, order ") + one.orderId} onClick={() => { if (!work.blocked) { work.forget(); setAsking(one); } }}>{t("أُعيد المبلغ", "Given back")}</button></span>
                  : <span><small>{names.end}</small>{one.returnedAt ? <When at={one.returnedAt} lang={lang} /> : inWords(lateStateWords[one.state], lang)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Pages lang={lang} page={found.page} size={found.size} total={found.total} to={n => moneyAddress("late", state, n)} />
      {asking && <Window lang={lang} closed={() => setAsking(null)} title={t("هل عاد المبلغ إلى المشتري؟", "Does the buyer have the money back?")}
        text={<>{t("سجّل هذا فقط إذا عاد المبلغ كاملًا. لا يمكن التراجع: ", "Record this only if the whole amount went back. It cannot be undone: ")}<Money minor={asking.amountMinor} /></>}>
        {close => <>
          <button type="button" className={css.main} onClick={() => { close(); void work.work("late", () => returnLate(account, asking), () => t("سُجّل أن المبلغ عاد إلى المشتري.", "It is recorded that the buyer has the money back.")); }}>{t("نعم، عاد المبلغ", "Yes, it went back")}</button>
          <button type="button" data-safe className={css.second + " " + css.quiet} onClick={close}>{t("رجوع", "Back")}</button>
        </>}
      </Window>}
    </>
  );
}

const askedWords = (lang: Locale) => say(lang)("طُلب من شركة الدفع أن تعيد المبلغ. إذا رفضت أو لم تجب خلال يوم، يظهر هنا من جديد.", "The payment company was asked to send the money back. If it refuses or gives no answer within a day, it appears here again.");

/** A refund that the company refused: ask again, or record that the money went back another way, so that nobody sends it twice. */
export function RefusedRefund({ lang, refund, account, work, here, closed }: { lang: Locale; refund: PaymentTrouble; account: string; work: Work; here: string; closed: () => void }) {
  const t = say(lang), [telling, setTelling] = useState(false), [how, setHow] = useState(""), [empty, setEmpty] = useState(false);
  const wrong = work.refused?.at === "elsewhere" && !!work.refused.answer.fields.how;
  const step = (to: boolean) => { changed(); setTelling(to); work.forget(); };
  async function record(close: () => void) {
    if (!how.trim()) return setEmpty(true);
    if (await work.work("elsewhere", () => paidElsewhere(account, refund, how), () => t("سُجّل أن المبلغ عاد بطريقة أخرى، ولا يستطيع أحد طلبه من جديد.", "It is recorded that the money went back another way. Nobody can ask for it again."))) close();
  }
  return (
    <Window lang={lang} form closed={closed} title={telling ? t("كيف عاد المبلغ؟", "How did the money go back?") : t("هل تطلب إعادة المبلغ مرة أخرى؟", "Ask for this refund again?")}
      text={<>{telling ? t("سجّل هذا فقط إذا كان المبلغ كاملًا لدى المشتري. لا يمكن التراجع: ", "Record this only if the buyer has the whole amount. It cannot be undone: ")
        : t("تُسأل شركة الدفع مرة أخرى أن تعيد المبلغ كاملًا إلى المشتري. لا يمكن التراجع: ", "The payment company is asked once more to send the whole amount back to the buyer. This cannot be undone: ")}<bdi>{amountIn(refund.amountMinor, refund.currency)}</bdi></>}>
      {close => telling ? <>
        <ReasonField lang={lang} label={t("كيف عاد المبلغ", "How it went back")} most={mostHow} value={how} change={words => { setHow(words); setEmpty(false); }} empty={empty} wrong={wrong} busy={!!work.busy}
          help={t(`مثل: من صفحة الشركة، مع رقم العملية. حتى ${mostHow} حرف في سطر واحد.`, `For example: on the company's own page, with its number. Up to ${mostHow} characters in one line.`)} />
        {!wrong && <Problem lang={lang} work={work} at="elsewhere" here={here} />}
        <div className={own.buttons}>
          <button type="button" className={css.main} aria-disabled={work.blocked || undefined} onClick={() => record(close)}>{work.busy ? t("جارٍ الحفظ…", "Saving…") : t("سجّل ذلك", "Record it")}</button>
          <button type="button" className={css.second + " " + css.quiet} disabled={!!work.busy} onClick={() => step(false)}>{t("رجوع", "Back")}</button>
        </div>
      </> : <div className={own.buttons}>
        <button type="button" className={css.main} onClick={() => { close(); void work.work("payments", () => solvePayment(account, refund), () => askedWords(lang)); }}>{t("نعم، اطلب الإعادة", "Yes, ask again")}</button>
        {refund.byHand && <button type="button" className={css.second} onClick={() => step(true)}>{t("عاد المبلغ بطريقة أخرى", "It went back another way")}</button>}
        <button type="button" data-safe className={css.second + " " + css.quiet} onClick={close}>{t("رجوع", "Back")}</button>
      </div>}
    </Window>
  );
}

/** Payments that only a person can sort out. A line has a button when its problem ends from here. The others say why they have none, and where to look. */
export function PaymentTroubles({ lang, found: { troubles }, account, maySolve }: { lang: Locale; found: TroublePage; account: string; maySolve: boolean }) {
  const t = say(lang), work = useWork(), here = moneyAddress("payments");
  const [asking, setAsking] = useState<{ trouble: PaymentTrouble; step: PaymentStep } | null>(null);
  const names = { problem: t("المشكلة", "Problem"), amount: t("المبلغ", "Amount"), order: t("الطلب", "Order"), end: t("الإجراء", "Action") };
  const steps = {
    again: { press: t("اطلب الإعادة مجددًا", "Ask again") },
    return: { press: t("أعد المبلغ", "Send it back"), title: t("هل تعيد هذا المبلغ إلى المشتري؟", "Send this amount back to the buyer?"), yes: t("نعم، أعد المبلغ", "Yes, send it back"),
      text: t("تُسأل شركة الدفع أن تعيد المبلغ كاملًا. لا يمكن التراجع: ", "The payment company is asked to send the whole amount back. This cannot be undone: ") },
  };
  return (
    <>
      {troubles.some(one => one.provider === "test") && <p className={look.simulated}><FlaskConical size={20} strokeWidth={1.5} aria-hidden="true" />{t("الدفعات لدى الشركة test تجريبية، ولا يتحرك فيها مال حقيقي.", "Payments at the company “test” are simulated: no real money moves.")}</p>}
      {troubles.some(paymentStep) && <ReadOnly lang={lang} may={maySolve} />}
      {troublesCut(troubles) && <p className={own.help + " " + look.line}>{t(`تظهر أحدث ${mostOfOneProblem} دفعة من كل مشكلة.`, `Only the newest ${mostOfOneProblem} payments of each problem are shown.`)}</p>}
      <div className={look.said}><Said work={work} /><Problem lang={lang} work={work} at="payments" here={here} /></div>
      {!troubles.length ? <Nothing title={t("لا توجد مشكلة في أي دفعة", "No payment has a problem")} text={t("إذا احتاجت دفعة إلى من يراجعها تظهر هنا.", "When somebody has to look at a payment, it appears here.")} /> : (
        <div className={css.rows}>
          <div className={css.row + " " + css.names} aria-hidden="true"><span>{names.problem}</span><span>{names.amount}</span><span>{names.order}</span><span>{names.end}</span></div>
          <ul>
            {troubles.map(one => {
              const step = paymentStep(one);
              return (
                <li className={css.row} key={[one.problem, one.key ?? one.eventId ?? one.orderId].join(" ")}>
                  <span className={css.store}><span className={own.names}><span>{paymentTroubleName(one, lang)}</span><span className={own.sub}>{paymentTroubleText(one, lang)}</span></span></span>
                  <span><small>{names.amount}</small><bdi>{amountIn(one.amountMinor, one.currency)}</bdi><span className={own.sub}><When at={one.at} lang={lang} /></span></span>
                  <span className={look.code}><small>{names.order}</small><Code>{one.orderId}</Code><span className={own.sub}>{t("لدى الشركة ", "At the company ")}<Code>{one.provider}</Code>{one.reference && <>{t("، برقم ", ", as ")}<Code>{one.reference}</Code></>}</span></span>
                  {step && maySolve ? <span className={css.act}><button type="button" className={css.open} aria-disabled={work.blocked || undefined} aria-label={steps[step].press + t("، الطلب ", ", order ") + one.orderId} onClick={() => { if (!work.blocked) { work.forget(); setAsking({ trouble: one, step }); } }}>{steps[step].press}</button></span>
                    : <span><small>{names.end}</small>{step ? t("يحتاج صلاحية أخرى", "Needs another right") : t("لدى شركة الدفع", "At the payment company")}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {asking?.step === "again" && <RefusedRefund key={asking.trouble.key} lang={lang} refund={asking.trouble} account={account} work={work} here={here} closed={() => setAsking(null)} />}
      {asking?.step === "return" && <Window lang={lang} closed={() => setAsking(null)} title={steps.return.title} text={<>{steps.return.text}<bdi>{amountIn(asking.trouble.amountMinor, asking.trouble.currency)}</bdi></>}>
        {close => <>
          <button type="button" className={css.main} onClick={() => { close(); void work.work("payments", () => solvePayment(account, asking.trouble), () => askedWords(lang)); }}>{steps.return.yes}</button>
          <button type="button" data-safe className={css.second + " " + css.quiet} onClick={close}>{t("رجوع", "Back")}</button>
        </>}
      </Window>}
    </>
  );
}

/** Orders, sales and withdrawals held against the ledger. Reading only: nothing here can be put right from this page. */
export function LedgerResult({ lang, found, now }: { lang: Locale; found: LedgerCheck; now: string }) {
  const t = say(lang), work = useWork(), { total, differences } = found;
  const names = { problem: t("ما الفرق", "What is wrong"), number: t("الرقم", "Number"), store: t("رمز المتجر", "Store code") }, none = t("لا يوجد", "None");
  return (
    <>
      <Simulated lang={lang} shown={found.simulated} />
      <div className={own.pair + " " + look.checked}>
        <p className={own.help}>{t("آخر مطابقة: ", "Last check: ")}<When at={now} lang={lang} /></p>
        <button type="button" className={css.open} aria-disabled={work.refreshing || undefined} onClick={work.reload}>{work.refreshing ? t("جارٍ المطابقة…", "Checking…") : t("مطابقة من جديد", "Check again")}</button>
      </div>
      {!total ? <Nothing title={t("الدفتر مطابق", "The ledger matches")} text={t("كل بيع وكل مبلغ معاد وكل طلب سحب موجود في الدفتر بمبلغه.", "Each sale, refund and withdrawal is in the ledger with its amount.")} /> : (
        <>
          <div className={css.note + " " + look.found} data-kind="bad"><div><b>{t(`عدد الفروق: ${total}`, `Differences: ${total}`)}</b><p>{total > differences.length && t(`تظهر أول ${differences.length} منها. `, `The first ${differences.length} are shown. `)}{t("هذه الصفحة تعرض الفروق فقط، ولا يمكن تصحيحها منها.", "This page only shows them. They cannot be corrected from here.")}</p></div></div>
          <div className={css.rows + " " + look.three}>
            <div className={css.row + " " + css.names} aria-hidden="true"><span>{names.problem}</span><span>{names.number}</span><span>{names.store}</span></div>
            <ul>
              {differences.map(({ problem, orderId, merchantId }, n) => (
                <li className={css.row} key={n}>
                  <span className={css.store}>{differenceWords[problem] ? inWords(differenceWords[problem]!, lang) : problem}</span>
                  <span className={look.code}><small>{names.number}</small>{orderId ? <><Code>{orderId}</Code><span className={own.sub}>{problem === "withdrawal_not_booked" ? t("طلب سحب", "Withdrawal") : t("طلب", "Order")}</span></> : none}</span>
                  <span className={look.code}><small>{names.store}</small>{merchantId ? <Code>{merchantId}</Code> : none}</span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </>
  );
}
