import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CircleCheck,
  PackageCheck,
  Phone,
  Plus,
  Truck,
} from "lucide-react";
import styles from "./shipping-added.module.css";

// Draft, synthetic, not mounted on any route. It only shows the confirmation state
// after adding a custom carrier: nothing is saved or sent, and both actions stay
// unavailable until their destinations are approved.

const copy = {
  ar: {
    title: "إضافة شركة شحن جديدة",
    path: "مسار الصفحة",
    crumbs: ["الشحن", "إدارة شركات الشحن", "إضافة شركة شحن"],
    stepsLabel: "خطوات إضافة شركة الشحن",
    steps: ["أضف بيانات الشركة", "تأكيد الاتصال"],
    done: "مكتملة",
    heading: "تمت إضافة الشركة بنجاح !",
    hint: "تم حفظ شركة الشحن المخصصة وإضافتها إلى متجرك.",
    summary: "بيانات شركة الشحن",
    company: ["الشركة", "شركة التوصيل السريع"],
    phone: "رقم التواصل",
    // Fulfilment repeats the shipping value as designed: an open design question.
    shipping: ["طريقة الشحن", "سعر ثابت - 25.00 ر.س"],
    fulfilment: ["طريقة التنفيذ", "سعر ثابت - 25.00 ر.س"],
    status: ["الحالة", "مفعل"],
    add: "إضافة شركة شحن جديدة",
    back: "العودة إلى إدارة شركات الشحن",
    unavailable:
      "هذه معاينة ببيانات تجريبية: لم يتم حفظ أو إرسال أي شيء، والزران غير متاحين حتى يتم اعتماد وجهتهما.",
  },
  en: {
    title: "Add a new shipping company",
    path: "Page path",
    crumbs: ["Shipping", "Manage shipping companies", "Add a shipping company"],
    stepsLabel: "Steps to add a shipping company",
    steps: ["Add company details", "Confirm connection"],
    done: "completed",
    heading: "Company added successfully!",
    hint: "The custom shipping company was saved and added to your store.",
    summary: "Shipping company details",
    company: ["Company", "Express Delivery Company"],
    phone: "Contact number",
    shipping: ["Shipping method", "Flat rate - SAR 25.00"],
    fulfilment: ["Fulfilment method", "Flat rate - SAR 25.00"],
    status: ["Status", "Active"],
    add: "Add another shipping company",
    back: "Back to shipping companies",
    unavailable:
      "This is a preview with sample data: nothing was saved or sent, and both buttons are unavailable until their destinations are approved.",
  },
};

// Masked on purpose; it is not a real number.
const maskedPhone = "05xxxxccxx";

function Gem() {
  return (
    <svg
      className={styles.gem}
      viewBox="0 0 96 112"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="48" cy="60" r="44" fill="#f4eff9" />
      <path d="M28 40h40l14 18-34 40L14 58Z" fill="#b99bd9" />
      <path d="M28 40 38 58H14Zm40 0L58 58h24Z" fill="#dccbee" />
      <path d="M38 58h20L48 98Z" fill="#8d5cbc" />
      <path
        d="M28 40h40l14 18-34 40L14 58Zm-14 18h68M28 40l10 18 10-18 10 18 10-18M38 58l10 40 10-40"
        fill="none"
        stroke="#4b2a70"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="m78 8 4 12 12 4-12 4-4 12-4-12-12-4 12-4ZM17 22l3 8 8 3-8 3-3 8-3-8-8-3 8-3Z"
        fill="#ffcc33"
      />
    </svg>
  );
}

export function VendorShippingAdded({ language }: { language: "ar" | "en" }) {
  const text = copy[language];
  const Arrow = language === "ar" ? ArrowLeft : ArrowRight;
  const rows = [
    { key: "company", Icon: Building2, row: text.company },
    { key: "phone", Icon: Phone, row: [text.phone, maskedPhone] },
    { key: "shipping", Icon: Truck, row: text.shipping },
    { key: "fulfilment", Icon: PackageCheck, row: text.fulfilment },
    { key: "status", Icon: CircleCheck, row: text.status },
  ];

  return (
    <section
      className={styles.panel}
      dir={language === "ar" ? "rtl" : "ltr"}
      lang={language}
      aria-labelledby="v042-title"
    >
      <header className={styles.header}>
        <h1 id="v042-title">{text.title}</h1>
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
          <li key={step}>
            <span className={styles.number} aria-hidden="true">
              {index + 1}
            </span>
            <span>
              {step}
              <span className={styles.hidden}> ({text.done})</span>
            </span>
          </li>
        ))}
      </ol>

      <div className={styles.result}>
        <Gem />
        <h2>{text.heading}</h2>
        <p className={styles.hint}>{text.hint}</p>

        <dl className={styles.summary} aria-label={text.summary}>
          {rows.map(({ key, Icon, row: [label, value] }) => (
            <div key={key}>
              <dt>
                <span className={styles.icon}>
                  <Icon size={16} aria-hidden="true" />
                </span>
                {label}
              </dt>
              <dd className={key === "status" ? styles.badge : undefined}>
                {key === "phone" ? <bdi dir="ltr">{value}</bdi> : value}
              </dd>
            </div>
          ))}
        </dl>

        {/* aria-disabled keeps both reachable by keyboard so the reason is heard. */}
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondary}
            aria-disabled="true"
            aria-describedby="v042-unavailable"
          >
            <Plus size={18} aria-hidden="true" />
            {text.add}
          </button>
          <button
            type="button"
            className={styles.primary}
            aria-disabled="true"
            aria-describedby="v042-unavailable"
          >
            {text.back}
            <Arrow size={18} aria-hidden="true" />
          </button>
        </div>
        <p className={styles.reason} id="v042-unavailable">
          {text.unavailable}
        </p>
      </div>
    </section>
  );
}
