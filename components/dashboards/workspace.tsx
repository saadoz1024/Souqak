"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Boxes,
  ChartNoAxesColumn,
  Factory as FactoryIcon,
  Globe2,
  Search,
  Store,
} from "lucide-react";
import { Directory } from "./directory";
import { RoleHome } from "./role-home";
import Vendor from "./vendor";
import Supplier from "./supplier";
import Investor from "./investor";
import Factory from "./factory";
import { restartSession, run, sessionState, watchSession } from "./session";
import Drawer, { useRecordTrigger } from "./drawer";
import { InvestorClosedNotice } from "./investor-closed-notice";
import type { StoredWatchlistScope } from "./investor-stored-watchlist";
import { DashboardLanguage } from "./dashboard-language";
import type { DashboardProps } from "./contract";

const screens = {
  vendor: {
    view: Vendor,
    icon: Store,
    ar: "لوحة التاجر",
    en: "Vendor dashboard",
    section: { ar: "المنتجات", en: "Products" },
    task: ["مراجعة المنتج ونشره", "Review and publish a product"],
  },
  supplier: {
    view: Supplier,
    icon: Boxes,
    ar: "لوحة المورّد",
    en: "Supplier dashboard",
    section: { ar: "الطلبات", en: "Orders" },
    task: [
      "حالة الطلب والمستند المرتبط",
      "Order status and document reference",
    ],
  },
  investor: {
    view: Investor,
    icon: ChartNoAxesColumn,
    ar: "لوحة المستثمر",
    en: "Investor dashboard",
    section: { ar: "عدد الطلبات", en: "Order count" },
    task: ["عدد طلبات المنشأة", "Business order count"],
  },
  factory: {
    view: Factory,
    icon: FactoryIcon,
    ar: "لوحة المصنع",
    en: "Factory dashboard",
    section: { ar: "طلبات التصنيع", en: "Production requests" },
    task: [
      "طلب التصنيع وصلاحية المرفق",
      "Production status and attachment access",
    ],
  },
};
type Lang = DashboardProps["lang"];
type Area = keyof typeof screens | "home";

function SessionRecovery({
  area,
  lang,
}: {
  area: keyof typeof screens;
  lang: Lang;
}) {
  const ar = lang === "ar";
  const [open, setOpen] = useState(area !== "investor");
  const trigger = useRecordTrigger(open);
  const recovery = useRef<HTMLButtonElement>(null);
  const unavailable = {
    vendor: ar ? "المنتج غير متاح" : "Product unavailable",
    supplier: ar ? "هذا المحتوى غير متاح." : "Content unavailable",
    factory: ar ? "الطلب غير متاح" : "Request unavailable",
    investor: ar ? "عدد الطلبات غير متاح" : "Order count unavailable",
  };
  const label = ar ? "بدء جلسة تجريبية جديدة" : "Start a new demo session";
  const title = {
    vendor: ar ? "تفاصيل المنتج" : "Product details",
    supplier: ar ? "حالة الطلب" : "Order status",
    factory: ar ? "حالة طلب التصنيع" : "Production request status",
    investor: screens.investor[lang],
  }[area];
  useEffect(() => {
    recovery.current?.focus();
  }, []);
  const notice = (
    <div className="dash-recovery">
      <div role="alert">
        <h2>{unavailable[area]}</h2>
        <p id="session-info">
          {ar
            ? "تعذّر التحقق من الجلسة. لن تتكرر أي عملية سابقة تلقائيًا."
            : "This session could not be verified. Previous actions will not be repeated."}
        </p>
      </div>
      <button
        type="button"
        ref={recovery}
        data-testid="restart-session"
        aria-describedby="session-info"
        onClick={restartSession}
      >
        {label}
      </button>
    </div>
  );
  return (
    <>
      <h1>{title}</h1>
      {area === "investor" ? (
        notice
      ) : open ? (
        <Drawer title={title} lang={lang} onClose={() => setOpen(false)}>
          {notice}
        </Drawer>
      ) : (
        <div className="dash-recovery">
          <button
            type="button"
            data-testid="open-record"
            ref={trigger}
            onClick={restartSession}
          >
            {label}
          </button>
        </div>
      )}
    </>
  );
}

function Dashboard({
  area,
  lang,
  overview = false,
}: {
  area: keyof typeof screens;
  lang: Lang;
  overview?: boolean;
}) {
  const status = useSyncExternalStore(
    watchSession,
    sessionState,
    () => "active",
  );
  const last = useRef(status);
  useEffect(() => {
    if (status === "active" && last.current !== "active") {
      if (overview) document.getElementById("workspace")?.focus();
      else if (area === "investor")
        document.getElementById("order-summary")?.focus();
      else if (document.activeElement === document.body)
        document
          .querySelector<HTMLElement>(
            "dialog[open] button, #workspace [aria-haspopup='dialog']",
          )
          ?.focus();
    }
    last.current = status;
  }, [status, area, overview]);
  const View = screens[area].view;
  return status === "blocked" ? (
    <SessionRecovery area={area} lang={lang} />
  ) : (
    <>
      {status === "checking" && (
        <p role="status">
          {lang === "ar" ? "جارٍ التحقق من الجلسة…" : "Checking session…"}
        </p>
      )}
      <div hidden={status === "checking"}>
        {overview ? (
          <RoleHome
            area={area}
            lang={lang}
            recordLabel={screens[area].task[lang === "ar" ? 0 : 1]}
          />
        ) : (
          <View lang={lang} run={run} />
        )}
      </div>
    </>
  );
}

