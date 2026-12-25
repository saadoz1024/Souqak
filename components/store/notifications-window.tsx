"use client";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { badge, countUnread, failedWords, markOne, markThrough, openNotice, placeOf, readNotices, timeOf, whose, wordsOf, type Code, type Notice, type Tab } from "../../lib/notices";
import type { Visitor } from "../../lib/visitor";
import { CloseButton, HeaderWindow, useHeaderWindow } from "./header-window";
import css from "./notifications-window.module.css";

type Shown = { items: Notice[]; next: string | null };

/** The bell and its window (W009). `here` is this page's address, to come back to after signing in. */
export function NotificationsWindow({ lang, visitor, owner, here }: { lang: Locale; visitor: Visitor; owner?: string | null; here: string }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const own = useHeaderWindow();
  /** The account this window was opened for. Every later step says it. */
  const account = useRef<string | null>(owner ?? null);
  /** Only the newest question may answer: a slow "All" must not come up under "Offers". */
  const turn = useRef(0);
  const [tab, setTab] = useState<Tab>("all");
  const [unread, setUnread] = useState(0);
  const [shown, setShown] = useState<Shown | null>(null);
  const [failed, setFailed] = useState<Code | null>(null);
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (visitor !== "in") return;
    let here = true;
    void countUnread({ account: owner ?? null }).then(read => { if (here && read.ok) setUnread(read.value.unread); });
    return () => { here = false; };
  }, [visitor, owner]);

  async function load(which: Tab, more: Shown | null = null) {
    const mine = ++turn.current;
    setTab(which);
    setFailed(null);
    setSaid("");
    if (!more) setShown(null);
    setBusy(true);
    const who = await whose(owner);
    const read = who.ok ? await readNotices(which, more?.next ?? null, { account: who.value.accountId }) : who;
    if (mine !== turn.current) return;
    setBusy(false);
    if (!read.ok) return setFailed(read.code);
    if (who.ok) account.current = who.value.accountId;
    setUnread(read.value.unread);
    setShown({ items: [...more?.items ?? [], ...read.value.items], next: read.value.next });
  }

  async function markAll() {
    const newest = shown?.items[0];
    if (busy || !newest) return;
    const mine = turn.current;
    setBusy(true);
    const done = await markThrough(tab, newest.id, { account: account.current });
    if (mine !== turn.current) return;
    setBusy(false);
    // Read again and not guessed: only the server knows what is left, also in the other tab.
    if (done.ok) { await load(tab); setSaid(t("حُدّدت كمقروءة.", "Marked as read.")); } else setSaid(failedWords(done.code, lang));
  }

  async function go(notice: Notice) {
    if (busy) return;
    const mine = turn.current;
    setBusy(true);
    const [about, marked] = await Promise.all([openNotice(notice.id, { account: account.current }), notice.read ? null : markOne(notice.id, { account: account.current })]);
    if (mine !== turn.current) return;
    setBusy(false);
    if (marked?.ok) {
      setShown(now => now && { ...now, items: now.items.map(one => one.id === notice.id ? { ...one, read: true } : one) });
      setUnread(now => Math.max(0, now - 1));
    }
    const place = about.ok ? placeOf(about.value) : null;
    if (place) return location.assign(place);
    setSaid(about.ok ? t("لا توجد صفحة لهذا الإشعار بعد.", "There is no page for this notification yet.") : failedWords(about.code, lang));
  }

  const bell = <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M12 1.8a6 6 0 0 0-6 6v2.8q0 1-.5 1.9l-1.1 1.8c-.8 1.3-.2 2.7 1.2 3.1 4.2 1.4 8.6 1.4 12.8 0 1.4-.4 2-1.8 1.2-3.1l-1.1-1.8q-.5-.9-.5-1.9V7.8a6 6 0 0 0-6-6zM9.2 19.9h5.6q-.9 1.9-2.8 1.9t-2.8-1.9z" /></svg>;
  if (visitor === "closed") {
    return <button type="button" className="action" disabled aria-label={t("الإشعارات غير متاحة بعد", "Notifications are not available yet")}>{bell}</button>;
  }
  const title = t("إشعار", "Notifications");
  const signIn = <a className={css.more} href={"/sign-in?next=" + encodeURIComponent(here)}>{t("تسجيل الدخول", "Sign in")}</a>;
  return (
    <>
      <button {...own.button} className="action" onClick={() => { if (!own.open && visitor === "in") void load("all"); own.toggle(); }}
        aria-label={unread ? t(`الإشعارات، ${unread} غير مقروءة`, `Notifications, ${unread} unread`) : t("الإشعارات", "Notifications")}>
        {bell}{unread > 0 && <span className={`badge ${css.count}`} aria-hidden="true">{badge(unread)}</span>}
      </button>
      <HeaderWindow of={own} label={title} className={css.place}>
        <div className={css.head}>
          <h2>{title}</h2>
          {visitor === "in" && <button type="button" className={css.mark} aria-disabled={busy || !unread || !shown?.items.length || undefined}
            onClick={() => { if (unread) void markAll(); }}>{t("تحديد الكل كمقروء", "Mark all as read")}</button>}
          <CloseButton lang={lang} close={own.close} />
        </div>
        {visitor === "out" ? <div className={css.empty}><p>{t("سجّل الدخول لترى إشعاراتك.", "Sign in to see your notifications.")}</p>{signIn}</div> : <>
          <div className={css.tabs} role="group" aria-label={title}>
            {(["offers", "all"] as const).map(one => <button key={one} type="button" aria-pressed={tab === one} onClick={() => void load(one)}>{one === "all" ? t("الكل", "All") : t("عروض", "Offers")}</button>)}
          </div>
          <p className={css.said} role="status">{said}</p>
          {failed ? <div className={css.empty} role="alert"><p>{failedWords(failed, lang)}</p>
              {failed === "signed_out" ? signIn : <button type="button" className={css.more} onClick={() => void load(tab, shown)}>{t("حاول مرة أخرى", "Try again")}</button>}</div>
            : !shown ? <div className={css.empty} role="status"><p>{t("جارٍ التحميل…", "Loading…")}</p></div>
            : !shown.items.length ? <div className={css.empty}><span className={css.art}>{bell}</span><p>{tab === "all" ? t("يبدو أن إشعارك فارغ", "It looks like you have no notifications") : t("لا توجد عروض الآن.", "There are no offers right now.")}</p></div>
            : <>
              <ul className={css.list}>
                {shown.items.map(notice => {
                  const { title, text } = wordsOf(notice, lang);
                  return (
                    <li key={notice.id}>
                      <button type="button" className={css.notice} data-unread={!notice.read || undefined} onClick={() => void go(notice)}>
                        <strong dir="auto">{!notice.read && <span className="spoken">{t("غير مقروء: ", "Unread: ")}</span>}{title}</strong>
                        <span dir="auto">{text}</span>
                        <time dateTime={notice.at}>{timeOf(notice.at, lang)}</time>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {shown.next && <button type="button" className={css.more} aria-disabled={busy || undefined} onClick={() => { if (!busy) void load(tab, shown); }}>{busy ? t("جارٍ التحميل…", "Loading…") : t("عرض المزيد", "Show more")}</button>}
            </>}
        </>}
      </HeaderWindow>
    </>
  );
}
