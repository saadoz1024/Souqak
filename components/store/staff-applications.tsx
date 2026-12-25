"use client";
import { CircleCheck, Clock, FileQuestion, UserRound } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import type { Locale } from "../../lib/catalog";
import { kindWords, listAddress, moment, nextRows, say, statuses, tabWords, waited, word, type NextRows, type Row, type Status } from "../../lib/staff-applications";
import css from "./staff-applications.module.css";

export function When({ at, lang }: { at: string; lang: Locale }) {
  const { day, time } = moment(at, lang);
  return <time dateTime={at}>{day}{lang === "ar" ? "، " : ", "}<span className={css.time}>{time}</span></time>;
}

/** The title and the card. Without `status` the card has no tabs, because there is no list to choose from. */
export function ListFrame({ lang, status, children }: { lang: Locale; status?: Status; children: React.ReactNode }) {
  const t = say(lang);
  return (
    <div className={css.page}>
      <div className={css.head}><h1>{t("طلبات المتاجر", "Store applications")}</h1><p>{t("الأقدم أولًا، حتى لا ينتظر أحد أكثر من غيره", "The oldest first, so that nobody waits longer than the others")}</p></div>
      <section className={css.list} aria-label={t("طلبات المتاجر", "Store applications")}>
        {status && <nav className={css.tabs} aria-label={t("حالة الطلب", "State of the application")}>
          {statuses.map(one => <a key={one} href={listAddress(one)} aria-current={one === status ? "page" : undefined}>{word(tabWords[one], lang)}</a>)}
        </nav>}
        {children}
      </section>
    </div>
  );
}

export type NoticeKind = "denied" | "failed" | "one-failed" | "missing";
/** In place of something that cannot be shown. */
export function StaffNotice({ lang, kind }: { lang: Locale; kind: NoticeKind }) {
  const router = useRouter(), [busy, start] = useTransition(), t = say(lang);
  const failed = kind === "failed" || kind === "one-failed";
  const [title, text] = {
    denied: [t("ليست لديك صلاحية لعرض طلبات المتاجر", "You do not have the right to see store applications"), t("اطلب الصلاحية من مسؤول فريق سوقك.", "Ask the person who manages Souqak's team for it.")],
    failed: [t("تعذّر تحميل الطلبات", "The applications did not load"), t("لم يتغيّر أي طلب. حاول مرة أخرى بعد قليل.", "Nothing changed. Try again in a moment.")],
    "one-failed": [t("تعذّر تحميل الطلب", "The application did not load"), t("لم يتغيّر أي شيء فيه. حاول مرة أخرى بعد قليل.", "Nothing in it changed. Try again in a moment.")],
    missing: [t("لا يوجد طلب بهذا الرابط", "There is no application at this address"), t("ربما نُسخ الرابط ناقصًا.", "The link may not have been copied whole.")],
  }[kind];
  const Icon = kind === "denied" ? UserRound : kind === "missing" ? FileQuestion : Clock;
  return (
    <Empty icon={<Icon size={24} strokeWidth={1.5} aria-hidden="true" />} title={title} text={text} alert={failed}>
      {failed && <button type="button" className={css.second} aria-disabled={busy || undefined} onClick={() => { if (!busy) start(() => router.refresh()); }}>{busy ? t("جارٍ التحميل…", "Loading…") : t("إعادة المحاولة", "Try again")}</button>}
      {kind === "missing" && <a className={css.second} href="/staff/applications">{t("طلبات المتاجر", "Store applications")}</a>}
    </Empty>
  );
}

function Empty({ icon, title, text, alert = false, children }: { icon: React.ReactNode; title: string; text: string; alert?: boolean; children?: React.ReactNode }) {
  return <div className={css.empty}><span className={css.round}>{icon}</span><div role={alert ? "alert" : undefined}><h2>{title}</h2><p>{text}</p></div>{children}</div>;
}

export function ListLoading({ lang }: { lang: Locale }) {
  return (
    <div className={css.rows} aria-busy="true">
      <p className="spoken" role="status">{say(lang)("جارٍ تحميل الطلبات", "Loading the applications")}</p>
      <ul aria-hidden="true">{[0, 1, 2, 3, 4].map(n => <li className={css.row} key={n}>{[70, 50, 80, 50, 60].map((width, i) => <span key={i}><i className={css.bar} style={{ inlineSize: width + "%" }} /></span>)}</li>)}</ul>
    </div>
  );
}

export function ApplicationLoading({ lang }: { lang: Locale }) {
  return (
    <div className={css.page} aria-busy="true">
      <h1 className="spoken">{say(lang)("طلب متجر", "Store application")}</h1><p className="spoken" role="status">{say(lang)("جارٍ تحميل الطلب", "Loading the application")}</p>
      <div className={css.columns} aria-hidden="true">
        <div className={css.stack}>{[0, 1, 2].map(n => <div className={css.card} key={n}>{[30, 80, 60].map(width => <i key={width} className={css.bar} style={{ inlineSize: width + "%" }} />)}</div>)}</div>
        <div className={css.stack}><div className={css.card}>{[50, 100, 100, 100].map((width, n) => <i key={n} className={css.bar} style={{ inlineSize: width + "%" }} />)}</div></div>
      </div>
    </div>
  );
}

const tones = ["#392265/#f1ecf6", "#175e75/#e9f5f9", "#7a4a12/#fbf2e4", "#1d6b45/#e8f6ee", "#8a2f4c/#fbecf1"].map(pair => pair.split("/"));
/** The first letter of the name, without the word "store" or "factory" that many share. */
const letter = (name: string) => [...name.trim().replace(/^(متجر|مصنع|شركة|بيت|دار|مخزن|ورشة) /, "").replace(/^ال(?=.)/, "")][0] ?? "";

