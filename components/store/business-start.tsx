"use client";
// "Your application" of a supplier, a factory and an investor. The look is that of the vendor's first page (vendor-start.tsx), and the
// documents are the vendor's own panel: Souqak asks all four for the same things.
import { useRef, useState } from "react";
import {
  afterBegin, beginApplication, detailPage, homePage, listingPage, mayChange, startPage, wantsDocuments,
  type BusinessKind, type BusinessScreen, type BusinessStart, type Detail,
} from "../../lib/business-start";
import type { Locale, Text } from "../../lib/catalog";
import { moment } from "../../lib/staff-applications";
import type { Failure } from "../../lib/vendor-documents";
import { MenuIcon, type MenuIconName } from "./dashboard-icons";
import { ApplyAgain, VendorDocuments } from "./vendor-documents";
import start from "./vendor-start.module.css";
import css from "./business-start.module.css";

type Say = (ar: string, en: string) => string;
const say = (lang: Locale): Say => (ar, en) => lang === "ar" ? ar : en;

const titles: Record<BusinessKind, Text> = {
  supplier: { ar: "طلبك كمورّد", en: "Your supplier application" },
  factory: { ar: "طلبك كمصنع", en: "Your factory application" },
  investor: { ar: "طلبك كمستثمر", en: "Your investor application" },
};
export const startTitle = (kind: BusinessKind) => titles[kind];

const Label = ({ kind = "", children }: { kind?: "" | "good" | "care" | "bad" | "now"; children: React.ReactNode }) =>
  <span className={start.label + (kind && " " + start[kind])}>{children}</span>;

type Row = { title: string; text: string; mark: "done" | "now" | "wait" | "lock" | "bad" | "number"; label?: React.ReactNode; href?: string | null };
const marks = { done: "check", wait: "clock", lock: "lock", bad: "info" } as const satisfies Record<string, MenuIconName>;

/** Every step of the application, always the same ones. A row is a link only while the person may change it. */
function rowsOf(own: BusinessStart, t: Say): Row[] {
  const { kind, phase, entered, listing, store } = own, open = mayChange(own), approved = phase === "approved";
  const done = <Label kind="good">{t("تمت", "Done")}</Label>, now = <Label kind="now">{t("الخطوة التالية", "Next step")}</Label>;
  // Only the first step without anything is the next one.
  let given = false;
  const detail = (name: Detail, title: string, text: string): Row => {
    // The page of the first step makes the account. Somebody who has one goes there only when it is still empty.
    const href = open && (name !== "person" || !entered.person) ? detailPage(kind, name) : null;
    if (entered[name]) return { title, text, mark: "done", label: done, href };
    const next = open && !given;
    given ||= next;
    return { title, text, mark: next ? "now" : "number", label: next ? now : undefined, href: next ? href : null };
  };
  const rows: Row[] = [
    detail("person", t("بياناتك", "Your details"), t("اسمك ورقم جوالك.", "Your name and your phone number.")),
    detail("activities", t("نشاطك", "Your activity"), t("المجالات التي تعمل فيها.", "The fields you work in.")),
    detail("store", t("اسم نشاطك ورابطه", "Business name and link"), own.name ? t(`الاسم: ${own.name.ar}`, `Name: ${own.name.en}`) : t("الاسم الذي يراه الآخرون.", "The name others see.")),
    detail("address", t("عنوانك", "Your address"), t("مكان نشاطك في السعودية.", "Where your business is in Saudi Arabia.")),
  ];
  const papers = { title: t("موافقة سوقك على مستنداتك", "Souqak approves your documents") };
  rows.push(({
    draft: { ...papers, text: t("ترسلها هنا بعد بياناتك.", "You send them here after your details."), ...(own.next === null ? { mark: "now", label: now } : { mark: "number" }) },
    checking: { ...papers, text: t("أرسلتها. ننتظر نتيجة المراجعة.", "Sent. The result of the check is not out yet."), mark: "wait", label: <Label kind="care">{t("قيد المراجعة", "In review")}</Label> },
    correction: { ...papers, text: t("طلبك يحتاج إلى تصحيح.", "Your application needs a correction."), mark: "now", label: <Label kind="care">{t("تحتاج إلى تصحيح", "Needs a correction")}</Label> },
    refused: { ...papers, text: t("لم توافق سوقك على طلبك.", "Souqak did not approve your application."), mark: "bad", label: <Label kind="bad">{t("لم تتم الموافقة", "Not approved")}</Label> },
    approved: { ...papers, text: t("وافقت سوقك على طلبك.", "Souqak approved your application."), mark: "done", label: <Label kind="good">{t("تمت الموافقة", "Approved")}</Label> },
  } satisfies Record<BusinessStart["phase"], Row>)[phase]);

  const others = kind === "supplier" ? t("التجار", "Merchants") : t("المورّدون", "Suppliers"), title = t("الظهور في الدليل", "Being listed");
  if (kind !== "investor" && !approved) rows.push({ title, text: t(`${others} يجدونك بعد الموافقة على طلبك.`, `${others} find you after your application is approved.`), mark: "lock", label: <Label>{t("مقفلة", "Locked")}</Label> });
  // Without the right to see it, nothing is said about it.
  else if (listing && store) rows.push({ title, ...(
    listing.stopped ? { text: t("أوقفت سوقك ظهورك في الدليل. تواصل معنا.", "Souqak stopped your listing. Contact us."), mark: "bad" as const, label: <Label kind="bad">{t("موقوف", "Stopped")}</Label> }
      : listing.listed ? { text: t(`${others} يجدونك في الدليل.`, `${others} find you in the directory.`), mark: "done" as const, label: done }
        : { text: listing.missing ? t("أكمل ملفك العام، ثم وافق على الظهور.", "Complete your public profile, then agree to be listed.") : t("ملفك العام مكتمل. وافق على الظهور.", "Your public profile is complete. Agree to be listed."), mark: "now" as const, label: now }),
    href: listingPage(kind, store) });
  return rows;
}

