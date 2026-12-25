"use client";
import { CircleCheck, Clock, Eye, MailX, SquarePen, Store } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Locale } from "../../lib/catalog";
import { acceptInvitation, firstPage, invitationAddress, invitationView, invitationWords, over, type Answered, type Invitation } from "../../lib/invitation";
import { signOut } from "../../lib/sign-in";
import { areas, levelOf, roleWords } from "../../lib/vendor-team";
import css from "./invitation.module.css";

const never = () => () => {};

export function InvitationPage({ lang, asked, kind, who, invitations = [] }: {
  lang: Locale;
  /** The invitation of the link, or empty. */
  asked: string;
  /** `none`: nothing for this account. The server does not say why, and neither does the page. */
  kind: "open" | "none" | "failed" | "closed";
  /** The account that the page was drawn for. */
  who?: { account: string; email: string | null };
  invitations?: Invitation[];
}) {
  const router = useRouter(), live = useSyncExternalStore(never, () => true, () => false);
  const [busy, setBusy] = useState(false), [answer, setAnswer] = useState<Answered | null>(null), [stuck, setStuck] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, next = lang === "ar" ? "en" : "ar";
  const view = invitationView(kind, invitations, answer);
  const signInAddress = "/sign-in?next=" + encodeURIComponent(invitationAddress(asked));
  // The answer takes the place of the invitation, so the keyboard goes to its title.
  useEffect(() => { if (answer && (!answer.refusal || over.has(answer.refusal))) title.current?.focus(); }, [answer]);

  async function accept() {
    if (busy || view.at !== "open" || !who) return;
    setBusy(true);
    setAnswer(null);
    setAnswer({ ...await acceptInvitation(who.account, view.one.id), to: view.one });
    setBusy(false);
  }
  async function leave() {
    setStuck(false);
    if (await signOut()) location.assign(signInAddress);
    else setStuck(true);
  }

  const head = (Icon: typeof Store, words: React.ReactNode, lead: React.ReactNode) => <>
    <div className={css.mark}><Icon size={28} strokeWidth={1.5} aria-hidden="true" /></div>
    <h1 ref={title} tabIndex={-1}>{words}</h1><p className={css.lead}>{lead}</p>
  </>;
  const home = <a className={css.second} href="/">{t("العودة إلى الصفحة الرئيسية", "Back to the home page")}</a>;

  function content() {
    if (view.at === "closed") return <>{head(MailX, t("الدعوات غير متاحة بعد", "Invitations are not available yet"), t("هذه الصفحة غير متاحة هنا بعد.", "This page is not available here yet."))}{home}</>;
    if (view.at === "failed") return <>{head(MailX, t("تعذّر تحميل الدعوة", "The invitation could not be loaded"), t("تعذّر تحميل هذه الصفحة الآن. الدعوة لم تتغير.", "This page could not be loaded just now. The invitation has not changed."))}
      <a className={css.main} href={invitationAddress(asked)}>{t("حاول مرة أخرى", "Try again")}</a></>;
    if (view.at === "none") return <>{head(MailX, t("لا توجد دعوة لهذا الحساب", "There is no invitation for this account"),
      t("ربما أُرسلت الدعوة إلى بريد آخر، أو انتهت، أو ألغاها المتجر، أو قبلتها من قبل.", "It may be for another email, it may have ended, the store may have cancelled it, or you may have accepted it already."))}
      <button type="button" className={css.main} disabled={!live} onClick={() => void leave()}>{t("الدخول بحساب آخر", "Use another account")}</button>
      <p className={css.note}><Clock size={18} strokeWidth={1.5} aria-hidden="true" /><span>{t("إذا انتهت الدعوة فاطلب من المتجر تجديدها.", "If the invitation has ended, ask the store to renew it.")}</span></p></>;
    if (view.at === "choose") return <>{head(Store, t("دعواتك", "Your invitations"), t("اختر الدعوة التي تريد فتحها.", "Choose the invitation that you want to open."))}
      <ul className={css.choices}>{invitations.map(({ id, store, role, expired }) => <li key={id}><a href={invitationAddress(id)}><bdi>{store.name}</bdi><small>{expired ? t("انتهت", "Ended") : t(...roleWords[role])}</small></a></li>)}</ul></>;
    if (view.at === "joined") {
      const { one, status } = view, page = status === "active" ? firstPage(view.store, one.permissions) : null;
      return <>{head(CircleCheck, <>{t("انضممت إلى ", "You joined ")}<bdi>{one.store.name}</bdi></>, status === "inactive"
        ? t("لم يفعّل المتجر حسابك بعد. يمكنك فتح لوحة المتجر عندما يفعّله.", "The store has not activated your account yet. You can open its dashboard once it does.")
        : page ? t("يمكنك فتح لوحة المتجر الآن.", "You can open the store's dashboard now.")
          : t("صفحات دورك لم تُفتح في سوقك بعد.", "The pages for your job role are not open on Souqak yet."))}
        {page ? <a className={css.main} href={page}>{t("فتح لوحة المتجر", "Open the store's dashboard")}</a> : home}</>;
    }
    if (view.at === "ended") return <>{head(MailX, view.why === "expired" ? t("انتهت هذه الدعوة", "This invitation has ended") : view.why === "taken" ? t("أنت في هذا المتجر من قبل", "You are already in this store") : t("هذه الدعوة لم تعد متاحة", "This invitation is no longer available"),
      invitationWords(view.why, lang))}{home}</>;

    const { one } = view;
    const rights = areas.map(area => ({ area, level: levelOf(area, one.permissions) })).filter(({ level }) => level !== "none")
      .sort((a, b) => Number(b.level === "change") - Number(a.level === "change"));
    return <>
      {head(Store, <>{t("دعوة للانضمام إلى ", "Join ")}<bdi>{one.store.name}</bdi></>, t("دعاك هذا المتجر للعمل معه على سوقك.", "This store invited you to work with it on Souqak."))}
      <dl className={css.facts}>
        <div><dt>{t("المتجر", "Store")}</dt><dd><bdi>{one.store.name}</bdi></dd></div>
        <div><dt>{t("دورك", "Your job role")}</dt><dd>{t(...roleWords[one.role])}</dd></div>
      </dl>
      <h2>{t("ما الذي ستراه وتعمل عليه", "What you will see and work on")}</h2>
      <ul className={css.rights}>{rights.map(({ area, level }) => {
        const Icon = level === "change" ? SquarePen : Eye;
        return <li key={area.key}><Icon size={20} strokeWidth={1.5} aria-hidden="true" /><span>{area[lang]}</span><small>{level === "change" ? t("ترى وتعدّل", "See and change") : t("ترى فقط", "See only")}</small></li>;
      })}</ul>
      <p className={css.note}><Clock size={18} strokeWidth={1.5} aria-hidden="true" /><span>{t("تنتهي هذه الدعوة يوم ", "This invitation ends on ")}
        {new Intl.DateTimeFormat(lang === "ar" ? "ar-u-nu-latn-ca-gregory" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Riyadh" }).format(new Date(one.expiresAt))}.</span></p>
      <div role="alert">{answer?.refusal && <p className={css.error}>{invitationWords(answer.refusal, lang)}{answer.refusal === "signed_out" && <> <a href={signInAddress + "&ended=1"}>{t("تسجيل الدخول", "Sign in")}</a></>}</p>}</div>
      {/* "Decline" of the approved picture comes under this button, with the class `second`, once Saad has decided. */}
      <div className={css.answers}>
        <button type="button" className={css.main} disabled={!live} aria-disabled={busy || undefined} onClick={() => void accept()}>{busy ? t("جارٍ القبول...", "Accepting...") : t("قبول الدعوة", "Accept the invitation")}</button>
      </div>
    </>;
  }

  return (
    <div className={css.page}>
      <header className={css.top}>
        <a href="/" aria-label={t("سوقك، الصفحة الرئيسية", "Souqak, home page")}><img src="/design/logo.svg" alt="" /></a>
        <button type="button" lang={next} disabled={!live} onClick={() => { document.cookie = `souqak-lang=${next}; Path=/; SameSite=Lax; Max-Age=31536000`; router.refresh(); }}>{next === "en" ? "English" : "العربية"}</button>
      </header>
      <main className={css.middle}>
        <div className={css.card}>
          {content()}
          {who && <p className={css.who}>{who.email && <>{t("دخلت بحساب ", "Signed in as ")}<bdi>{who.email}</bdi>. </>}
            {view.at !== "none" && view.at !== "joined" && <button type="button" disabled={!live} onClick={() => void leave()}>{t("هذا ليس حسابك؟", "Not you?")}</button>}</p>}
          <div role="alert">{stuck && <p className={css.error}>{t("لم يتأكد تسجيل الخروج. حاول مرة أخرى.", "Signing out could not be confirmed. Try again.")}</p>}</div>
        </div>
      </main>
    </div>
  );
}
