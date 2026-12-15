"use client";

import { useEffect, type MouseEvent } from "react";
import {
  ArrowLeft,
  Globe2,
  LayoutGrid,
  Monitor,
  Smartphone,
} from "lucide-react";
import {
  appearanceHref,
  direction,
  sectionNames,
  shopHref,
  type Layout,
  type Storefront,
} from "../../lib/appearance";
import type { Locale } from "../../lib/catalog";
import styles from "./appearance.module.css";

export const notes = {
  ar: {
    demo: "متجر تجريبي محلي",
    disclosure:
      "بيانات اصطناعية. هذا المتجر متاح في جلسة المتصفح المحلية فقط. الدفع والطلبات الحقيقية غير متاحة.",
    empty: "جميع الأقسام مخفية.",
    noProducts: "لا توجد منتجات مختارة.",
    home: "لوحة التاجر",
    editor: "مظهر المتجر",
    skip: "تخطّ إلى المحتوى",
  },
  en: {
    demo: "Local demo store",
    disclosure:
      "Synthetic data. This store is visible only in this local browser session. Real orders and payments are unavailable.",
    empty: "All sections are hidden.",
    noProducts: "No products selected.",
    home: "Vendor home",
    editor: "Store appearance",
    skip: "Skip to content",
  },
};

export function AppearanceHeader({
  lang,
  back,
  switchHref,
  onSwitch,
  published = false,
}: {
  lang: Locale;
  back: string;
  switchHref: string;
  onSwitch?: (event: MouseEvent<HTMLAnchorElement>) => void;
  published?: boolean;
}) {
  const t = notes[lang];
  const next = lang === "ar" ? "en" : "ar";
  useEffect(() => {
    const root = document.documentElement;
    const previous = { lang: root.lang, dir: root.dir };
    root.lang = lang;
    root.dir = direction(lang);
    return () => {
      root.lang = previous.lang;
      root.dir = previous.dir;
    };
  }, [lang]);
  return (
    <>
      <a className="dash-skip" href="#appearance-main">
        {t.skip}
      </a>
      <header className={styles.header} lang={lang} dir={direction(lang)}>
        <div>
          <a className={styles.back} href={back}>
            <ArrowLeft size={17} aria-hidden="true" />
            {published ? t.editor : t.home}
          </a>
          <img
            className={styles.brand}
            src="/design/logo.svg"
            width="115"
            height="40"
            alt="Souqak"
          />
          <a
            className={styles.control}
            lang={next}
            href={switchHref}
            onClick={onSwitch}
          >
            <Globe2 size={17} aria-hidden="true" />{" "}
            {next === "en" ? "English" : "العربية"}
          </a>
        </div>
      </header>
    </>
  );
}

export function PreviewModes({
  lang,
  mode,
  disabled,
  onChange,
}: {
  lang: Locale;
  mode: "phone" | "desktop";
  disabled: boolean;
  onChange: (mode: "phone" | "desktop") => void;
}) {
  const ar = lang === "ar";
  return (
    <div
      className={styles.switcher}
      role="group"
      aria-label={ar ? "حجم المعاينة" : "Preview size"}
    >
      <button
        className={styles.control}
        type="button"
        onClick={() => onChange("desktop")}
        disabled={disabled}
        aria-pressed={mode === "desktop"}
      >
        <Monitor size={17} aria-hidden="true" />
        {ar ? "الحاسوب" : "Desktop"}
      </button>
      <button
        className={styles.control}
        type="button"
        onClick={() => onChange("phone")}
        disabled={disabled}
        aria-pressed={mode === "phone"}
      >
        <Smartphone size={17} aria-hidden="true" />
        {ar ? "الهاتف" : "Phone"}
      </button>
    </div>
  );
}

export function ShopView({
  shop,
  layout,
  lang,
  preview = false,
}: {
  shop: Storefront;
  layout: Layout;
  lang: Locale;
  preview?: boolean;
}) {
  const t = notes[lang];
  const visible = layout.sections.filter((section) => section.visible);
  const selected = layout.products.flatMap((slug) =>
    shop.products.filter((item) => item.slug === slug),
  );
  const price = new Intl.NumberFormat(lang === "ar" ? "ar-SA" : "en-SA", {
    style: "currency",
    currency: "SAR",
  });
  const Title = preview ? "h3" : "h1";
  const Welcome = preview ? "h4" : "h2";
  const SectionHeading = preview ? "h4" : "h2";
  const reference = (id: string) => (preview ? "draft-" : "published-") + id;
  return (
    <article className={styles.shop} data-theme={layout.theme}>
      <div className={styles.shopTop}>
        <div>
          <span>{t.demo}</span>
          <Title>{shop.name[lang]}</Title>
        </div>
        <LayoutGrid size={24} aria-hidden="true" />
      </div>
      {visible.length > 0 && (
        <nav
          className={styles.shopNav}
          aria-label={lang === "ar" ? "أقسام المتجر" : "Store sections"}
        >
          {visible.map(({ id }) => (
            <a href={"#" + reference(id)} key={id}>
              {sectionNames[id][lang]}
            </a>
          ))}
        </nav>
      )}
      {visible.length === 0 && <p className={styles.shopSection}>{t.empty}</p>}
      {visible.map(({ id }) => (
        <section
          id={reference(id)}
          className={styles.shopSection}
          data-section={id}
          key={id}
        >
          {id === "welcome" ? (
            <div className={styles.hero}>
              <div>
                <Welcome dir="auto">
                  {layout.heading[lang] || sectionNames.welcome[lang]}
                </Welcome>
              </div>
              <img
                src={
                  shop.id === "living"
                    ? "/design/living.webp"
                    : "/design/market.webp"
                }
                alt=""
                width="320"
                height="210"
              />
            </div>
          ) : id === "featured" ? (
            <>
              <SectionHeading>{sectionNames.featured[lang]}</SectionHeading>
              {selected.length ? (
                <ul className={styles.products}>
                  {selected.map((item) => (
                    <li key={item.slug}>
                      <img src={item.image} alt="" width="160" height="128" />
                      <span>{item.name[lang]}</span>
                      <bdi>{price.format(item.priceHalalas / 100)}</bdi>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{t.noProducts}</p>
              )}
            </>
          ) : (
            <>
              <SectionHeading>{sectionNames.about[lang]}</SectionHeading>
              <p>{shop.about[lang]}</p>
            </>
          )}
        </section>
      ))}
      <footer className={styles.shopFooter}>{t.disclosure}</footer>
    </article>
  );
}

export function PublishedAppearance({
  shop,
  layout,
  version,
  lang,
}: {
  shop: Storefront;
  layout: Layout;
  version: number;
  lang: Locale;
}) {
  return (
    <>
      <AppearanceHeader
        lang={lang}
        back={appearanceHref(shop.id, lang)}
        switchHref={shopHref(shop.id, lang === "ar" ? "en" : "ar")}
        published
      />
      <main
        className={styles.published}
        id="appearance-main"
        lang={lang}
        dir={direction(lang)}
        tabIndex={-1}
      >
        <p className={styles.publishedLabel}>
          {lang === "ar" ? "النسخة المنشورة" : "Published version"}{" "}
          {new Intl.NumberFormat(lang).format(version)}
        </p>
        <ShopView shop={shop} layout={layout} lang={lang} />
      </main>
    </>
  );
}