export default function Workspace({
  area,
  overview = false,
  appearance = false,
  closed,
  notifications = false,
  stored = false,
  initialLang,
}: {
  area: Area;
  overview?: boolean;
  appearance?: boolean;
  /** The notice in place of the investor's samples. `messages`: this person may read messages. */
  closed?: { messages: boolean; watchlist?: StoredWatchlistScope };
  notifications?: boolean;
  /** For the list of dashboards: the accounts' database is there. */
  stored?: boolean;
  initialLang?: Lang;
}) {
  const [lang, setLang] = useState<Lang>(initialLang ?? "ar");
  const [compact, setCompact] = useState(false);
  const [mounted, setMounted] = useState(false);
  const ar = lang === "ar";
  const selected = area === "home" ? null : screens[area];
  const title = selected
    ? selected[lang]
    : ar
      ? "معاينة محلية"
      : "Local preview";
  function language(next: Lang) {
    document.documentElement.lang = next;
    document.documentElement.dir = next === "ar" ? "rtl" : "ltr";
    setLang(next);
  }
  useEffect(() => {
    if (initialLang) language(initialLang);
    else if (document.cookie.split("; ").includes("souqak-lang=en")) language("en");
    const phone = window.matchMedia("(max-width: 700px)");
    const sync = () => setCompact(phone.matches);
    sync();
    setMounted(true);
    phone.addEventListener("change", sync);
    return () => phone.removeEventListener("change", sync);
  }, [initialLang]);
  useEffect(() => {
    document.title = title + (ar ? " | سوقك" : " | Souqak");
  }, [ar, title]);
  function toggleLanguage() {
    const next = ar ? "en" : "ar";
    language(next);
    document.cookie =
      "souqak-lang=" + next + "; Path=/; SameSite=Lax; Max-Age=31536000";
  }
  const toggle = (
    <button
      className="dash-lang"
      data-testid="language"
      disabled={!mounted}
      type="button"
      lang={ar ? "en" : "ar"}
      onClick={toggleLanguage}
    >
      <Globe2 size={18} aria-hidden="true" />
      {ar ? "English" : "العربية"}
    </button>
  );
  return (
    <>
      <a href="#workspace" className="dash-skip">
        {ar ? "تخطّ إلى المحتوى" : "Skip to content"}
      </a>
      <header className="dash-bar">
        <div>
          {area === "factory" && overview ? (
            <button className="dash-brand dash-brand-unavailable" type="button" disabled>
              <img src="/design/logo.svg" alt={ar ? "سوقك" : "Souqak"} width="115" height="40" />
              <span>{ar ? "الرابط غير متاح" : "Link unavailable"}</span>
            </button>
          ) : (
            <a
              className="dash-brand"
              href="/dashboards"
              aria-label={ar ? "سوقك · لوحات التحكم" : "Souqak dashboards"}
            >
              <img src="/design/logo.svg" alt="" width="115" height="40" />
            </a>
          )}
          <span className="dash-area">{title}</span>
          {compact && toggle}
          <form action="/search" role="search">
            <input
              type="search"
              name="q"
              aria-label={
                ar ? "البحث في المنتجات المنشورة" : "Search published products"
              }
              placeholder={
                ar ? "البحث في المنتجات المنشورة" : "Search published products"
              }
            />
            <button aria-label={ar ? "بحث" : "Search"}>
              <Search size={20} aria-hidden="true" />
            </button>
          </form>
          {!compact && toggle}
        </div>
      </header>
      {closed ? (
        <main className="dash-directory" id="workspace" tabIndex={-1}>
          <InvestorClosedNotice lang={lang} title={title} messages={closed.messages} watchlist={closed.watchlist} />
        </main>
      ) : overview && area !== "home" ? (
        <main className="overview" id="workspace" tabIndex={-1}>
          {notifications && (
            <a className="dash-home-link" href="/vendor/home?tab=notifications">
              {ar ? "إشعارات المتجر" : "Store notifications"}
            </a>
          )}
          {appearance && (
            <a className="dash-home-link" href={"/vendor/appearance?lang=" + lang}>
              {ar ? "مظهر المتجر" : "Store appearance"}
            </a>
          )}
          <DashboardLanguage.Provider value={toggleLanguage}>
            <Dashboard area={area} lang={lang} overview />
          </DashboardLanguage.Provider>
        </main>
      ) : selected && area !== "home" ? (
        <div className="dash-shell">
          <aside className="dash-rail" aria-label={title}>
            <a className="dash-home-link" href={"/" + area + "/home"}>
              {ar ? "الرئيسية" : "Overview"}
            </a>
            <div aria-current="page">
              <selected.icon aria-hidden="true" size={20} />
              {selected.section[lang]}
            </div>
          </aside>
          <main id="workspace" tabIndex={-1}>
            {area === "investor" && (
              <p className="dash-scope">
                {ar
                  ? "بيانات تجريبية · للقراءة فقط"
                  : "Sample data · Read only"}
              </p>
            )}
            <DashboardLanguage.Provider value={toggleLanguage}>
              <Dashboard area={area} lang={lang} />
            </DashboardLanguage.Provider>
          </main>
        </div>
      ) : (
        <main className="dash-directory" id="workspace" tabIndex={-1}>
          <Directory lang={lang} stored={stored} />
        </main>
      )}
    </>
  );
}
