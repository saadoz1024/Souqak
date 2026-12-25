"use client";
import { ArrowDownToLine, CircleCheck, Landmark, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { money } from "../../lib/supplier-orders";
import { amountText, minorOf } from "../../lib/supplier-quotes";
import type { Failure } from "../../lib/vendor-documents";
import { amountError, attemptFor, readLost, readWalletNow, saveDestination, settleLost, suggestions, takeOut, type Attempt, type Wallet, type WalletKind, type Withdrawal, type WithdrawClosed } from "../../lib/wallet";
import { openForm } from "./question";
import css from "./withdraw.module.css";

export function daysWords(days: number, lang: Locale): string {
  if (lang === "en") return `${days} ${days === 1 ? "day" : "days"}`;
  const last = days % 100;
  return days === 1 ? "يوم واحد" : days === 2 ? "يومين" : `${days} ${last >= 3 && last <= 10 ? "أيام" : "يومًا"}`;
}

/** Why this person may not take money out. Only the one owner of the store may (decision 5). */
export function closedWords(reason: WithdrawClosed, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return reason === "no_right" || reason === "owner_only" ? t("وحده مالك المتجر يسحب الأموال ويغيّر الحساب البنكي.", "Only the owner of the store takes money out and changes the bank account.")
    : reason === "several_owners" ? t("لهذا المتجر أكثر من مالك، فالسحب مغلق حتى تتأكد سوقك من هو المالك.", "This store has more than one owner, so withdrawing is closed until Souqak has settled who the owner is.")
      : reason === "owner_not_active" ? t("حساب مالك المتجر غير مفعّل، فالسحب مغلق.", "The account of the store's owner is not active, so withdrawing is closed.")
        : t("لا يوجد مالك مسجّل لهذا المتجر، فالسحب مغلق.", "No owner is on record for this store, so withdrawing is closed.");
}

/** V019 and S013. Nothing is taken before the server says yes. `close(true)`: something changed, so the page reads itself again. */
export function Withdraw({ lang, kind, account, store, wallet, view, close }: {
  lang: Locale; kind: WalletKind; account: string; store: string; wallet: Wallet; view: "amount" | "account"; close: (changed: boolean) => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const dialog = useRef<HTMLDialogElement>(null), changed = useRef(false), working = useRef(false);
  // A request whose answer was lost outlives this window. It opens again with the same key and amount, so the money is never taken twice.
  const [lost] = useState(() => readLost(account, kind, store, wallet.withdrawals)), attempt = useRef<Attempt | null>(lost);
  const [now, setNow] = useState(wallet), [step, setStep] = useState<"amount" | "account">(wallet.destination ? view : "account");
  const [typed, setTyped] = useState(lost ? amountText(lost.amountMinor) : ""), [password, setPassword] = useState("");
  const [form, setForm] = useState({ label: wallet.destination?.label ?? "", bankName: wallet.destination?.bankName ?? "", lastFour: "" });
  const [errors, setErrors] = useState<Record<string, string>>({}), [trouble, setTrouble] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [locked, setLocked] = useState(!!lost), [made, setMade] = useState<Withdrawal | null>(null);
  useEffect(() => { if (dialog.current && !dialog.current.open) openForm(dialog.current); }, []);

  // Of a request in doubt only the server can say whether the balance is enough: it may have been taken already.
  const minor = minorOf(typed), wrong = locked ? null : amountError(typed, now), fee = now.feeMinor;
  const amountWords = { empty: t("اكتب المبلغ.", "Write an amount."), invalid: t("اكتب مبلغًا مثل 1500 أو 1500.50.", "Write an amount such as 1500 or 1500.50."),
    too_small: t(`يجب أن يزيد المبلغ على الرسوم: ${money(fee, lang)}.`, `The amount must be more than the fee: ${money(fee, lang)}.`),
    too_much: t(`المبلغ أكبر من رصيدك المتاح: ${money(now.availableMinor, lang)}.`, `The amount is above your available balance: ${money(now.availableMinor, lang)}.`) };
  const needPassword = t("اكتب كلمة المرور.", "Write your password.");
  const fieldWords = (code: string, name: string) => name === "password" ? needPassword : code === "required" ? t("هذه الخانة مطلوبة.", "This is needed.")
    : code === "full_number" ? t("لا تكتب رقم الحساب كاملًا. نحفظ آخر 4 خانات فقط.", "Never write the whole account number. Only its last 4 characters are kept.")
      : code === "too_long" ? t("النص أطول من المسموح.", "This is too long.") : t("تحقق من هذه الخانة.", "Check this field.");

  function explain({ code, fields }: Failure) {
    if (code === "signed_out") return window.location.assign("/sign-in?next=" + encodeURIComponent(location.pathname + location.search));
    if (code === "wrong") { setPassword(""); return setErrors({ password: t("كلمة المرور غير صحيحة.", "The password is not right.") }); }
    if (code === "invalid" && Object.keys(fields).length) return setErrors(Object.fromEntries(Object.entries(fields).map(([name, one]) =>
      name === "amountMinor" ? ["amount", one in amountWords ? amountWords[one as keyof typeof amountWords] : amountWords.invalid] : [name, fieldWords(one, name)])));
    setTrouble(code === "too_many" ? t("محاولات كثيرة. انتظر قليلًا ثم حاول مرة أخرى.", "Too many tries. Wait a little, then try again.")
      : code === "denied" ? closedWords("owner_only", lang) : ["several_owners", "no_owner", "no_record", "owner_not_active"].includes(code) ? closedWords(code as WithdrawClosed, lang)
        : code === "other_account" ? t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح. أغلق النافذة وحدّث الصفحة.", "Another account is signed in on this browser now. Close the window and reload the page.")
          : code === "stale" ? t("تغيّر الحساب البنكي في مكان آخر. راجعه ثم احفظ مرة أخرى.", "The bank account was changed somewhere else. Look at it, then save again.")
            : code === "no_destination" ? t("أضف حسابًا بنكيًا أولًا.", "Add a bank account first.")
              : locked ? null : t("تعذّر ذلك الآن، ولم يتغير شيء. حاول مرة أخرى.", "This could not be done just now, and nothing changed. Try again."));
  }

  async function run(work: () => Promise<void>) {
    // A second press comes before the window shows the first one.
    if (working.current) return;
    working.current = true;
    setBusy(true); setErrors({}); setTrouble(null);
    try { await work(); } finally { working.current = false; setBusy(false); }
  }
  const done = (withdrawal: Withdrawal) => { changed.current = true; setPassword(""); setMade(withdrawal); };

  const take = () => run(async () => {
    if (wrong || minor === null || !password) return setErrors({ ...(wrong && { amount: amountWords[wrong] }), ...(!password && { password: needPassword }) });
    const one = attempt.current = attemptFor(attempt.current, minor, now.withdrawals);
    const answer = await takeOut(account, kind, store, one, password);
    setLocked(one.lost);
    if (answer.ok) return done(answer.value);
    if (answer.code !== "unconfirmed") return explain(answer);
    changed.current = true;
  });

  // Nothing moves here: the server says whether the request in doubt was made. Only its clear no lets go of the key.
  const startAgain = () => run(async () => {
    const one = attempt.current, answer = one && await settleLost(account, kind, store, one);
    if (!answer) return;
    if (!answer.ok) return answer.code === "unconfirmed" ? setTrouble(t("تعذّر السؤال عن طلبك الآن. حاول مرة أخرى.", "We could not ask about your request just now. Try again.")) : explain(answer);
    const { wallet: read, made: found, waitUntil } = answer.value;
    changed.current = true;
    setNow(read);
    if (waitUntil) {
      const clock = new Date(waitUntil).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Riyadh" });
      return setTrouble(t(`قد يكون طلبك في الطريق. يمكنك بدء طلب جديد بعد الساعة ${clock}، أو أكّد المبلغ نفسه الآن: لن يُسحب مرتين.`, `Your request may still be on its way. You can start a new one after ${clock}, or confirm the same amount now: it is never taken twice.`));
    }
    setLocked(false);
    if (found) return done(found);
    attempt.current = null;
    setTyped("");
    setTrouble(t("لم يصل طلبك السابق، ولم يُسحب شيء. اكتب مبلغًا جديدًا.", "Your earlier request never arrived, and nothing was taken. Write a new amount."));
  });

  const save = () => run(async () => {
    const answer = await saveDestination(account, kind, store, now.destination?.revision ?? "0", form, password);
    if (answer.ok) { changed.current = true; setPassword(""); setNow({ ...now, destination: answer.value }); setForm({ label: answer.value.label, bankName: answer.value.bankName, lastFour: "" }); return view === "account" ? dialog.current?.close() : setStep("amount"); }
    if (answer.code === "stale" || answer.code === "unconfirmed") {
      changed.current = true;
      const read = await readWalletNow(account, kind, store);
      if (read.ok) setNow(read.value);
    }
    if (answer.code === "unconfirmed") return setTrouble(t("انقطع الاتصال. الحساب المحفوظ الآن يظهر أعلاه: تحقق منه قبل أن تحفظ مرة أخرى.", "The connection broke. The account saved now stands above: check it before you save again."));
    explain(answer);
  });

  const field = (name: string, label: string, value: string, change: (value: string) => void, more: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => <div className={css.field}>
    <label htmlFor={"withdraw-" + name}>{label}</label>
    <input id={"withdraw-" + name} value={value} onChange={event => change(event.target.value)} aria-invalid={!!errors[name] || undefined} aria-describedby={errors[name] ? `withdraw-${name}-error` : hint ? `withdraw-${name}-hint` : undefined} {...more} />
    {errors[name] ? <p className={css.error} id={`withdraw-${name}-error`} role="alert">{errors[name]}</p> : hint && <p className={css.hint} id={`withdraw-${name}-hint`}>{hint}</p>}</div>;
  const secret = field("password", t("كلمة مرور حسابك في سوقك", "Your Souqak password"), password, setPassword, { type: "password", autoComplete: "current-password" }, t("نطلبها قبل كل حركة مال.", "Asked before any money moves."));
  const saved = now.destination && <div className={css.saved}><Landmark size={20} aria-hidden="true" /><p><b><bdi>{now.destination.label}</bdi></b><small><bdi>{now.destination.bankName}</bdi> <bdi dir="ltr">•••• {now.destination.lastFour}</bdi></small></p>
    {step === "amount" && !made && <button type="button" disabled={busy || locked} onClick={() => { setErrors({}); setTrouble(null); setStep("account"); }}>{t("تغيير", "Change")}</button>}</div>;
  const sums = (amount: number, cost: number, receive: number) => <dl className={css.sum}><div><dt>{t("المبلغ", "Amount")}</dt><dd><bdi>{money(amount, lang)}</bdi></dd></div>
    <div><dt>{t("الرسوم", "Fee")}</dt><dd><bdi>{money(cost, lang)}</bdi></dd></div><div className={css.total}><dt>{t("يصل إليك", "You receive")}</dt><dd><bdi>{money(receive, lang)}</bdi></dd></div></dl>;

  const notice = trouble ?? (locked && step === "amount" ? t("انقطع الاتصال ولا نعرف هل وصل طلبك. أكّد مرة أخرى بالمبلغ نفسه: لن يُسحب مرتين.", "The connection broke, and we do not know whether your request arrived. Confirm again with the same amount: it is never taken twice.") : null);

  return (
    <dialog ref={dialog} className={css.window} aria-labelledby="withdraw-title" onCancel={event => { if (working.current) event.preventDefault(); }} onClose={() => close(changed.current)}>
      <form className={css.sheet} noValidate onSubmit={event => { event.preventDefault(); if (made) dialog.current?.close(); else void (step === "amount" ? take() : save()); }}>
        <header><div><h2 id="withdraw-title">{step === "account" ? t("الحساب البنكي", "Bank account") : t("سحب الرصيد", "Withdraw balance")}</h2>
          <p>{t("أموال تجريبية: لا يصل أي مبلغ إلى بنك بعد.", "Trial money: nothing reaches a bank yet.")}</p></div>
          <button type="button" className={css.x} aria-label={t("إغلاق", "Close")} disabled={busy} onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true" /></button></header>
        <div className={css.body}>
          {made ? <div className={css.done} role="status"><CircleCheck size={40} aria-hidden="true" /><h3>{t("وصلنا طلب السحب", "Your withdrawal request is in")}</h3>
            <p>{t("حالته الآن: قيد التحويل. تتابعه في المعاملات.", "It is in transfer now. Follow it in the transactions.")}</p>{sums(made.amountMinor, made.feeMinor, made.receiveMinor)}</div>
            : step === "account" ? <>{saved}
              {field("label", t("اسم صاحب الحساب أو اسم تعرفه به", "Account holder, or a name you know it by"), form.label, label => setForm({ ...form, label }), { maxLength: 60, autoComplete: "off" })}
              {field("bankName", t("اسم البنك", "Name of the bank"), form.bankName, bankName => setForm({ ...form, bankName }), { maxLength: 80, autoComplete: "off" })}
              {field("lastFour", t("آخر 4 خانات من رقم الحساب", "Last 4 characters of the account number"), form.lastFour, lastFour => setForm({ ...form, lastFour }), { maxLength: 4, autoComplete: "off", dir: "ltr" },
                t("لا نحفظ رقم الحساب كاملًا أبدًا.", "The whole number is never kept."))}{secret}</>
              : <><p className={css.available}><span>{t("الرصيد المتاح للسحب", "Available to withdraw")}</span><b><bdi>{money(now.availableMinor, lang)}</bdi></b></p>{saved}
                {field("amount", t("المبلغ بالريال", "Amount in riyals"), typed, setTyped, { inputMode: "decimal", autoComplete: "off", readOnly: locked || busy, dir: "ltr" })}
                <div className={css.chips} role="group" aria-label={t("مبالغ مقترحة", "Suggested amounts")}>{suggestions(now).map(one => <button type="button" key={one} disabled={locked || busy} aria-pressed={minor === one} onClick={() => { setTyped(amountText(one)); setErrors({}); }}>
                  {one === now.availableMinor ? t("كل الرصيد", "All of it") : <bdi>{(one / 100).toLocaleString("en-US")}</bdi>}</button>)}</div>
                {!wrong && minor !== null && sums(minor, fee, minor - fee)}{secret}</>}
        </div>
        <footer>{notice && <p className={css.error} role="alert">{notice}</p>}
          <button type="submit" className={css.main} aria-disabled={busy || undefined}>{!made && step === "amount" && <ArrowDownToLine size={18} aria-hidden="true" />}
            {made ? t("تم", "Done") : busy ? t("جارٍ التنفيذ…", "Working…") : step === "account" ? t("حفظ الحساب", "Save the account") : t("تأكيد سحب الرصيد", "Confirm withdrawal")}</button>
          {!made && locked && step === "amount" && <button type="button" className={css.second} disabled={busy} onClick={startAgain}>{t("بدء طلب جديد", "Start a new request")}</button>}
          {!made && <button type="button" className={css.second} disabled={busy} onClick={() => { if (step === "account" && now.destination && view === "amount") { setErrors({}); setTrouble(null); setStep("amount"); } else dialog.current?.close(); }}>{t("إلغاء", "Cancel")}</button>}</footer>
      </form>
    </dialog>
  );
}
