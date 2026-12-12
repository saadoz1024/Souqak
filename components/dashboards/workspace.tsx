"use client";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Boxes,
  ChartNoAxesColumn,
  Factory as FactoryIcon,
  Globe2,
  Search,
  Store,
} from "lucide-react";
import Vendor from "./vendor";
import Supplier from "./supplier";
import Investor from "./investor";
import Factory from "./factory";
import { run } from "./session";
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

function Directory({ lang }: { lang: Lang }) {
  const ar = lang === "ar";
  return (
    <section className="directory">
      <h1>{ar ? "لوحات التحكم" : "Dashboards"}</h1>
      <p>
        {ar
          ? "بيانات تجريبية خاصة بهذا المتصفح."
          : "Sample data is private to this browser."}
      </p>
      <div>
        {Object.entries(screens).map(([key, entry]) => (
          <a key={key} href={"/" + key}>
            <entry.icon aria-hidden="true" size={32} />
            <strong>{entry[lang]}</strong>
            <span>{entry.task[ar ? 0 : 1]}</span>
            <ArrowLeft aria-hidden="true" className="dash-arrow" />
          </a>
        ))}
      </div>
    </section>
  );
}

export default function Workspace({ area }: { area: Area }) {
  const [lang, setLang] = useState<Lang>("ar");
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
    if (document.cookie.split("; ").includes("souqak-lang=en")) language("en");
    const phone = window.matchMedia("(max-width: 700px)");
    const sync = () => setCompact(phone.matches);
    sync();
    setMounted(true);
    phone.addEventListener("change", sync);
    return () => phone.removeEventListener("change", sync);
  }, []);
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
          <a
            className="dash-brand"
            href="/dashboards"
            aria-label={ar ? "سوقك · لوحات التحكم" : "Souqak dashboards"}
          >
            <img src="/design/logo.svg" alt="" width="115" height="40" />
          </a>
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
      {selected ? (
        <div className="dash-shell">
          <aside className="dash-rail" aria-label={title}>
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
              <selected.view lang={lang} run={run} />
            </DashboardLanguage.Provider>
          </main>
        </div>
      ) : (
        <main id="workspace" tabIndex={-1}>
          <Directory lang={lang} />
        </main>
      )}
    </>
  );
}
