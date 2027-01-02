"use client";

import {
  ChevronDown,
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
import type { OrderHelpResults } from "../../lib/server/order-help";
import { HeaderLanguage } from "../header-language";
import { StorefrontHeader, StorefrontLogo } from "../storefront-header";
import styles from "./help-center.module.css";

const copy = {
  en: {
    home: "Home",
    profile: "Profile & settings",
    profileTitle: "Profile",
    title: "Help and support",
    intro: "Get help with your account or orders.",
    support: "Contact support",
    phone: "Prefer to talk?",
    call: "Call now",
    email: "Need to write to us?",
    orderEmail: "Need help? Email us",
    orderPhone: "Prefer to talk? Call us",
    write: "Send an email",
    contactUnavailable: "This channel is unavailable in the preview.",
    topics: "What do you need help with?",
    topicIntro: "Browse frequently asked question categories.",
    search: "Search FAQ categories",
    empty: "No categories match your search.",
    orderSearch: "Search order help",
    searchAction: "Search",
    noGuidance: "No order help matches your search.",
    backToResults: "Back to results",
    allTopics: "Browse all order topics",
    view: "View all",
    viewTopic: "View topic",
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
    profileTitle: "الملف الشخصي",
    title: "المساعدة والدعم",
    intro: "احصل على المساعدة بشأن حسابك أو طلباتك.",
    support: "التواصل مع الدعم",
    phone: "تفضّل التحدّث؟",
    call: "اتصل الآن",
    email: "تفضّل مراسلتنا؟",
    orderEmail: "تحتاج إلى مساعدة؟ أرسل لنا بريدًا إلكترونيًا",
    orderPhone: "تفضّل التحدث؟ اتصل بنا",
    write: "أرسل بريدًا إلكترونيًا",
    contactUnavailable: "هذه القناة غير متاحة في النسخة التجريبية.",
    topics: "ما نوع المساعدة التي تحتاج إليها؟",
    topicIntro: "تصفّح فئات الأسئلة الشائعة.",
    search: "ابحث في فئات الأسئلة الشائعة",
    empty: "لا توجد فئات تطابق بحثك.",
    orderSearch: "ابحث في مساعدة الطلبات",
    searchAction: "بحث",
    noGuidance: "لا توجد إرشادات للطلبات تطابق بحثك.",
    backToResults: "العودة إلى نتائج البحث",
    allTopics: "تصفّح جميع مواضيع الطلبات",
    view: "عرض الكل",
    viewTopic: "عرض الموضوع",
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

const categoryIds = ["account", "orders", "shipping", "payment", "returns", "technical"] as const;
const initialTopicOrder = ["shipping", "orders", "account", "technical", "returns", "payment"];

export function HelpCenterDemo({ locale, orderHelp }: {
  locale: "en" | "ar";
  orderHelp?: OrderHelpResults;
}) {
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
  const browsingAll = orderHelp && !orderHelp.query && !orderHelp.selectedTopic && orderHelp.topics.length > 0;
  const categories = t.categories
    .map(([title, summary], index) => ({
      id: categoryIds[index],
      title,
      summary,
      Icon: categoryIcons[index],
      guidance: orderHelp?.topics.find(({ id }) => id === categoryIds[index]),
    }))
    .filter(({ title, summary, guidance }) =>
      orderHelp ? browsingAll || guidance !== undefined
        : `${title} ${summary}`.toLocaleLowerCase(locale).includes(normalizedQuery),
    );
  if (browsingAll) {
    categories.sort((a, b) => initialTopicOrder.indexOf(a.id) - initialTopicOrder.indexOf(b.id));
  }
  const topicAction = browsingAll ? t.view : t.viewTopic;
  function helpLink(q = "", topic?: string | null, lang = locale) {
    const params = new URLSearchParams({ lang });
    if (q) params.set("q", q);
    if (topic) params.set("topic", topic);
    return `?${params}`;
  }
  const phone = { title: orderHelp ? t.orderPhone : t.phone, action: t.call, Icon: Phone };
  const email = { title: orderHelp ? t.orderEmail : t.email, action: t.write, Icon: Mail };
  const channels = orderHelp ? [email, phone] : [phone, email];

  return (
    <>
    {orderHelp && (
      <OrderHelpHeader
        locale={locale}
        onSelect={(lang) => window.location.assign(helpLink("", orderHelp.selectedTopic, lang))}
      />
    )}
    <main
      className={orderHelp ? `${styles.page} ${styles.orderPage}` : styles.page}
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
        {!orderHelp && <a
          href={helpLink("", null, locale === "en" ? "ar" : "en")}
          lang={locale === "en" ? "ar" : "en"}
          onClick={rememberSearch}
        >
          {locale === "en" ? "العربية" : "English"}
        </a>}
      </div>
      <div className={styles.layout}>
        <aside className={styles.sidebar} aria-labelledby="help-profile">
          <h2 id="help-profile">{orderHelp ? t.profileTitle : t.profile}</h2>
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
            <section id="help-contact" className={styles.channels} aria-label={t.support}>
              {channels.map(({ title, action, Icon }) => (
                <article className={styles.channel} key={action}>
                  <div>
                    <h2>{title}</h2>
                    <p>{t.contactUnavailable}</p>
                    <button type="button" disabled>
                      {orderHelp && <Icon size={16} aria-hidden />}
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
                {orderHelp ? (
                  <form method="get" role="search" className={styles.search}>
                    <input type="hidden" name="lang" value={locale} />
                    <input
                      aria-label={t.orderSearch}
                      type="search"
                      name="q"
                      defaultValue={orderHelp.query}
                      placeholder={t.orderSearch}
                    />
                    <button className={styles.searchSubmit} type="submit" aria-label={t.searchAction}>
                      <Search size={18} aria-hidden />
                    </button>
                  </form>
                ) : <label className={styles.search}>
                  <span className={styles.srOnly}>{t.search}</span>
                  <Search size={18} aria-hidden />
                  <input
                    type="search"
                    value={query}
                    placeholder={t.search}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>}
              </div>
              <div role="status">
                {categories.length === 0 ? (orderHelp ? t.noGuidance : t.empty) : null}
              </div>
              {orderHelp && (orderHelp.selectedTopic || !categories.length) && (
                <a className={styles.topicLink} href={helpLink(orderHelp.selectedTopic ? orderHelp.query : "")}>
                  {orderHelp.selectedTopic ? t.backToResults : t.allTopics}
                </a>
              )}
              <div className={orderHelp?.selectedTopic ? undefined : styles.grid}>
                {categories.map(({ id, title, summary, Icon, guidance }) => (
                  <article className={orderHelp ? `${styles.card} ${styles.orderCard}` : styles.card} key={id}>
                    <div className={styles.cardIcon}>
                      <Icon size={24} aria-hidden />
                    </div>
                    <div className={styles.cardBody}>
                      <h3>{title}</h3>
                      <p>{summary}</p>
                      {guidance ? orderHelp?.selectedTopic ? (
                        <ul className={styles.articles}>
                          {guidance.articles.map(({ title: articleTitle, body }) => (
                            <li key={articleTitle}>
                              <h4>{articleTitle}</h4>
                              <p>{body}</p>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className={styles.cardAction}>
                          <a
                            className={styles.topicAction}
                            href={helpLink(orderHelp?.query, id)}
                            aria-label={`${topicAction} · ${title}`}
                          >
                            {topicAction}
                          </a>
                        </div>
                      ) : <div className={styles.cardAction}>
                        <button
                          type="button"
                          className={orderHelp ? styles.topicAction : undefined}
                          aria-describedby={orderHelp ? `unavailable-${id}` : undefined}
                          disabled
                        >
                          {t.view}
                        </button>
                        <small id={orderHelp ? `unavailable-${id}` : undefined}>{t.articlesUnavailable}</small>
                      </div>}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    </main>
    </>
  );
}

function OrderHelpHeader({ locale, onSelect }: {
  locale: "ar" | "en";
  onSelect: (lang: "ar" | "en") => void;
}) {
  const text = (arabic: string, english: string) => locale === "ar" ? arabic : english;
  const search = text("ابحث عن منتج أو علامة تجارية", "Search for a product or brand");
  return (
    <StorefrontHeader
      className={styles.helpStorefront}
      logo={<StorefrontLogo lang={locale} />}
      language={<HeaderLanguage lang={locale} onSelect={onSelect} />}
      links={
        <nav aria-label={text("روابط سوقك", "Souqak links")}>
          <a href="/?shop=1">{text("مول", "Mall")}</a>
          <span>{text("عضويتنا", "Membership")}</span>
          <a href="/about">{text("من نحن", "About us")}</a>
          <a href="#help-contact">{text("اتصل بنا", "Contact us")}</a>
          <span>{text("أكواد خصم", "Discount codes")}</span>
        </nav>
      }
      search={
        <form role="search" aria-label={search} className="search" action="/search">
          <span className={styles.catalogCategory}>
            {text("جميع الفئات", "All categories")}
            <ChevronDown size={16} aria-hidden />
          </span>
          <button type="submit" aria-label={text("بحث عن منتجات", "Search products")}>
            <Search size={20} aria-hidden />
          </button>
          <input type="search" name="q" aria-label={search} placeholder={search} required />
        </form>
      }
      actions={
        <>
          <button className="icon" type="button" disabled aria-label={text("السلة غير متاحة هنا", "Basket unavailable here")}>
            <img src="/design/cart.svg" alt="" />
          </button>
          <button className="icon" type="button" disabled aria-label={text("التنبيهات غير متاحة هنا", "Notifications unavailable here")}>
            <img src="/design/bell.svg" alt="" />
          </button>
          <a className="icon" href="#help-profile" aria-label={text("الملف الشخصي", "Profile")}>
            <UserRound size={22} aria-hidden />
          </a>
        </>
      }
    />
  );
}
