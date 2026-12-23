"use client";
import { UsersRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Locale } from "../../lib/catalog";
import { signOut } from "../../lib/sign-in";
import { AccountButton } from "./account";
import { MenuIcon } from "./dashboard-icons";
import frame from "./dashboard.module.css";
import css from "./staff-applications.module.css";

/** The frame of the team's pages: their own header without the shop's search and basket, and a menu with one place. Below 1100
 * the button of the other dashboards opens the menu, which also holds logging out. */
export function StaffFrame({ lang, here, children }: { lang: Locale; here: string; children: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const next = lang === "ar" ? "en" : "ar";

  function changeLanguage() {
    document.cookie = `souqak-lang=${next}; Path=/; SameSite=Lax; Max-Age=31536000`;
    router.refresh();
  }
  async function leave() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    if (await signOut()) return window.location.assign("/sign-in");
    setBusy(false);
    setFailed(true);
  }

  return (
    <>
      <header className="store-header">
        <div className="top-bar">
          <span className={css.area}><UsersRound size={18} strokeWidth={1.5} aria-hidden="true" />{t("لوحة فريق سوقك", "Souqak team dashboard")}</span>
          {/* The same button as in header.tsx, which does not give it away on its own yet. */}
          <button type="button" className="language" lang={next} onClick={changeLanguage} aria-label={next === "en" ? "EN English" : "العربية"}>
            {next === "en" && <svg className="flag" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="#0052b4" /><path d="m2.3 2.3 11.4 11.4m0-11.4L2.3 13.7" stroke="#f0f0f0" strokeWidth="2.6" /><path d="m2.3 2.3 11.4 11.4m0-11.4L2.3 13.7" stroke="#d80027" strokeWidth=".9" /><path d="M8 0v16M0 8h16" stroke="#f0f0f0" strokeWidth="4.6" /><path d="M8 0v16M0 8h16" stroke="#d80027" strokeWidth="2.6" /></svg>}
            <span>{next === "en" ? "EN" : "العربية"}</span>
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 6 5 5 5-5" /></svg>
          </button>
        </div>
        <div className="main-bar">
          <a className="logo" href="/" aria-label={t("سوقك", "Souqak")}><img src="/design/logo.svg" alt="" /></a>
          <div className="actions"><AccountButton lang={lang} visitor="in" here={here} /></div>
        </div>
      </header>
      <div className={frame.body}>
        <nav className={frame.side + " " + frame.phone} data-open={open || undefined} aria-labelledby="side-title">
          <button type="button" className={frame.toggle} aria-expanded={open} aria-controls="side-menu" onClick={() => setOpen(!open)}>
            <MenuIcon name="list" /><span>{t("قائمة فريق سوقك", "Team menu")}</span><MenuIcon name="down" />
          </button>
          <div className={frame.title}><p id="side-title">{t("فريق سوقك", "Souqak team")}</p></div>
          <div className={frame.menu} id="side-menu">
            <ul><li><a className={frame.place + " " + frame.now} href="/staff/applications" aria-current={here.startsWith("/staff/applications/") ? "true" : "page"}>
              <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path fill="currentColor" stroke="none" d="M1.5 9.7 1.9 4.4C2 3.3 2.9 2.75 4 2.75h12c1.1 0 2 .55 2.1 1.65l.4 5.3c.1 1.8-2.6 1.8-3.5.4-1 1.4-2.6 1.4-3.5.1-.6.6-2.4.6-3 0-.9 1.3-2.5 1.3-3.5-.1-.9 1.4-3.6 1.4-3.5-.4Z" /><path d="M2.6 10.5v6c0 1.3.8 2 2 2h10.8c1.2 0 2-.7 2-2v-6M7.6 14.8c1.4 1 3.4 1 4.8 0" /></svg>
              <span>{t("طلبات المتاجر", "Store applications")}</span></a></li></ul>
            <div className={frame.end}>
              <p role="alert">{failed && t("تعذّر تسجيل الخروج. حاول مرة أخرى.", "Logging out did not work. Try again.")}</p>
              <button type="button" className={frame.leave} aria-disabled={busy || undefined} onClick={leave}>
                <MenuIcon name="leave" width={1.3} /><span>{t("تسجيل الخروج", "Log out")}</span>
              </button>
            </div>
          </div>
        </nav>
        <main className={frame.content}>{children}</main>
      </div>
    </>
  );
}