function Steps({ lang, own }: { lang: Locale; own: BusinessStart }) {
  const t = say(lang), rows = rowsOf(own, t), done = rows.filter(({ mark }) => mark === "done").length;
  return (
    <section className={start.card + " " + start.box} aria-labelledby="steps">
      <div className={start.boxHead}><h2 id="steps">{t("خطوات طلبك", "The steps of your application")}</h2><span>{t(`تمت ${done} من ${rows.length}`, `${done} of ${rows.length} done`)}</span></div>
      <div className={start.bar} aria-hidden="true"><i style={{ inlineSize: `${done / rows.length * 100}%` }} /></div>
      <ol className={start.steps}>
        {rows.map(({ title, text, mark, label, href }, n) => {
          const inside = <>
            <span className={start.dot + " " + start[mark]} aria-hidden="true">{mark in marks ? <MenuIcon name={marks[mark as keyof typeof marks]} size={16} width={1.5} /> : n + 1}</span>
            <span className={start.words}><b>{title}</b><span><bdi>{text}</bdi></span></span>{label}
            {href && <MenuIcon name="next" className={start.turn} />}
          </>;
          return <li key={n}>{href ? <a className={start.row} href={href}>{inside}</a> : <div className={start.row}>{inside}</div>}</li>;
        })}
      </ol>
    </section>
  );
}

/** One card with the one thing to do or to know now. */
function Lead({ lang, own }: { lang: Locale; own: BusinessStart }) {
  const t = say(lang), { kind, phase, next, sentAt, store } = own;
  const go = (words: string, href: string) => <a className={`${start.button} ${start.main}`} href={href}>{words}<MenuIcon name="arrow" className={start.turn} /></a>;
  const card = (title: string, text: React.ReactNode, action: React.ReactNode) =>
    <section className={`${start.card} ${start.lead} ${start.alone}`}><div><h2>{title}</h2><p>{text}</p>{action}</div></section>;
  if (phase === "checking") {
    const sent = sentAt ? moment(sentAt, lang) : null;
    return card(t("تم إرسال طلبك", "Your request has been sent"), <>{t("نراجع طلبك ومستنداتك. تظهر النتيجة في هذه الصفحة.", "We are checking your application and documents. The result appears on this page.")}
      {sent && <span className={css.sent}>{t("أُرسل في", "Sent on")} <bdi>{sent.day}</bdi>، <bdi>{sent.time}</bdi></span>}</>, <Label kind="care">{t("قيد المراجعة", "In review")}</Label>);
  }
  if (phase === "approved") return card(t("وافقت سوقك على طلبك", "Souqak approved your application"),
    kind === "investor" ? t("لوحة المستثمر مفتوحة لك.", "Your investor dashboard is open.") : t("لوحة التحكم مفتوحة لك.", "Your dashboard is open."), store && go(t("افتح لوحة التحكم", "Open your dashboard"), homePage(kind, store)));
  return card(t("أكمل التسجيل", "Finish registering"), t("ما أدخلته محفوظ. أكمل بياناتك، ثم أرسل مستنداتك من هذه الصفحة.", "What you entered is saved. Finish your details, then send your documents from this page."), next && go(t("أكمل التسجيل", "Finish registering"), next));
}