export function ApplicationRows({ lang, status, first, account, now }: {
  lang: Locale; status: Status; first: { rows: Row[]; more: boolean }; account: string; now: string;
}) {
  const t = say(lang);
  const [added, setAdded] = useState<Row[]>([]), [more, setMore] = useState(first.more);
  const [busy, setBusy] = useState(false), [trouble, setTrouble] = useState<(NextRows & { ok: false })["trouble"] | null>(null);
  const running = useRef(false), list = useRef<HTMLUListElement>(null), message = useRef<HTMLParagraphElement>(null);
  const rows = [...first.rows, ...added];
  const waiting = status === "submitted" || status === "more";

  async function showNext() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setTrouble(null);
    const count = rows.length, next = await nextRows(status, rows.at(-1)!, account);
    running.current = false;
    setBusy(false);
    if (!next.ok) {
      // Where another try cannot help, the button is gone now. The keyboard goes on at the message and not at the link
      // beside it, because a second quick press would follow that link before anybody has read why.
      flushSync(() => setTrouble(next.trouble));
      if (document.activeElement === document.body) message.current?.focus();
      return;
    }
    // The button may be gone. The keyboard goes on at the first new row, so that one has to be drawn now: the next frame can come sooner.
    flushSync(() => {
      setAdded(before => [...before, ...next.rows]);
      setMore(next.more);
    });
    const links = [...list.current?.querySelectorAll("a") ?? []];
    (links[count] ?? links.at(-1))?.focus(); // No new row: colleagues decided on the others meanwhile.
  }

  if (!rows.length) {
    const [title, text] = {
      submitted: [t("لا توجد طلبات بانتظار المراجعة", "No application is waiting for review"), t("عندما يرسل متجر طلبًا يظهر هنا.", "When a store sends one, it appears here.")],
      more: [t("لا توجد طلبات بانتظار التصحيح", "No application is waiting for a correction"), t("الطلبات التي تطلب تصحيحها تظهر هنا.", "Applications you ask to correct appear here.")],
      approved: [t("لم يُقبل أي طلب بعد", "No application was accepted yet"), t("الطلبات المقبولة تظهر هنا.", "Accepted applications appear here.")],
      refused: [t("لم يُرفض أي طلب", "No application was refused"), t("الطلبات المرفوضة تظهر هنا.", "Refused applications appear here.")],
    }[status];
    return <Empty icon={<CircleCheck size={24} strokeWidth={1.5} aria-hidden="true" />} title={title} text={text} />;
  }
  const names = { store: t("المتجر", "Store"), kind: t("نوع الحساب", "Account type"), sent: t("تاريخ الإرسال", "Sent"), waited: t("الانتظار", "Waiting") };
  return (
    <div className={css.rows} data-waiting={waiting || undefined}>
      <div className={css.row + " " + css.names} aria-hidden="true"><span>{names.store}</span><span>{names.kind}</span><span>{names.sent}</span>{waiting && <span>{names.waited}</span>}<span>{t("الإجراء", "Action")}</span></div>
      <ul ref={list}>
        {rows.map((row, n) => {
          const [color, background] = tones[n % tones.length]!;
          const action = status === "submitted" ? t("مراجعة", "Review") : t("عرض", "View");
          return (
            <li className={css.row} key={row.id}>
              <span className={css.store}><i className={css.face} style={{ color, background }} aria-hidden="true">{letter(row.storeName)}</i><bdi>{row.storeName}</bdi></span>
              <span><small>{names.kind}</small>{word(kindWords[row.kind], lang)}</span>
              <span><small>{names.sent}</small><When at={row.sentAt} lang={lang} /></span>
              {waiting && <span><small>{names.waited}</small>{waited(row.sentAt, now, lang)}</span>}
              <span className={css.act}><a className={css.open} href={"/staff/applications/" + row.id} aria-label={`${action}: ${row.storeName}`}>{action}</a></span>
            </li>
          );
        })}
      </ul>
      {(more || trouble) && <div className={css.more}>
        <p ref={message} tabIndex={-1} role={trouble ? "alert" : "status"}>{trouble ? troubleWords(trouble, lang) : t("توجد طلبات أحدث لم تظهر بعد.", "There are newer applications that are not shown yet.")}</p>
        {trouble === "signed_out" ? <a className={css.second} href={signInAddress(listAddress(status))}>{t("تسجيل الدخول", "Sign in")}</a>
          : trouble === "other_account" ? <a className={css.second} href="">{t("حمّل الصفحة من جديد", "Load the page again")}</a>
          : trouble !== "denied" && <button type="button" className={css.second} aria-disabled={busy || undefined} onClick={showNext}>{busy ? t("جارٍ التحميل…", "Loading…") : t("عرض التالي", "Show the next ones")}</button>}
      </div>}
    </div>
  );
}

export const signInAddress = (here: string) => "/sign-in?next=" + encodeURIComponent(here);
export function troubleWords(trouble: "denied" | "signed_out" | "other_account" | "failed", lang: Locale) {
  const t = say(lang);
  return {
    denied: t("لم تعد لديك هذه الصلاحية.", "You no longer have this right."),
    signed_out: t("انتهت جلستك. سجّل الدخول من جديد.", "Your session has ended. Sign in again."),
    other_account: t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "Another account is signed in on this browser now."),
    failed: t("تعذّر تحميل البقية. حاول مرة أخرى.", "The others did not load. Try again."),
  }[trouble];
}
