"use client";

import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight, Boxes, Eye, Factory, MapPin } from "lucide-react";
import type { FactoryProfile } from "../../lib/demo-discovery-contract";
import styles from "./supplier-factory-frames.module.css";

type Lang = "ar" | "en";

type DirectoryProps = {
  lang: Lang;
  factories: readonly FactoryProfile[];
  controls?: ReactNode;
  onOpen: (id: string, trigger: HTMLButtonElement) => void;
};

type ProfileProps = {
  lang: Lang;
  factory: FactoryProfile;
  onBack: () => void;
  actions?: ReactNode;
};

const labels = {
  ar: {
    open: "عرض المصنع", details: "تفاصيل المصنع", back: "العودة إلى المصانع",
    skills: "التخصصات", lead: "مدة الإنتاج", minimum: "الحد الأدنى للطلب",
    days: "يوم", units: "وحدة", products: "المنتجات القابلة للتصنيع",
    noProducts: "لا توجد منتجات لعرضها.",
  },
  en: {
    open: "View factory", details: "Factory details", back: "Back to factories",
    skills: "Capabilities", lead: "Production time", minimum: "Minimum quantity",
    days: "days", units: "units", products: "Products available for manufacturing",
    noProducts: "No products to display.",
  },
};

function FactoryIdentity({ factory, lang, Heading }: {
  factory: FactoryProfile;
  lang: Lang;
  Heading: "h2" | "h3";
}) {
  return (
    <div className={styles.identity}>
      <Heading>{factory.name[lang]}</Heading>
      <p className={styles.city} data-testid="factory-city">
        <MapPin aria-hidden="true" size={16} />{factory.city[lang]}
      </p>
    </div>
  );
}

function FactoryFacts({ factory, lang }: { factory: FactoryProfile; lang: Lang }) {
  const copy = labels[lang];
  const format = new Intl.NumberFormat(lang === "ar" ? "ar-SA-u-nu-latn" : "en");
  const days = lang === "en" && factory.leadDays === 1 ? "day" : copy.days;
  const units = lang === "en" && factory.minimumUnits === 1 ? "unit" : copy.units;

  return (
    <dl className={styles.facts}>
      <div>
        <dt>{copy.minimum}</dt>
        <dd><bdi>{format.format(factory.minimumUnits)}</bdi> {units}</dd>
      </div>
      <div>
        <dt>{copy.lead}</dt>
        <dd><bdi>{format.format(factory.leadDays)}</bdi> {days}</dd>
      </div>
    </dl>
  );
}

function Capabilities({ factory, lang }: { factory: FactoryProfile; lang: Lang }) {
  if (!factory.capabilities.length) return null;

  return (
    <ul className={styles.capabilities} aria-label={labels[lang].skills}>
      {factory.capabilities.map((capability, index) => (
        <li key={index} data-testid="factory-skill">{capability[lang]}</li>
      ))}
    </ul>
  );
}

export function SupplierFactoryDirectory({ lang, factories, controls, onOpen }: DirectoryProps) {
  const copy = labels[lang];

  return (
    <div className={styles.frame} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      {controls}
      {factories.length > 0 && (
        <div className={styles.directory}>
          {factories.map(factory => (
            <article key={factory.id} className={styles.card} data-testid="factory-card" data-days={factory.leadDays}>
              <div className={styles.cover} aria-hidden="true"><Factory size={32} /></div>
              <div className={styles.cardBody}>
                <FactoryIdentity factory={factory} lang={lang} Heading="h2" />
                <Capabilities factory={factory} lang={lang} />
                <FactoryFacts factory={factory} lang={lang} />
                <button className={styles.open} type="button" data-testid="factory-open"
                  aria-label={`${copy.open} · ${factory.name[lang]}`}
                  onClick={event => onOpen(factory.id, event.currentTarget)}>
                  <Eye size={18} aria-hidden="true" />{copy.open}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export function SupplierFactoryProfile({ lang, factory, onBack, actions }: ProfileProps) {
  const copy = labels[lang];
  const BackArrow = lang === "ar" ? ArrowRight : ArrowLeft;

  return (
    <section className={`${styles.frame} ${styles.profile}`} data-testid="factory-profile"
      lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} aria-label={copy.details}>
      <header className={styles.profileHeader}>
        <button className={styles.back} type="button" onClick={onBack} data-testid="factory-back">
          <BackArrow size={18} aria-hidden="true" />{copy.back}
        </button>
        <h2 tabIndex={-1} data-testid="factory-profile-heading">{copy.details}</h2>
      </header>

      <div className={styles.summary}>
        <div className={styles.profileCover} aria-hidden="true"><Factory size={40} /></div>
        <div className={styles.summaryBody}>
          <FactoryIdentity factory={factory} lang={lang} Heading="h3" />
          <Capabilities factory={factory} lang={lang} />
          <FactoryFacts factory={factory} lang={lang} />
        </div>
        {actions && <div className={styles.actions}>{actions}</div>}
      </div>

      <section className={styles.catalog} data-testid="factory-products">
        <h3>{copy.products}</h3>
        {factory.products.length > 0 ? (
          <ul className={styles.products}>
            {factory.products.map((product, index) => (
              <li key={index} className={styles.card}>
                <div className={styles.productCover} aria-hidden="true"><Boxes size={32} /></div>
                <span>{product[lang]}</span>
              </li>
            ))}
          </ul>
        ) : <p>{copy.noProducts}</p>}
      </section>
    </section>
  );
}