export function BusinessApplication({ lang, own }: { lang: Locale; own: BusinessStart }) {
  const { kind, account, application } = own, title = titles[kind][lang], here = startPage(kind);
  // The panel for documents and the one for applying again bring a heading of the page with them.
  const panel = application && (wantsDocuments(own) ? <VendorDocuments lang={lang} account={account} application={application} own={here} />
    : own.phase === "refused" ? <ApplyAgain lang={lang} account={account} reason={application.reason} own={here} /> : null);
  return (
    <div className={start.page + " " + css.page}>
      {panel ? <p className={css.eyebrow}>{title}</p> : <div className={start.head}><h1>{title}</h1>{own.name && <p><bdi>{own.name[lang]}</bdi></p>}</div>}
      <div className={start.stack}>{panel || <Lead lang={lang} own={own} />}<Steps lang={lang} own={own} /></div>
    </div>
  );
}

const beginWords = ({ code }: Failure, t: Say) => {
  switch (code) {
    case "signed_out": return t("انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", "Your session has ended. Sign in, then try again.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح. حدّث الصفحة.", "Another account is signed in on this browser now. Reload the page.");
    case "denied": return t("ليست لديك صلاحية لتقديم طلب.", "Your account does not have the right to apply.");
    // Pressing again is safe: the server answers with the application that is open.
    case "unconfirmed": return t("انقطع الاتصال. اضغط مرة أخرى، ولن يُنشأ طلبان.", "The connection broke. Press again. It never makes two applications.");
    default: return t("تعذّر بدء الطلب الآن. حاول مرة أخرى.", "The application could not be started just now. Try again.");
  }
};

function Begin({ lang, kind, account }: { lang: Locale; kind: BusinessKind; account: string }) {
  const t = say(lang), [busy, setBusy] = useState(false), [trouble, setTrouble] = useState<Failure | null>(null);
  const working = useRef(false);
  const words = { supplier: t("سجّل كمورّد", "Register as a supplier"), factory: t("سجّل كمصنع", "Register as a factory"), investor: t("سجّل كمستثمر", "Register as an investor") }[kind];
  async function begin() {
    // A second press comes before the screen shows the first one.
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setTrouble(null);
    const answer = await beginApplication(account, kind);
    if (answer.ok) return location.assign(afterBegin(answer.value));
    if (answer.code === "signed_out") return location.assign("/sign-in?next=" + encodeURIComponent(startPage(kind)));
    setTrouble(answer);
    setBusy(false);
    working.current = false;
  }
  return (
    <>
      <button type="button" className={`${start.button} ${start.main}`} aria-disabled={busy || undefined} onClick={() => void begin()}>{busy ? t("جارٍ البدء…", "Starting…") : words}</button>
      <div role="alert">{trouble && <p className={css.trouble}>{beginWords(trouble, t)}</p>}</div>
    </>
  );
}

const kindNames: Record<string, Text> = { vendor: { ar: "كتاجر", en: "as a merchant" }, supplier: { ar: "كمورّد", en: "as a supplier" }, factory: { ar: "كمصنع", en: "as a factory" }, investor: { ar: "كمستثمر", en: "as an investor" } };

