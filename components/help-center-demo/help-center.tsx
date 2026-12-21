"use client";

import {
  CircleHelp,
  CreditCard,
  Headphones,
  Mail,
  Package,
  Phone,
  RotateCcw,
  Search,
  Truck,
  UserRound,
} from "lucide-react";
import { useEffect, useState } from "react";
import styles from "./help-center.module.css";

const copy = {
  en: {
    home: "Home",
    profile: "Profile & settings",
    title: "Help and support",
    intro: "Get help with your account or orders.",
    support: "Contact support",
    phone: "Prefer to talk?",
    call: "Call now",
    email: "Need to write to us?",
    write: "Send an email",
    contactUnavailable: "This channel is unavailable in the preview.",
    topics: "What do you need help with?",
    topicIntro: "Browse frequently asked question categories.",
    search: "Search FAQ categories",
    empty: "No categories match your search.",
    view: "View all",
    articlesUnavailable: "Articles are unavailable in the preview.",
    sidebarUnavailable: "Account actions are unavailable from this preview.",
    menu: [
      "My account",
      "My orders",
      "Payment methods",
      "My address",
      "Sign out",
    ],
    categories: [
      ["Account", "Billing, security, access and account settings."],
      [
        "Orders",
        "Placing, tracking and cancelling orders, and viewing order history.",
      ],
      [
        "Shipping and delivery",
        "Shipping options, estimated delivery and tracking.",
      ],
      ["Payments and billing", "Payment methods, failed payments and refunds."],
      ["Returns", "Return policy, steps and refund timelines."],
      ["Technical support", "Help with the app, website and signing in."],
    ],
  },
  ar: {
    home: "الرئيسية",
    profile: "الملف الشخصي والإعدادات",
    title: "المساعدة والدعم",
    intro: "احصل على المساعدة بشأن حسابك أو طلباتك.",
    support: "التواصل مع الدعم",
    phone: "تفضّل التحدّث؟",
    call: "اتصل الآن",
    email: "تفضّل مراسلتنا؟",
    write: "أرسل بريدًا إلكترونيًا",
    contactUnavailable: "هذه القناة غير متاحة في النسخة التجريبية.",
    topics: "ما نوع المساعدة التي تحتاج إليها؟",
    topicIntro: "تصفّح فئات الأسئلة الشائعة.",
    search: "ابحث في فئات الأسئلة الشائعة",
    empty: "لا توجد فئات تطابق بحثك.",
    view: "عرض الكل",
    articlesUnavailable: "المقالات غير متاحة في النسخة التجريبية.",
    sidebarUnavailable: "إجراءات الحساب غير متاحة من هذه النسخة التجريبية.",
    menu: ["حسابي", "طلباتي", "طرق الدفع", "عنواني", "تسجيل الخروج"],
    categories: [
      ["الحساب", "الفوترة والأمان والتحكم في الوصول وإعدادات الحساب."],
      ["الطلبات", "تقديم الطلبات وتتبعها وإلغاؤها وعرض سجل الطلبات."],
      ["الشحن والتسليم", "خيارات الشحن والوقت المقدّر للتسليم وتفاصيل التتبع."],
      ["الدفع والفوترة", "طرق الدفع والمدفوعات الفاشلة والاسترداد."],
      ["المرتجعات", "سياسة الإرجاع وخطواته والجدول الزمني للاسترداد."],
      ["الدعم الفني", "المساعدة في استخدام التطبيق والموقع وتسجيل الدخول."],
    ],
  },
};

const categoryIcons = [
  UserRound,
  Package,
  Truck,
  CreditCard,
  RotateCcw,
  Headphones,
];

export function HelpCenterDemo({ locale }: { locale: "en" | "ar" }) {
  const [query, setQuery] = useState("");
  useEffect(() => {
    const previousQuery = window.history.state?.helpCenterQuery;
    if (typeof previousQuery === "string") setQuery(previousQuery);
  }, []);

  function rememberSearch() {
    window.history.replaceState(
      { ...window.history.state, helpCenterQuery: query },
      "",
    );
  }

  const t = copy[locale];
  const normalizedQuery = query.trim().toLocaleLowerCase(locale);
  const categories = t.categories
    .map(([title, summary], index) => ({
      title,
      summary,
      Icon: categoryIcons[index],
    }))
    .filter(({ title, summary }) =>
      `${title} ${summary}`.toLocaleLowerCase(locale).includes(normalizedQuery),
    );
  const channels = [
    { title: t.phone, action: t.call, Icon: Phone },
    { title: t.email, action: t.write, Icon: Mail },
  ];

  return (
    <main
      className={styles.page}
      lang={locale}
      dir={locale === "ar" ? "rtl" : "ltr"}
    >
      <div className={styles.context}>
        <div>
          <a href="/" onClick={rememberSearch}>
            {t.home}
          </a>{" "}
          / {t.profile}
        </div>
        <a
          href={locale === "en" ? "?lang=ar" : "?lang=en"}
          lang={locale === "en" ? "ar" : "en"}
          onClick={rememberSearch}
        >
          {locale === "en" ? "العربية" : "English"}
        </a>
      </div>
      <div className={styles.layout}>
        <aside className={styles.sidebar} aria-labelledby="help-profile">
          <h2 id="help-profile">{t.profile}</h2>
          <ul>
            {t.menu.slice(0, -1).map((label) => (
              <li key={label}>
                <button type="button" disabled>
                  {label}
                </button>
              </li>
            ))}
            <li aria-current="page">
              <CircleHelp size={18} aria-hidden /> {t.title}
            </li>
            <li>
              <button type="button" disabled>
                {t.menu.at(-1)}
              </button>
            </li>
          </ul>
          <p>{t.sidebarUnavailable}</p>
        </aside>
        <div className={styles.support}>
          <header className={styles.heading}>
            <h1>{t.title}</h1>
            <p>{t.intro}</p>
          </header>
          <div className={styles.content}>
            <section className={styles.channels} aria-label={t.support}>
              {channels.map(({ title, action, Icon }) => (
                <article className={styles.channel} key={action}>
                  <div>
                    <h2>{title}</h2>
                    <p>{t.contactUnavailable}</p>
                    <button type="button" disabled>
                      {action}
                    </button>
                  </div>
                  <Icon className={styles.channelIcon} aria-hidden />
                </article>
              ))}
            </section>
            <section aria-labelledby="help-topics">
              <div className={styles.categoryHeading}>
                <div>
                  <h2 id="help-topics">{t.topics}</h2>
                  <p>{t.topicIntro}</p>
                </div>
                <label className={styles.search}>
                  <span className={styles.srOnly}>{t.search}</span>
                  <Search size={18} aria-hidden />
                  <input
                    type="search"
                    value={query}
                    placeholder={t.search}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
              </div>
              <div role="status">
                {categories.length === 0 ? t.empty : null}
              </div>
              <div className={styles.grid}>
                {categories.map(({ title, summary, Icon }) => (
                  <article className={styles.card} key={title}>
                    <div className={styles.cardIcon}>
                      <Icon size={24} aria-hidden />
                    </div>
                    <div className={styles.cardBody}>
                      <h3>{title}</h3>
                      <p>{summary}</p>
                      <div className={styles.cardAction}>
                        <button type="button" disabled>
                          {t.view}
                        </button>
                        <small>{t.articlesUnavailable}</small>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}
