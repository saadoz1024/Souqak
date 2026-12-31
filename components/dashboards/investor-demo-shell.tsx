import Link from "next/link";
import {
  Bell, BriefcaseBusiness, ChevronDown, Columns2, Factory, FileText, House, LogOut, MessageSquare,
  Package, Search, Settings, ShoppingCart, Store, UserRound, Users,
} from "lucide-react";
import type { ReactNode } from "react";
import styles from "./investor-demo-shell.module.css";

export const investorDemoViews = ["portfolio", "directory", "comparison", "analytics", "chat"] as const;
export type InvestorDemoView = (typeof investorDemoViews)[number];
export type InvestorDemoLanguage = "ar" | "en";

const labels = {
  ar: {
    overview: "لوحة التحكم", navigation: "أقسام لوحة التحكم", preview: "بيانات تجريبية للعرض",
    portfolio: "المحفظة", directory: "استكشف المتاجر", comparison: "مقارنة المتاجر",
    analytics: "تحليلات المتجر", chat: "الرسائل", skip: "انتقل إلى المحتوى", alternate: "English",
    search: "بحث", category: "جميع الفئات",
    links: ["مول", "عضويتنا", "من نحن", "اتصل بنا", "أكواد خصم"],
  },
  en: {
    overview: "Dashboard", navigation: "Dashboard sections", preview: "Synthetic demo data",
    portfolio: "Portfolio", directory: "Explore stores", comparison: "Compare stores",
    analytics: "Store analytics", chat: "Messages", skip: "Skip to content", alternate: "العربية",
    search: "Search", category: "All categories",
    links: ["Mall", "Membership", "About us", "Contact us", "Discount codes"],
  },
};

const railItems = [
  { ar: "الرئيسية", en: "Home", icon: House },
  { ar: "الطلبات", en: "Orders", icon: ShoppingCart },
  { ar: "المنتجات", en: "Products", icon: Package },
  { ar: "عروض الأسعار", en: "Quotes", icon: FileText },
  { ar: "الرسائل", en: "Messages", icon: MessageSquare, view: "chat" },
  { ar: "المحفظة", en: "Portfolio", icon: BriefcaseBusiness, view: "portfolio" },
  { ar: "المصانع", en: "Factories", icon: Factory },
  { ar: "استكشف المتاجر", en: "Explore stores", icon: Store, view: "directory" },
  { ar: "العملاء", en: "Customers", icon: Users },
  { ar: "إعدادات المتجر", en: "Store settings", icon: Settings },
  { ar: "تسجيل الخروج", en: "Sign out", icon: LogOut, signOut: true },
] as const;

const analysisLinks = ["comparison", "analytics"] as const;

export function investorDemoHref(view: InvestorDemoView, lang: InvestorDemoLanguage) {
  return `/investor/demo/${view}${lang === "en" ? "?lang=en" : ""}`;
}

export function InvestorDemoShell({ lang, view, children, scopedComparison }: {
  lang: InvestorDemoLanguage;
  view: InvestorDemoView;
  children: ReactNode;
  scopedComparison?: boolean;
}) {
  const text = labels[lang];
  return (
    <div className={styles.shell} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <a className={scopedComparison ? styles.skipLink : "dash-skip"} href="#investor-demo-content">{text.skip}</a>
      <header className={styles.header}>
        <div className={styles.upper}>
          <div className={styles.headerLabels}>{text.links.map(label => <span key={label}>{label}</span>)}</div>
          <Link className={styles.language} href={investorDemoHref(view, lang === "ar" ? "en" : "ar")} prefetch={false}>
            {text.alternate}<ChevronDown size={16} aria-hidden="true" />
          </Link>
        </div>
        <div className={styles.lower}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className={styles.logo} src="/design/logo.svg" width={173} height={60} alt="Souqak" />
          <div className={styles.search} aria-hidden="true">
            <span>{text.category}<ChevronDown size={16} /></span>
            <span><Search size={20} />{text.search}</span>
          </div>
          <div className={styles.indicators} aria-hidden="true">
            <ShoppingCart size={24} /><Bell size={24} /><UserRound size={24} />
          </div>
        </div>
      </header>
      <div className={`${styles.layout}${scopedComparison ? ` ${styles.comparisonLayout}` : ""}`}>
        <aside className={styles.rail}>
          <p>{text.overview}</p>
          <nav aria-label={text.navigation}>
            {railItems.map(item => {
              const Icon = item.icon;
              const label = <><Icon size={19} aria-hidden="true" />{item[lang]}</>;
              return "view" in item ? (
                <Link key={item.en} href={investorDemoHref(item.view, lang)} prefetch={false}
                  aria-current={item.view === view ? "page" : undefined}>{label}</Link>
              ) : <span className={"signOut" in item ? `${styles.inert} ${styles.signOut}` : styles.inert}
                key={item.en} aria-disabled="true">{label}</span>;
            })}
            {analysisLinks.map(item => (
              <Link key={item} className={styles.previewLink} href={investorDemoHref(item, lang)} prefetch={false}
                aria-current={item === view ? "page" : undefined}>
                {scopedComparison && item === "comparison" && <Columns2 size={19} aria-hidden="true" />}
                {text[item]}
              </Link>
            ))}
          </nav>
          <p className={styles.preview}>{text.preview}</p>
        </aside>
        <main id="investor-demo-content" className={styles.main} tabIndex={-1} data-view={view}>
          {children}
        </main>
      </div>
    </div>
  );
}