/** Every reason why there is no application to show, and the choice between several businesses. */
export function BusinessNotice({ lang, kind, screen }: { lang: Locale; kind: BusinessKind; screen: Exclude<BusinessScreen, { kind: "open" | "signed_out" }> }) {
  const t = say(lang), what = screen.kind;
  const [icon, title, text] = ({
    closed: ["info", t("التسجيل غير متاح هنا بعد", "Registering is not available here yet"), ""],
    failed: ["info", t("تعذّر تحميل طلبك", "Your application did not load"), t("ما حفظته ما زال موجودًا. حاول مرة أخرى.", "What you saved is still there. Try again.")],
    denied: ["lock", t("ليس لديك إذن لرؤية هذه الصفحة", "You do not have permission for this page"), t("اطلب الإذن من مالك الحساب.", "Ask the owner of the account for permission.")],
    none: ["store", { supplier: t("لم تقدّم طلبًا كمورّد بعد", "You have not applied as a supplier yet"), factory: t("لم تقدّم طلبًا كمصنع بعد", "You have not applied as a factory yet"), investor: t("لم تقدّم طلبًا كمستثمر بعد", "You have not applied as an investor yet") }[kind],
      { supplier: t("وفّر منتجاتك للتجار على سوقك.", "Supply your products to merchants on Souqak."), factory: t("صنّع منتجات المورّدين على سوقك.", "Make products for suppliers on Souqak."), investor: t("اطّلع على أرقام المتاجر التي وافقت على مشاركتها مع المستثمرين.", "See the figures of stores that agreed to share them with investors.") }[kind]
        + " " + t("نراجع بياناتك ومستنداتك أولًا.", "We check your details and documents first.")],
    elsewhere: ["info", t("لديك طلب مفتوح من نوع آخر", "You have an open application of another kind"),
      screen.kind === "elsewhere" ? t(`قدّمت طلبًا ${kindNames[screen.other].ar}. يمكنك تقديم طلب جديد بعد أن ينتهي.`, `You applied ${kindNames[screen.other].en}. You can apply again once that one is decided.`) : ""],
    shut: ["store", t("حسابك التجاري مغلق حاليًا", "Your business is closed at the moment"), t("لا يمكن تغيير شيء فيه الآن.", "Nothing in it can be changed now.")],
    choose: ["store", t("اختر الحساب", "Choose the account"), ""],
  } satisfies Record<typeof what, [MenuIconName, string, string]>)[what];
  const link = (words: string, href: string, look: "main" | "edge") => <a className={`${start.button} ${start[look]}`} href={href}>{words}</a>;
  return (
    <div className={start.page + " " + css.page}>
      <section className={start.card + " " + start.say} role={what === "failed" ? "alert" : undefined}>
        <span className={start.round} aria-hidden="true"><MenuIcon name={icon} size={24} /></span>
        <h1>{title}</h1>{text && <p>{text}</p>}
        <div>
          {screen.kind === "choose" ? screen.stores.map(({ id, name }) => <a className={`${start.button} ${start.edge}`} key={id} href={`${startPage(kind)}?store=${encodeURIComponent(id)}`}><bdi>{name[lang]}</bdi></a>)
            : screen.kind === "none" ? <Begin lang={lang} kind={kind} account={screen.account} />
              : screen.kind === "elsewhere" ? link(t("افتح ذلك الطلب", "Open that application"), startPage(screen.other), "main")
                : what === "failed" ? link(t("حاول مرة أخرى", "Try again"), "", "main") : link(t("العودة إلى الصفحة الرئيسية", "Back to the home page"), "/", "edge")}
        </div>
      </section>
    </div>
  );
}

/** Grey blocks in the shape of the page, while the server reads. */
export function BusinessLoading({ lang, kind }: { lang: Locale; kind: BusinessKind }) {
  const bone = (blockSize: number, inlineSize: string) => <i className={start.bone} style={{ blockSize, inlineSize }} />;
  return (
    <div className={start.page + " " + css.page}>
      <div className={start.head}><h1>{titles[kind][lang]}</h1></div>
      <p className="spoken" role="status">{say(lang)("جارٍ التحميل", "Loading")}</p>
      <div className={start.stack} aria-hidden="true">
        <div className={`${start.card} ${start.lead} ${start.alone}`}><div className={start.stack}>{bone(24, "40%")}{bone(16, "90%")}{bone(48, "150px")}</div></div>
        <div className={start.card + " " + start.box}>{bone(20, "30%")}{[1, 2, 3, 4, 5].map(n => <div className={start.row} key={n}>{bone(32, "32px")}<span className={start.words}>{bone(14, "40%")}{bone(12, "65%")}</span></div>)}</div>
      </div>
    </div>
  );
}
