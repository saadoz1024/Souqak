import Link from "next/link";
import {
  Bell, ChevronDown, Search, ShoppingCart, UserRound,
} from "lucide-react";
import type { ReactNode } from "react";
import styles from "./investor-demo-shell.module.css";

export const investorDemoViews = ["directory", "analytics"] as const;
export type InvestorDemoView = (typeof investorDemoViews)[number];
export type InvestorDemoLanguage = "ar" | "en";

const labels = {
  ar: {
    overview: "لوحة التحكم", navigation: "أقسام لوحة التحكم", preview: "بيانات تجريبية للعرض",
    directory: "استكشف المتاجر", analytics: "تحليلات المتجر", skip: "انتقل إلى المحتوى", alternate: "English",
    search: "بحث", category: "جميع الفئات",
    links: ["مول", "عضويتنا", "من نحن", "اتصل بنا", "أكواد خصم"],
  },
  en: {
    overview: "Dashboard", navigation: "Dashboard sections", preview: "Synthetic demo data",
    directory: "Explore stores", analytics: "Store analytics", skip: "Skip to content", alternate: "العربية",
    search: "Search", category: "All categories",
    links: ["Mall", "Membership", "About us", "Contact us", "Discount codes"],
  },
};

export function investorDemoHref(view: InvestorDemoView, lang: InvestorDemoLanguage) {
  return `/investor/demo/${view}${lang === "en" ? "?lang=en" : ""}`;
}

export function InvestorDemoShell({ lang, view, children }: {
  lang: InvestorDemoLanguage;
  view: InvestorDemoView;
  children: ReactNode;
}) {
  const text = labels[lang];
  return (
    <div className={styles.shell} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <a className="dash-skip" href="#investor-demo-content">{text.skip}</a>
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
      <div className={styles.layout}>
        <aside className={styles.rail}>
          <p>{text.overview}</p>
          <nav aria-label={text.navigation}>
            {investorDemoViews.map(item => (
              <Link key={item} href={investorDemoHref(item, lang)} prefetch={false}
                aria-current={item === view ? "page" : undefined}>{text[item]}</Link>
            ))}
          </nav>
          <p className={styles.preview}>{text.preview}</p>
        </aside>
        <main id="investor-demo-content" className={styles.main} tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
