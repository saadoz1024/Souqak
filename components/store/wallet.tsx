"use client";
import { ArrowDownToLine, Banknote, ChevronDown, FileText, Info, Landmark, Settings2, Timer, TrendingDown, TrendingUp, Wallet as WalletIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { Locale } from "../../lib/catalog";
import { forAccount } from "../../lib/for-account";
import { day, money } from "../../lib/supplier-orders";
import { chartLines, compareDays, lastMonths, lineKinds, lineStates, monthName, movedToday, periods, riyadhDay, sizes, statementHref, walletAddress,
  type History, type Line, type LineKind, type LineState, type Overview, type Period, type Wallet, type WalletAddress, type WalletKind } from "../../lib/wallet";
import { closedWords, daysWords, Withdraw } from "./withdraw";
import css from "./wallet.module.css";

type Words = readonly [ar: string, en: string];
const kindWords: Record<LineKind, Words> = { sale: ["أرباح طلب", "Order earnings"], fee: ["رسوم خدمة المنصة", "Platform service fee"],
  refund: ["مبلغ أعيد للمشتري", "Refund to the buyer"], withdrawal: ["سحب رصيد", "Withdrawal"], withdrawal_cancelled: ["سحب ملغى عاد إلى رصيدك", "Cancelled withdrawal, returned"] };
const stateWords: Record<LineState, Words> = { on_the_way: ["في الطريق", "On the way"], available: ["متاح", "Available"],
  in_transfer: ["قيد التحويل", "In transfer"], paid: ["تم الدفع", "Paid"], cancelled: ["ملغى", "Cancelled"] };
const periodWords: Record<Period, Words> = { all: ["الكل", "All"], today: ["اليوم", "Today"], week: ["آخر 7 أيام", "Last 7 days"],
  month: ["آخر 30 يومًا", "Last 30 days"], year: ["آخر سنة", "Last year"] };

/** V018 and V020 for a vendor, S012 for a supplier. Every figure comes from the server; `now` too, so that both draw the same. */
export function WalletPage({ lang, kind, account, store, address, overview, history, wallet, now }: {
  lang: Locale; kind: WalletKind; account: string; store: string; address: WalletAddress; overview: Overview; history: History; wallet: Wallet; now: number;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, say = (words: Words) => t(...words);
  const router = useRouter(), [waiting, begin] = useTransition();
  const [open, setOpen] = useState<"amount" | "account" | null>(null);
  const go = (change: Partial<WalletAddress>) => begin(() => router.push(walletAddress(kind, store, address, change), { scroll: false }));
  const vendor = kind === "vendor", closed = wallet.withdrawClosed && closedWords(wallet.withdrawClosed, lang);
  const enough = wallet.availableMinor > wallet.feeMinor, today = movedToday(wallet.withdrawals, now);
  const time = new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Riyadh" }).format(new Date(overview.asOf));

  return (
    <section className={css.page} aria-labelledby="wallet-title" aria-busy={waiting || undefined}>
      <div className={css.head}>
        <div><h1 id="wallet-title">{t("المحفظة", "Wallet")}</h1><p>{t("إدارة رصيدك وأرباحك وعمليات السحب", "Manage your balance, earnings and withdrawals")}</p></div>
        <p className={css.trial}><Info size={16} aria-hidden="true" /><span>{t("أموال تجريبية: لم نربط بنكًا ولا شركة دفع بعد، فلا يصل أي مبلغ إلى بنك.", "Trial money: no bank and no payment company is connected yet, so nothing reaches a bank.")}</span></p>
      </div>

      <ul className={css.stats} aria-label={t("أرقام المحفظة", "Wallet figures")}>
        <li className={css.card}>
          <div className={css.top}><span className={css.round} data-tone="green"><Banknote size={20} aria-hidden="true" /></span><h2>{t("إجمالي الأرباح", "Total earnings")}</h2>
            <span className={css.pick}><select aria-label={t("فترة الأرباح", "Period of the earnings")} value={address.period} onChange={event => go({ period: event.target.value as Period, page: address.page })}>
              {periods.map(period => <option key={period} value={period}>{say(periodWords[period])}</option>)}</select><ChevronDown size={14} aria-hidden="true" /></span></div>
          <p className={css.figure}><bdi>{money(overview.earnedMinor, lang)}</bdi></p>
          <p className={css.trend}>{overview.changePercent !== null && <Change lang={lang} percent={overview.changePercent} after={t("عن الفترة السابقة", "against the period before")} />}
            <span>{t("اليوم", "Today")} <bdi>{money(overview.earnedTodayMinor, lang)}</bdi></span></p>
        </li>
        <li className={css.card}>
          <div className={css.top}><span className={css.round} data-tone="blue"><Timer size={20} aria-hidden="true" /></span><h2>{t("قيد التحويل", "In transfer")}</h2></div>
          <p className={css.figure}><bdi>{money(overview.inTransferMinor, lang)}</bdi></p>
          {today !== null && <p className={css.trend}><span>{t("طُلب اليوم", "Asked for today")} <bdi>{money(today, lang)}</bdi></span></p>}
        </li>
        <li className={css.card + " " + css.balance}>
          <WalletIcon className={css.mark} size={120} strokeWidth={1} aria-hidden="true" />
          <div className={css.top}><span className={css.round}><WalletIcon size={20} aria-hidden="true" /></span><h2>{t("رصيدك المتاح", "Your available balance")}</h2>
            {!closed && enough && <button type="button" onClick={() => setOpen("amount")}><ArrowDownToLine size={18} aria-hidden="true" />{t("سحب الرصيد", "Withdraw balance")}</button>}</div>
          <p className={css.figure}><bdi>{money(wallet.availableMinor, lang)}</bdi></p>
          <p className={css.trend}><span>{t("آخر تحديث: اليوم", "Last updated: today")} <bdi>{time}</bdi></span></p>
        </li>
      </ul>
      <p className={css.way}>{overview.onTheWayMinor !== 0 && <b>{t("في الطريق إليك", "On its way to you")}: <bdi>{money(overview.onTheWayMinor, lang)}</bdi>. </b>}
        {wallet.releaseDays ? t(`تصبح أرباح الطلب متاحة بعد ${daysWords(wallet.releaseDays, lang)} من استلام المشتري له.`, `An order's earnings become available ${daysWords(wallet.releaseDays, lang)} after the buyer receives it.`)
          : t("تصبح أرباح الطلب متاحة حين يستلمه المشتري.", "An order's earnings become available when the buyer receives it.")}
        {closed ? " " + closed : !enough && " " + t("لا يوجد الآن ما يكفي للسحب.", "There is not enough to take out right now.")}</p>

      {vendor && <Quick lang={lang} account={account} store={store} month={address.month || riyadhDay(now).slice(0, 7)} withdraw={!closed && enough ? () => setOpen("amount") : null} settings={closed ? null : () => setOpen("account")} />}

      <div className={vendor ? css.middle : undefined}>
        <Earnings lang={lang} overview={overview} />
        {vendor && <section className={css.card + " " + css.method} aria-labelledby="method-title">
          <h2 id="method-title">{t("الحساب الذي تصل إليه أموالك", "Where your money goes")}</h2>
          {wallet.destination ? <p className={css.saved}><span className={css.round}><Landmark size={20} aria-hidden="true" /></span>
            <span><b><bdi>{wallet.destination.label}</bdi></b><small><bdi>{wallet.destination.bankName}</bdi> <bdi dir="ltr">•••• {wallet.destination.lastFour}</bdi></small></span></p>
            : <p className={css.empty}>{t("لم تضف حسابًا بنكيًا بعد.", "No bank account has been added yet.")}</p>}
          {!closed && <button type="button" onClick={() => setOpen("account")}><Settings2 size={18} aria-hidden="true" />{wallet.destination ? t("تغيير الحساب", "Change the account") : t("إضافة حساب", "Add an account")}</button>}
        </section>}
      </div>

      <Transactions lang={lang} kind={kind} store={store} address={address} history={history} now={now} go={go} waiting={waiting} />
      {open && <Withdraw lang={lang} kind={kind} account={account} store={store} wallet={wallet} view={open} close={changed => { setOpen(null); if (changed) begin(() => router.refresh()); }} />}
    </section>
  );
}

function Change({ lang, percent, after }: { lang: Locale; percent: number; after: string }) {
  const Icon = percent < 0 ? TrendingDown : TrendingUp;
  return <span className={css.change} data-down={percent < 0 || undefined}><Icon size={14} aria-hidden="true" />
    <span className="spoken">{percent < 0 ? lang === "ar" ? "أقل بنسبة" : "Down" : lang === "ar" ? "أعلى بنسبة" : "Up"}</span><bdi dir="ltr">{Math.abs(percent).toLocaleString("en-US")}%</bdi> <small>{after}</small></span>;
}

function Quick({ lang, account, store, month, withdraw, settings }: { lang: Locale; account: string; store: string; month: string; withdraw: (() => void) | null; settings: (() => void) | null }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [state, setState] = useState<"busy" | "failed" | "too_long" | null>(null), working = useRef(false);

  /** The file of the chosen month. A link would show a refusal of the server as a page of code. */
  async function statement() {
    if (working.current) return;
    working.current = true;
    setState("busy");
    const [year, number] = month.split("-").map(Number) as [number, number], last = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
    try {
      const answer = await fetch(statementHref("vendor", store, month + "-01", last), { headers: forAccount(account), cache: "no-store", signal: AbortSignal.timeout(30_000) });
      if (answer.status === 401) return window.location.assign("/sign-in?next=" + encodeURIComponent(location.pathname + location.search));
      if (!answer.ok || !answer.headers.get("content-type")?.startsWith("text/csv")) {
        const { error } = await answer.json().catch(() => ({})) as { error?: string };
        return setState(error === "too_long" ? "too_long" : "failed");
      }
      const link = document.createElement("a"), href = URL.createObjectURL(await answer.blob());
      link.href = href;
      link.download = `souqak-statement-${month}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 10_000);
      setState(null);
    } catch {
      setState("failed");
    } finally {
      working.current = false;
    }
  }

  return (
    <section className={css.card + " " + css.quick} aria-labelledby="quick-title">
      <h2 id="quick-title">{t("إجراءات سريعة", "Quick actions")}</h2>
      <div className={css.actions}>
        {withdraw && <button type="button" onClick={withdraw}><span className={css.round}><ArrowDownToLine size={20} aria-hidden="true" /></span>
          <span><b>{t("طلب سحب", "Request withdrawal")}</b><small>{t("حوّل أرباحك إلى حسابك", "Move earnings to your account")}</small></span></button>}
        {settings && <button type="button" onClick={settings}><span className={css.round}><Settings2 size={20} aria-hidden="true" /></span>
          <span><b>{t("إعدادات الدفع", "Payment settings")}</b><small>{t("الحساب البنكي الذي تصل إليه أموالك", "The bank account your money goes to")}</small></span></button>}
        <button type="button" onClick={() => void statement()} aria-disabled={state === "busy" || undefined}><span className={css.round}><FileText size={20} aria-hidden="true" /></span>
          <span><b>{state === "busy" ? t("جارٍ التحضير…", "Preparing…") : t("تحميل كشف حساب", "Download statement")}</b><small>{monthName(month, lang)}</small></span></button>
      </div>
      {(state === "failed" || state === "too_long") && <p className={css.trouble} role="alert">{state === "too_long" ? t("في هذا الشهر أكثر من 5,000 حركة، فلا يتسع لها كشف واحد.", "This month has more than 5,000 lines, too many for one statement.")
        : t("تعذّر تحضير الكشف. حاول مرة أخرى.", "The statement could not be made. Try again.")}</p>}
    </section>
  );
}

/** One line for 30 days, as drawn: time runs from left to right in both languages. A finger, a mouse or the arrow keys choose a day. */
function Earnings({ lang, overview: { last30, previous30 } }: { lang: Locale; overview: Overview }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [at, choose] = useState(last30.length - 1), { sum, percent } = compareDays(last30, previous30);
  const amounts = last30.map(({ amountMinor }) => amountMinor), lines = chartLines(amounts), low = lines[0]!, high = lines.at(-1)!;
  const x = (n: number) => n / Math.max(1, last30.length - 1) * 100, y = (minor: number) => (high - minor) / (high - low) * 100;
  const points = amounts.map((minor, n) => `${x(n)},${y(minor)}`).join(" "), chosen = last30[at];
  const short = (minor: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(minor / 100);
  const words = chosen ? `${day(chosen.day + "T12:00:00Z", lang)}: ${money(chosen.amountMinor, lang)}` : "";
  return (
    <section className={css.card + " " + css.chart} aria-labelledby="chart-title">
      <div className={css.chartHead}><h2 id="chart-title">{t("الأرباح خلال آخر 30 يومًا", "Earnings over the last 30 days")}</h2>
        <p><b><bdi>{money(sum, lang)}</bdi></b> {percent !== null && <Change lang={lang} percent={percent} after={t("عن الـ 30 يومًا السابقة", "against the 30 days before")} />}</p></div>
      {!chosen || amounts.every(minor => !minor) ? <p className={css.empty}>{t("لا أرباح في آخر 30 يومًا.", "No earnings in the last 30 days.")}</p> : <>
        <output className={css.chosen}><bdi>{words}</bdi></output>
        <div className={css.plot} dir="ltr">
          <div className={css.levels} aria-hidden="true">{lines.map(line => <span key={line} style={{ insetBlockStart: y(line) + "%" }}>{short(line)}</span>)}</div>
          <div className={css.canvas}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{lines.map(line => <line key={line} x1="0" x2="100" y1={y(line)} y2={y(line)} />)}
              <polygon points={`0,${y(0)} ${points} 100,${y(0)}`} /><polyline points={points} /></svg>
            <span className={css.dot} style={{ insetInlineStart: x(at) + "%", insetBlockStart: y(chosen.amountMinor) + "%" }} aria-hidden="true" />
            <input type="range" min={0} max={last30.length - 1} value={at} onChange={event => choose(Number(event.target.value))} aria-label={t("اليوم", "Day")} aria-valuetext={words} />
          </div>
        </div></>}
    </section>
  );
}

function Transactions({ lang, kind, store, address, history, now, go, waiting }: {
  lang: Locale; kind: WalletKind; store: string; address: WalletAddress; history: History; now: number; go: (change: Partial<WalletAddress>) => void; waiting: boolean;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, say = (words: Words) => t(...words);
  const link = (change: Partial<WalletAddress>) => ({ href: walletAddress(kind, store, address, change), scroll: false });
  const all = Object.values(history.states).reduce((sum, count) => sum + (count ?? 0), 0), pages = Math.max(1, Math.ceil(history.total / history.size));
  const near = [...new Set([1, history.page - 1, history.page, history.page + 1, pages])].filter(page => page >= 1 && page <= pages);
  const filtered = !!(address.state || address.kind || address.month);
  // A withdrawal has no order: the beginning of its own number, as it stands in the statement.
  const number = (line: Line) => line.number ?? (line.withdrawalId ? "#" + line.withdrawalId.slice(0, 8).toUpperCase() : "");
  return (
    <section className={css.card + " " + css.list} aria-labelledby="list-title">
      <div className={css.listHead}><h2 id="list-title">{t("المعاملات", "Transactions")}</h2>
        <span className={css.pick}><select aria-label={t("الشهر", "Month")} value={address.month} onChange={event => go({ month: event.target.value })}><option value="">{t("كل الأشهر", "All months")}</option>
          {[...new Set([...lastMonths(now), ...(address.month ? [address.month] : [])])].map(month => <option key={month} value={month}>{monthName(month, lang)}</option>)}</select><ChevronDown size={14} aria-hidden="true" /></span>
        <span className={css.pick}><select aria-label={t("نوع العملية", "Kind of transaction")} value={address.kind} onChange={event => go({ kind: event.target.value as LineKind | "" })}><option value="">{t("كل العمليات", "All kinds")}</option>
          {lineKinds.map(one => <option key={one} value={one}>{say(kindWords[one])}</option>)}</select><ChevronDown size={14} aria-hidden="true" /></span></div>
      {/* The server counts the states of the month, whatever the kind. */}
      <nav className={css.tabs} aria-label={t("حالة المعاملة", "Transaction status")}>{(["", ...lineStates] as const).map(state =>
        <Link key={state} {...link({ state })} aria-current={address.state === state ? "true" : undefined}>{state ? say(stateWords[state]) : t("الكل", "All")}
          {!address.kind && <small>({(state ? history.states[state] ?? 0 : all).toLocaleString("en-US")})</small>}</Link>)}</nav>
      <p className={css.hint}>{t("الربح يكون في الطريق ثم متاحًا. قيد التحويل وتم الدفع وملغى حالات للسحب وحده.", "Earnings are on the way, then available. In transfer, paid and cancelled are states of withdrawals only.")}</p>
      {history.lines.length ? <div data-waiting={waiting || undefined} className={css.rows}><table>
        <thead><tr><th scope="col">{t("العملية", "Transaction")}</th><th scope="col">{t("الرقم", "Number")}</th><th scope="col">{t("المبلغ", "Amount")}</th><th scope="col">{t("التاريخ", "Date")}</th><th scope="col">{t("الحالة", "Status")}</th></tr></thead>
        <tbody>{history.lines.map(line => <tr key={line.id}>
          <td>{say(kindWords[line.kind])}</td>
          <td data-label={t("الرقم", "Number")}>{kind === "supplier" && line.orderId ? <Link href={`/supplier/orders?store=${store}&order=${encodeURIComponent(line.orderId)}`}><bdi dir="ltr">{number(line)}</bdi></Link> : <bdi dir="ltr">{number(line)}</bdi>}</td>
          <td data-label={t("المبلغ", "Amount")}><b className={line.amountMinor < 0 ? css.minus : undefined}><bdi dir="ltr">{money(line.amountMinor, "en").replace("SAR", t("ر.س", "SAR"))}</bdi></b></td>
          <td data-label={t("التاريخ", "Date")}>{day(line.at, lang)}</td>
          <td data-label={t("الحالة", "Status")}><span className={css.state} data-state={line.state}>{say(stateWords[line.state])}</span></td></tr>)}</tbody></table></div>
        : <p className={css.empty}>{filtered ? t("لا معاملات بهذا الاختيار.", "No transactions match this choice.") : t("لا معاملات بعد. تظهر هنا أرباح طلباتك وعمليات السحب.", "No transactions yet. Your order earnings and withdrawals will appear here.")}
          {filtered && <Link {...link({ state: "", kind: "", month: "" })}>{t("إظهار الكل", "Show all")}</Link>}</p>}
      {history.total > 0 && <div className={css.foot}>
        <p>{t(`عرض ${(history.page - 1) * history.size + 1} إلى ${Math.min(history.page * history.size, history.total)} من ${history.total}`, `Showing ${(history.page - 1) * history.size + 1} to ${Math.min(history.page * history.size, history.total)} of ${history.total}`)}</p>
        {pages > 1 && <nav className={css.pager} aria-label={t("صفحات المعاملات", "Transaction pages")}>{near.map((page, n) => <span key={page}>{n > 0 && page - near[n - 1]! > 1 && <i aria-hidden="true">…</i>}
          <Link {...link({ page: String(page) })} aria-label={t(`الصفحة ${page}`, `Page ${page}`)} aria-current={page === history.page ? "page" : undefined}>{page}</Link></span>)}</nav>}
        <label className={css.size}>{t("عرض", "Show")}<span className={css.pick}><select value={address.size} onChange={event => go({ size: event.target.value })}>{sizes.map(size => <option key={size}>{size}</option>)}</select><ChevronDown size={14} aria-hidden="true" /></span></label>
      </div>}
    </section>
  );
}
