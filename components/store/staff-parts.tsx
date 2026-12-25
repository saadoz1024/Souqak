"use client";
import { Check, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, Clock, Star, TriangleAlert, UserRound, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import type { Locale } from "../../lib/catalog";
import { pageNumbers } from "../../lib/search-results";
import { say } from "../../lib/staff-applications";
import { inWords, needsRefresh, staffPlaces, staffStart, troubleText, type Answer, type PlaceKey, type Refused } from "../../lib/staff-pages";
import { MenuIcon, type MenuIconName } from "./dashboard-icons";
import shared from "./products.module.css";
import { moved, openForm, openQuestion } from "./question";
import { signInAddress } from "./staff-applications";
import css from "./staff-applications.module.css";
import own from "./staff-parts.module.css";

// What the pages of Souqak's team share. The look is that of the approved pages for store applications.

export function StaffHead({ lang, place }: { lang: Locale; place: PlaceKey | "start" }) {
  const { name, text } = place === "start" ? staffStart : staffPlaces[place];
  return <div className={css.head}><h1>{inWords(name, lang)}</h1><p>{inWords(text, lang)}</p></div>;
}

const placeIcons: Record<PlaceKey | "start", MenuIconName | null> = { start: "home", applications: "store", listings: "box", providers: "services", bookings: null, reviews: null, content: "web", people: "users", money: "wallet" };
const placeIconsNow: Partial<Record<PlaceKey | "start", MenuIconName>> = { start: "homeOn", applications: "storeOn" };
/** The picture of a place, in the menu and on the start page. `now`: the menu entry of the page that is open. */
export function PlaceIcon({ place, size = 20, now = false }: { place: PlaceKey | "start"; size?: number; now?: boolean }) {
  const name = (now && placeIconsNow[place]) || placeIcons[place];
  return name ? <MenuIcon name={name} size={size} /> : <Star size={size} strokeWidth={1.25} aria-hidden="true" />;
}

export type Tab = { href: string; words: string; now: boolean };
/** Links, because each list has an address of its own. `small`: a choice inside a list. */
export function Tabs({ label, tabs, small = false }: { label: string; tabs: Tab[]; small?: boolean }) {
  return <nav className={small ? own.chips : css.tabs} aria-label={label}>{tabs.map(({ href, words, now }) => <a key={href} href={href} aria-current={now ? "page" : undefined}>{words}</a>)}</nav>;
}

const icons = { done: CircleCheck, person: UserRound, clock: Clock, warning: TriangleAlert };
/** In place of a list: nothing is there, or it cannot be shown. */
export function Nothing({ icon = "done", title, text, alert = false, children }: { icon?: keyof typeof icons; title: string; text?: string; alert?: boolean; children?: React.ReactNode }) {
  const Icon = icons[icon];
  return <div className={css.empty}><span className={css.round}><Icon size={24} strokeWidth={1.5} aria-hidden="true" /></span>
    <div role={alert ? "alert" : undefined}><h2>{title}</h2>{text && <p>{text}</p>}</div>{children}</div>;
}
export function Denied({ lang }: { lang: Locale }) {
  const t = say(lang);
  return <Nothing icon="person" title={t("ليست لديك صلاحية لهذه الصفحة", "You do not have the right to see this page")} text={t("اطلب الصلاحية من مسؤول فريق سوقك.", "Ask the person who manages Souqak's team for it.")} />;
}
export function Failed({ lang }: { lang: Locale }) {
  const t = say(lang), router = useRouter(), [busy, start] = useTransition();
  return (
    <Nothing icon="clock" alert title={t("تعذّر تحميل هذه القائمة", "This list did not load")} text={t("لم يتغيّر أي شيء. حاول مرة أخرى بعد قليل.", "Nothing changed. Try again in a moment.")}>
      <button type="button" className={css.second} aria-disabled={busy || undefined} onClick={() => { if (!busy) start(() => router.refresh()); }}>{busy ? t("جارٍ التحميل…", "Loading…") : t("إعادة المحاولة", "Try again")}</button>
    </Nothing>
  );
}
export function Loading({ lang }: { lang: Locale }) {
  return (
    <div className={css.list + " " + css.rows} aria-busy="true">
      <p className="spoken" role="status">{say(lang)("جارٍ التحميل", "Loading")}</p>
      <ul aria-hidden="true">{[0, 1, 2, 3, 4].map(n => <li className={css.row} key={n}>{[70, 50, 80, 50, 60].map((width, i) => <span key={i}><i className={css.bar} style={{ inlineSize: width + "%" }} /></span>)}</li>)}</ul>
    </div>
  );
}

/** One write at a time: a second press while the first is on its way does nothing. After it the server's own list is read again. */
export function useWork() {
  const router = useRouter(), running = useRef(false), region = useRef<HTMLDivElement>(null);
  /** Which press is on its way, and where the last one was refused. */
  const [busy, setBusy] = useState<string | null>(null), [refused, setRefused] = useState<{ at: string; answer: Refused } | null>(null);
  const [said, setSaid] = useState<string | null>(null), [refreshing, refresh] = useTransition();
  const reload = () => { if (!refreshing) refresh(() => router.refresh()); };
  const loads = useRef(false);
  // The new list is here, so what was wrong with the old one is over. Another button may lie under the finger now, or the same one with another meaning.
  useEffect(() => {
    if (loads.current && !refreshing) { setRefused(null); moved(); }
    loads.current = refreshing;
  }, [refreshing]);

  /** Answers whether it was saved. `done` gives the sentence that says so. `stay`: the pressed button stays on the page, so the keyboard stays there too. */
  async function work<T>(at: string, call: () => Promise<Answer<T>>, done: (value: T) => string, stay = false): Promise<boolean> {
    if (running.current || refreshing) return false;
    running.current = true;
    setBusy(at);
    setRefused(null);
    setSaid(null);
    const answer = await call();
    running.current = false;
    setBusy(null);
    if (!answer.ok) { setRefused({ at, answer }); return false; }
    setSaid(done(answer.value));
    reload();
    // A question that closes gives the keyboard back to its button first, and that button may leave with the old list.
    if (!stay) requestAnimationFrame(() => { region.current?.focus(); region.current?.scrollIntoView({ block: "nearest" }); });
    return true;
  }
  return { work, busy, refused, said, refreshing, reload, region, blocked: busy !== null || refreshing, forget: () => setRefused(null) };
}
export type Work = ReturnType<typeof useWork>;

/** What was just saved. It is always on the page, so that a screen reader hears the sentence when it comes. */
export const Said = ({ work }: { work: Work }) => (
  <div ref={work.region} tabIndex={-1} className={css.notes} role="status">
    {work.said && <div className={css.note} data-kind="good"><Check size={22} strokeWidth={1.5} aria-hidden="true" /><div><p>{work.said}</p></div></div>}
  </div>
);

/** Why something was not saved, and what helps. `at`: the press it belongs to, or its beginning. */
export function Problem({ lang, work, at, here }: { lang: Locale; work: Work; at: string; here: string }) {
  if (!work.refused?.at.startsWith(at)) return null;
  const t = say(lang), { trouble } = work.refused.answer;
  return (
    <div className={css.problem} role="alert"><p className={css.error}>{troubleText(trouble, lang)}</p>
      {trouble === "signed_out" && <a href={signInAddress(here)}>{t("تسجيل الدخول", "Sign in")}</a>}
      {trouble === "other_account" && <a href="">{t("حمّل الصفحة من جديد", "Load the page again")}</a>}
      {needsRefresh(trouble) && <button type="button" className={css.open} aria-disabled={work.refreshing || undefined} onClick={work.reload}>{work.refreshing ? t("جارٍ التحديث…", "Refreshing…") : t("تحديث القائمة", "Refresh the list")}</button>}
    </div>
  );
}

/** A question, or with `form` something to read or fill in. Put it on the page when it is wanted: it opens by itself, and `closed` takes it away. */
export function Window({ lang, title, text, form = false, closed, children }: {
  lang: Locale; title: React.ReactNode; text?: React.ReactNode; form?: boolean; closed: () => void; children: (close: () => void) => React.ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null), id = useId(), close = () => box.current?.close();
  useEffect(() => { if (!box.current!.open) (form ? openForm : openQuestion)(box.current!); }, [form]);
  return (
    <dialog ref={box} className={css.question + (form ? " " + own.wide : "")} aria-labelledby={id + "title"} aria-describedby={text ? id + "text" : undefined} onClose={closed}>
      {/* In a form the keyboard starts here, at the top, and not on a button that saves. */}
      {form ? <div className={own.top}><h2 id={id + "title"}>{title}</h2><button type="button" data-safe className={own.close} aria-label={say(lang)("إغلاق", "Close")} onClick={close}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button></div>
        : <h2 id={id + "title"}>{title}</h2>}
      {text && <p id={id + "text"}>{text}</p>}
      {children(close)}
    </dialog>
  );
}

export type Fact = [name: string, value: React.ReactNode, wide?: boolean];
export const Facts = ({ list }: { list: Fact[] }) => <dl className={css.facts}>{list.map(([name, value, wide]) => <div key={name} data-wide={wide || undefined}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;

/** Above it a sentence, in it the reason somebody reads later. The window stays open until it is saved, so nothing typed is lost. */
export function ReasonField({ lang, label, help, most, value, change, empty, wrong, busy }: {
  lang: Locale; label: string; help: string; most: number; value: string; change: (value: string) => void; empty: boolean; wrong: boolean; busy: boolean;
}) {
  const id = useId(), field = useRef<HTMLTextAreaElement>(null), t = say(lang);
  useEffect(() => { if (empty || wrong) field.current?.focus(); }, [empty, wrong]);
  return (
    <div className={css.field}>
      <label htmlFor={id}>{label}</label>
      <textarea id={id} ref={field} dir="auto" value={value} maxLength={most} readOnly={busy} aria-invalid={empty || wrong || undefined} aria-describedby={id + "help"} onChange={event => change(event.target.value)} />
      <div id={id + "help"}>{(empty || wrong) && <p className={css.error} role="alert">{empty ? t("اكتب السبب أولًا.", "Write the reason first.") : t("لا يمكن حفظ هذا النص. احذف الرموز غير المعتادة وتأكد من طوله.", "This text cannot be saved. Take out unusual signs and check its length.")}</p>}
        <p className={own.help}>{help}</p></div>
    </div>
  );
}

/** `busy`: a press does nothing for now, but the keyboard keeps its place. `disabled`: this person may never use it here. */
export function Switch({ on, label, describedBy, disabled = false, busy = false, change }: { on: boolean; label: string; describedBy?: string; disabled?: boolean; busy?: boolean; change: () => void }) {
  return <span className={shared.page + " " + own.switch}><input type="checkbox" role="switch" checked={on} aria-label={label} aria-describedby={describedBy} disabled={disabled} aria-disabled={busy || undefined} onChange={() => { if (!busy) change(); }} /></span>;
}

type FieldProps = { id: string; "aria-invalid"?: true; "aria-describedby"?: string };
/** A name above one field, and under it what is wrong with it and what helps. `half`: two of them stand side by side where there is room. */
export function Field({ label, help, error, half = false, children }: { label: string; help?: React.ReactNode; error?: string | null; half?: boolean; children: (field: FieldProps) => React.ReactNode }) {
  const id = useId(), told = !!(help || error);
  return (
    <div className={own.field} data-half={half || undefined}>
      <label htmlFor={id}>{label}</label>
      {children({ id, ...(error && { "aria-invalid": true }), ...(told && { "aria-describedby": id + "help" }) })}
      {told && <div id={id + "help"}>{error && <p className={css.error}>{error}</p>}{help && <p className={own.help}>{help}</p>}</div>}
    </div>
  );
}
export const Choice = (props: React.ComponentProps<"select">) => <span className={own.choice}><select {...props} /><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></span>;

/** After a refused form the keyboard goes to the first field that needs repair. `refusal` is a new object each time. */
export function useFirstWrong<T extends HTMLElement>(refusal: object | null) {
  const form = useRef<T>(null);
  useEffect(() => { if (refusal) form.current?.querySelector<HTMLElement>("[aria-invalid]")?.focus(); }, [refusal]);
  return form;
}

/** Links to the other pages of a list. Without a second page nothing is needed. */
export function Pages({ lang, page, size, total, to }: { lang: Locale; page: number; size: number; total: number; to: (page: number) => string }) {
  const pages = Math.ceil(total / size), t = say(lang);
  if (pages < 2) return null;
  const [Before, After] = lang === "ar" ? [ChevronRight, ChevronLeft] : [ChevronLeft, ChevronRight];
  const step = (n: number, words: React.ReactNode) => n < 1 || n > pages ? <a className={shared.step} role="link" aria-disabled="true">{words}</a> : <a className={shared.step} href={to(n)}>{words}</a>;
  return (
    <div className={shared.pager + " " + own.pager}>
      <p>{t(`الصفحة ${page} من ${pages}`, `Page ${page} of ${pages}`)}</p>
      <nav aria-label={t("الصفحات", "Pages")}>
        {step(page - 1, <><Before size={16} aria-hidden="true" /><span>{t("السابق", "Previous")}</span></>)}
        {pageNumbers(page, pages).map((n, i) => !n ? <span key={"dots" + i} aria-hidden="true">…</span>
          : <a key={n} className={shared.num} href={to(n)} aria-current={n === page ? "page" : undefined} aria-label={t("صفحة ", "Page ") + n}>{n}</a>)}
        {step(page + 1, <><span>{t("التالي", "Next")}</span><After size={16} aria-hidden="true" /></>)}
      </nav>
    </div>
  );
}
