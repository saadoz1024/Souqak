"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { failedWords, own, whose, type Code } from "../../lib/notices";
import { signOut } from "../../lib/sign-in";
import { changed, openQuestion } from "./question";
import css from "./account-menu.module.css";

type Profile = { fullName: string | null; email: string | null };

/** What lies in the account's panel (W002) and the question before signing out (W004). It reads when it opens, so account.tsx shows it only then. */
export function AccountMenu({ lang, owner, close }: { lang: Locale; owner?: string | null; close: () => void }) {
  const router = useRouter(), question = useRef<HTMLDialogElement>(null);
  const [profile, setProfile] = useState<Profile | Code | null>(null);
  const [orders, setOrders] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  useEffect(() => {
    let here = true;
    void (async () => {
      const who = await whose(owner);
      if (!who.ok) { if (here) setProfile(who.code); return; }
      const account = who.value.accountId;
      const [person, list] = await Promise.all([
        own<{ profile: Profile }>("/api/account/profile", ({ profile }) => !!profile && typeof profile === "object", { account }),
        own<{ total: number }>("/api/shopper/orders?page=1&size=1", ({ total }) => Number.isInteger(total), { account }),
      ]);
      if (!here) return;
      setProfile(person.ok ? person.value.profile : person.code);
      // Without an answer there is no number, not a nought.
      setOrders(list.ok ? list.value.total : null);
    })();
    return () => { here = false; };
  }, [owner]);

  async function leave() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const left = await signOut();
    setBusy(false);
    if (!left) return setFailed(true);
    question.current?.close();
    changed();
    close();
    router.refresh();
  }

  const person = profile && typeof profile === "object" ? profile : null;
  const name = person?.fullName?.trim() || t("حسابك في سوقك", "Your Souqak account");
  const link = (href: string, words: string, drawing: React.ReactNode, count: number | null = null) => (
    <li><a className={css.choice} href={href}>
      <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{drawing}</svg>
      <span>{words}</span>{!!count && <bdi className={css.count}>{count}</bdi>}
    </a></li>
  );
  return (
    <div className={css.card}>
      <div className={css.identity}>
        <div className={css.ring}>
          <svg viewBox="0 0 76 76" width="76" height="76" fill="none" aria-hidden="true"><circle cx="38" cy="38" r="37.5" stroke="#7444a4" strokeDasharray="1 1" /></svg>
          <span className={css.portrait} aria-hidden="true">{[...person?.fullName?.trim() || person?.email || ""][0]?.toUpperCase()}</span>
        </div>
        <h2><bdi>{name}</bdi></h2>
        <p role="status">{person ? person.email && <bdi>{person.email}</bdi> : profile ? failedWords(profile as Code, lang) : t("جارٍ التحميل…", "Loading…")}</p>
      </div>
      <ul className={css.choices}>
        {link("/account", t("حسابي", "My account"), <><circle cx="10" cy="6" r="3.2" /><path d="M3.6 17v-.8c0-2.6 2.6-4.3 6.4-4.3s6.4 1.7 6.4 4.3v.8z" /></>)}
        {link("/account/orders", t("طلباتي", "My orders"), <><path d="M2 4h9.5v9.5H2zM11.5 7h3.6l2.9 3.2v3.3h-6.5" /><circle cx="5.5" cy="15.6" r="1.6" /><circle cx="14.5" cy="15.6" r="1.6" /></>, orders)}
        {link("/account/payment", t("طريقة الدفع", "Payment method"), <><rect x="2.5" y="4" width="15" height="12" rx="2.5" /><path d="M2.5 7.6h15M5.6 11.2h2.9" /></>)}
        {link("/help", t("المساعدة والدعم", "Help and support"), <><path d="M10 2a8 8 0 1 1-3.8 15L2.4 17.8l.9-3.6A8 8 0 0 1 10 2z" /><path d="M6.8 10h.01M10 10h.01M13.2 10h.01" /></>)}
        <li><button type="button" className={`${css.choice} ${css.leave}`} aria-haspopup="dialog" onClick={() => { setFailed(false); if (question.current) openQuestion(question.current); }}>
          <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 6.5V5a2.5 2.5 0 0 1 2.5-2.5h7A2.5 2.5 0 0 1 17 5v10a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 5 15v-1.5M2 10h10M9 7l3 3-3 3" /></svg>
          <span>{t("تسجيل الخروج", "Sign out")}</span>
        </button></li>
      </ul>
      <dialog ref={question} className={css.question} aria-labelledby="leave-title" aria-describedby="leave-text">
        <h2 id="leave-title">{t("هل تغادر بهذه السرعة ؟", "Leaving so soon?")}</h2>
        <p id="leave-text">{t("أنت على وشك تسجيل الخروج. لا تقلق، ستبقى العناصر في سلة التسوق لاحقًا!", "You’re about to sign out. Your shopping cart items will still be there later.")}</p>
        <p role="alert" className={css.failed}>{failed && t("لم يتأكد تسجيل الخروج، وقد تكون ما زلت مسجّل الدخول. حاول مرة أخرى.", "Signing out could not be confirmed. You may still be signed in. Try again.")}</p>
        <button type="button" className={css.yes} aria-disabled={busy || undefined} onClick={leave}>{busy ? t("جارٍ تسجيل الخروج…", "Signing out…") : t("نعم ، تسجيل الخروج", "Yes, sign out")}</button>
        <button type="button" className={css.stay} data-safe="" onClick={() => question.current?.close()}>{t("لا ، ابق هنا", "No, stay here")}</button>
      </dialog>
    </div>
  );
}
