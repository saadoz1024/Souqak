"use client";
import { UsersRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Locale } from "../../lib/catalog";
import { signOut } from "../../lib/sign-in";
import { inWords, mayOpen, placeKeys, staffPlaces, staffStart } from "../../lib/staff-pages";
import { AccountButton } from "./account";
import { MenuIcon } from "./dashboard-icons";
import frame from "./dashboard.module.css";
import css from "./staff-applications.module.css";
import { PlaceIcon } from "./staff-parts";

/** The frame of the team's pages: their own header without the shop's search and basket, and a menu of the places that `granted` opens.
 * Below 1100 the button of the other dashboards opens the menu, which also holds logging out. */
export function StaffFrame({ lang, here, granted, children }: { lang: Locale; here: string; granted: readonly string[]; children: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const next = lang === "ar" ? "en" : "ar", at = here.split("?")[0]!;
  const places = [{ key: "start" as const, ...staffStart }, ...placeKeys.filter(key => mayOpen(granted, key)).map(key => ({ key, ...staffPlaces[key] }))];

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
            <ul>{places.map(({ key, href, name }) => {
              // "true": a page below this place, such as one application.
              const now = at === href ? "page" : key !== "start" && at.startsWith(href + "/") ? "true" : undefined;
              return <li key={key}><a className={frame.place + (now ? " " + frame.now : "")} href={href} aria-current={now}><PlaceIcon place={key} now={!!now} /><span>{inWords(name, lang)}</span></a></li>;
            })}</ul>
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
