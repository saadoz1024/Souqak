import { Building2, Info, MoveLeft, MoveRight, Truck } from "lucide-react";
import styles from "./shipping-panel.module.css";

// Draft, synthetic, not mounted on any route. Carrier choice stays in this form;
// nothing is saved or sent. Next and Cancel stay disabled until their flows exist.

const copy = {
  ar: {
    title: "إضافة شركة شحن جديدة",
    path: "مسار الصفحة",
    crumbs: ["الشحن", "إدارة شركات الشحن", "إضافة شركة شحن"],
    stepsLabel: "خطوات إضافة شركة الشحن",
    steps: ["اختيار الشركة", "إدخال البيانات", "تأكيد الاتصال"],
    heading: "اختر شركة الشحن",
    hint: "اختر من الشركات المتاحة أو أضف شركة مخصصة",
    note: "يمكنك إضافة شركة شحن واحدة أو أكثر حسب احتياجك",
    cancel: "إلغاء",
    next: "التالي",
    unavailable:
      "المتابعة والإلغاء غير متاحين في هذه المسودة. لن يتم حفظ أو إرسال أي بيانات.",
  },
  en: {
    title: "Add a new shipping company",
    path: "Page path",
    crumbs: ["Shipping", "Manage shipping companies", "Add a shipping company"],
    stepsLabel: "Steps to add a shipping company",
    steps: ["Choose company", "Enter details", "Confirm connection"],
    heading: "Choose a shipping company",
    hint: "Choose an available company or add a custom one",
    note: "You can add one or more shipping companies as you need",
    cancel: "Cancel",
    next: "Next",
    unavailable:
      "Next and Cancel are unavailable in this draft. Nothing is saved or sent.",
  },
};

// The repeated sample carrier remains visible for screen review.
const providers = [
  {
    id: "north-trail",
    ar: ["North Trail Demo", "مسار الشمال التجريبي"],
    en: ["North Trail Demo", "مسار الشمال التجريبي"],
  },
  {
    id: "amber-route",
    ar: ["Amber Route Demo", "طريق العنبر التجريبي"],
    en: ["Amber Route Demo", "طريق العنبر التجريبي"],
  },
  { id: "dune-link", ar: ["Dune Link Demo", "رابط الكثبان التجريبي"], en: ["Dune Link Demo", "رابط الكثبان التجريبي"] },
  {
    id: "custom",
    ar: ["شركة مخصصة", "أضف شركة شحن غير مدرجة"],
    en: ["Custom company", "Add an unlisted carrier"],
  },
  {
    id: "north-trail-repeat",
    ar: ["North Trail Demo", "مسار الشمال التجريبي"],
    en: ["North Trail Demo", "مسار الشمال التجريبي"],
  },
  {
    id: "coast-parcel",
    ar: ["طرود الساحل التجريبية", "طرود الساحل التجريبية"],
    en: ["Coast Parcel Demo", "طرود الساحل التجريبية"],
  },
];

export function VendorShippingPanel({ language }: { language: "ar" | "en" }) {
  const text = copy[language];
  const Arrow = language === "ar" ? MoveLeft : MoveRight;

  return (
    <section
      className={styles.panel}
      dir={language === "ar" ? "rtl" : "ltr"}
      lang={language}
      aria-labelledby="v038-title"
    >
      <div className={styles.body}>
        <header className={styles.header}>
          <h1 id="v038-title">{text.title}</h1>
          <nav aria-label={text.path}>
            <ol className={styles.crumbs}>
              {text.crumbs.map((crumb, index) => (
                <li
                  key={crumb}
                  aria-current={
                    index === text.crumbs.length - 1 ? "page" : undefined
                  }
                >
                  {crumb}
                </li>
              ))}
            </ol>
          </nav>
        </header>

        <ol className={styles.steps} aria-label={text.stepsLabel}>
          {text.steps.map((step, index) => (
            <li key={step} aria-current={index === 0 ? "step" : undefined}>
              <span className={styles.number}>{index + 1}</span>
              <span>{step}</span>
            </li>
          ))}
        </ol>

        <fieldset className={styles.chooser} aria-describedby="v038-hint">
          <legend className={styles.hidden}>{text.heading}</legend>
          <h2 aria-hidden="true">{text.heading}</h2>
          <p id="v038-hint" className={styles.hint}>
            {text.hint}
          </p>
          <div className={styles.grid}>
            {providers.map((provider) => {
              const [name, detail] = provider[language];
              const Mark = provider.id === "custom" ? Building2 : Truck;
              return (
                <label key={provider.id} className={styles.card}>
                  <input
                    type="radio"
                    name="v038-provider"
                    value={provider.id}
                    defaultChecked={provider.id === "amber-route"}
                  />
                  <span
                    className={
                      provider.id === "custom" ? styles.customMark : styles.mark
                    }
                  >
                    <Mark aria-hidden="true" size={24} strokeWidth={1.6} />
                  </span>
                  <bdi className={styles.name}>{name}</bdi>
                  <bdi className={styles.detail}>{detail}</bdi>
                </label>
              );
            })}
          </div>
          <p className={styles.note}>
            <Info aria-hidden="true" size={16} />
            {text.note}
          </p>
        </fieldset>
      </div>

      <footer className={styles.footer}>
        <p id="v038-unavailable">{text.unavailable}</p>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondary}
            disabled
            aria-describedby="v038-unavailable"
          >
            {text.cancel}
          </button>
          <button
            type="button"
            className={styles.primary}
            disabled
            aria-describedby="v038-unavailable"
          >
            {text.next}
            <Arrow aria-hidden="true" size={16} />
          </button>
        </div>
      </footer>
    </section>
  );
}
