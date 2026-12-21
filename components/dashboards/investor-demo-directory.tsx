"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Heart, LockKeyhole, MapPin, Search, SlidersHorizontal, Star } from "lucide-react";
import { Choice } from "../choice";
import Drawer from "./drawer";
import styles from "./investor-demo-directory.module.css";

type Lang = "ar" | "en";
type Label = readonly [ar: string, en: string];
const label = (lang: Lang, [ar, en]: Label) => (lang === "ar" ? ar : en);
const number = (value: number) => new Intl.NumberFormat("en-SA").format(value);

const categories = [
  ["العطور", "Perfume"],
  ["العناية الشخصية", "Personal care"],
  ["المكياج", "Makeup"],
  ["البخور والعود", "Incense and oud"],
] as const;

const cities = [
  ["الرياض", "Riyadh"],
  ["الدمام", "Dammam"],
  ["تبوك", "Tabuk"],
] as const;

const stores = [
  {
    id: "iris",
    name: ["دار السوسن", "Iris House"],
    category: 0,
    city: 0,
    revenue: 98750,
    growth: 32,
    followers: 11800,
    rating: 4.8,
  },
  {
    id: "dew",
    name: ["ندى كير", "Dew Care"],
    category: 1,
    city: 1,
    revenue: 92300,
    growth: 24,
    followers: 10200,
    rating: 4.8,
  },
  {
    id: "petal",
    name: ["لون البتلة", "Petal Color"],
    category: 2,
    city: 2,
    revenue: 89900,
    growth: 30,
    followers: 9700,
    rating: 4.8,
  },
  {
    id: "ember",
    name: ["عود الجمر", "Ember Oud"],
    category: 3,
    city: 0,
    revenue: 85400,
    growth: 25,
    followers: 8900,
    rating: 4.8,
  },
  {
    id: "breeze",
    name: ["نسيم المسك", "Musk Breeze"],
    category: 0,
    city: 1,
    revenue: 79850,
    growth: 29,
    followers: 8500,
    rating: 4.8,
  },
  {
    id: "grove",
    name: ["روتين النخيل", "Palm Routine"],
    category: 1,
    city: 2,
    revenue: 72500,
    growth: 26,
    followers: 7400,
    rating: 4.8,
  },
  {
    id: "dawn",
    name: ["ألوان الفجر", "Dawn Shades"],
    category: 2,
    city: 0,
    revenue: 68250,
    growth: 27,
    followers: 7900,
    rating: 4.8,
  },
  {
    id: "ridge",
    name: ["عود السراة", "Ridge Oud"],
    category: 3,
    city: 1,
    revenue: 64300,
    growth: 21,
    followers: 6800,
    rating: 4.7,
  },
  {
    id: "cloud",
    name: ["أثر السحاب", "Cloud Trace"],
    category: 0,
    city: 2,
    revenue: 59950,
    growth: 19,
    followers: 6100,
    rating: 4.6,
  },
] satisfies {
  id: string;
  name: Label;
  category: number;
  city: number;
  revenue: number;
  growth: number;
  followers: number;
  rating: number;
}[];
type DemoStore = (typeof stores)[number];

const unavailable: Label = [
  "غير متاح في العرض التجريبي",
  "Unavailable in the demo",
];
const all: Label = ["الكل", "All"];
const country: Label = ["المملكة العربية السعودية", "Saudi Arabia"];
const sar: Label = ["ر.س", "SAR"];
const analytics: Label[] = [
  ["أفضل المنتجات", "Top products"],
  ["معدل النمو", "Growth rate"],
  ["معدل الإرجاع", "Return rate"],
  ["متوسط قيمة الطلب", "Average order value"],
  ["المبيعات الشهرية", "Monthly sales"],
];
const plans = [
  {
    name: ["الباقة الأساسية", "Basic plan"],
    price: null,
    features: [
      ["إدارة الطلبات", "Order management"],
      ["إدارة المنتجات", "Product management"],
      ["تقارير أساسية", "Basic reports"],
      ["دعم حتى 100 طلب شهريًا", "Up to 100 orders per month"],
    ],
  },
  {
    name: ["الباقة الاحترافية", "Professional plan"],
    price: 299,
    features: [
      ["شركات شحن متعددة", "Multiple carriers"],
      ["تقارير وتحليلات متقدمة", "Advanced reports and analytics"],
      ["إشعارات مخصصة", "Custom notifications"],
      ["عدد طلبات غير محدود", "Unlimited orders"],
    ],
  },
  {
    name: ["الباقة المؤسسية", "Enterprise plan"],
    price: 399,
    features: [
      ["دعم مخصص", "Dedicated support"],
      ["صلاحيات متعددة", "Multiple permissions"],
      ["تكاملات API", "API integrations"],
      ["مدير حساب خاص", "Dedicated account manager"],
    ],
  },
] as const;

function StoreCard({
  lang,
  store,
  onOpen,
}: {
  lang: Lang;
  store: DemoStore;
  onOpen?: (trigger: HTMLButtonElement) => void;
}) {
  const name = label(lang, store.name);
  const unlock = label(lang, [
    "اشترك لمعلومات أكثر عن التاجر",
    "Subscribe for more merchant information",
  ]);

  return (
    <article className={styles.storeCard}>
      <div className={styles.cover}>
        {onOpen && (
          <button
            type="button"
            className={styles.favorite}
            disabled
            title={label(lang, unavailable)}
            aria-label={label(lang, [
              "أضف إلى المتاجر المحفوظة",
              "Add to saved stores",
            ])}
          >
            <Heart size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className={styles.storeBody}>
        <h2>{name}</h2>
        <p className={styles.location}>
          <MapPin size={15} aria-hidden="true" />
          {label(lang, country)}
        </p>
        <dl className={styles.storeMetrics}>
          <div>
            <dt>{label(lang, ["المتابعون", "Followers"])}</dt>
            <dd dir="ltr">{(store.followers / 1000).toFixed(1)}K</dd>
          </div>
          <div>
            <dt>{label(lang, ["التقييم", "Rating"])}</dt>
            <dd>
              <Star className={styles.star} size={15} aria-hidden="true" />
              {store.rating.toFixed(1)}
            </dd>
          </div>
        </dl>
        {onOpen && (
          <button
            type="button"
            className={styles.primary}
            aria-haspopup="dialog"
            aria-label={`${unlock} — ${name}`}
            onClick={(event) => onOpen(event.currentTarget)}
          >
            <LockKeyhole size={16} aria-hidden="true" />
            {unlock}
          </button>
        )}
      </div>
    </article>
  );
}

function PlanDrawer({
  lang,
  store,
  onClose,
}: {
  lang: Lang;
  store: DemoStore;
  onClose: () => void;
}) {
  return (
    <Drawer
      lang={lang}
      title={label(lang, ["افتح تحليلات المتجر", "Unlock store analytics"])}
      onClose={onClose}
    >
      <div className={styles.planDrawer}>
        <p className={styles.planIntro}>
          {label(lang, [
            "احصل على بيانات تفصيلية تساعدك على اتخاذ قرار استثماري أدق وأكثر ذكاء",
            "Get detailed data to make a more informed investment decision",
          ])}
        </p>
        <StoreCard lang={lang} store={store} />
        <ul className={styles.locked}>
          {analytics.map((item) => (
            <li key={item[1]}>
              <LockKeyhole size={16} aria-hidden="true" />
              {label(lang, item)}
            </li>
          ))}
        </ul>
        <section className={styles.planSection}>
          <h2>
            {label(lang, ["اختر الباقة المناسبة لك", "Choose your plan"])}
          </h2>
          <div className={styles.plans}>
            {plans.map(({ name, price, features }) => (
              <article
                className={styles.plan}
                key={name[1]}
                data-featured={price === 299}
              >
                <h3>{label(lang, name)}</h3>
                <strong className={styles.price}>
                  {price === null ? (
                    label(lang, ["مجاناً", "Free"])
                  ) : (
                    <>
                      <bdi>{price}</bdi> {label(lang, sar)}
                    </>
                  )}
                </strong>
                <small>
                  {price === null
                    ? label(lang, ["مجاني إلى الأبد", "Free forever"])
                    : label(lang, ["تجديد تلقائي شهريًا", "Renews monthly"])}
                </small>
                <ul>
                  {features.map((feature) => (
                    <li key={feature[1]}>
                      <Check size={15} aria-hidden="true" />
                      {label(lang, feature)}
                    </li>
                  ))}
                </ul>
                <button type="button" className={styles.control} disabled>
                  {label(lang, ["اختر الباقة", "Choose plan"])}
                </button>
              </article>
            ))}
          </div>
          <p className={styles.notice}>
            {label(lang, [
              "اختيار الباقات غير متاح في العرض التجريبي",
              "Plan selection is unavailable in the demo",
            ])}
          </p>
        </section>
      </div>
    </Drawer>
  );
}

const initialDirectoryFilters = { query: "", category: "", city: "" };
const directoryFilters = new Map<string, typeof initialDirectoryFilters>();

export function InvestorDemoDirectory({ lang }: { lang: Lang }) {
  const [filters, setFilters] = useState(initialDirectoryFilters);
  const { query, category, city } = filters;
  const [selected, setSelected] = useState<DemoStore | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const categoryLabelId = useId();
  const cityLabelId = useId();
  const search = query.trim().toLocaleLowerCase(lang);
  const filtered = stores.filter(
    (store) =>
      (!category || String(store.category) === category) &&
      (!city || String(store.city) === city) &&
      store.name.some((name) => name.toLocaleLowerCase(lang).includes(search)),
  );
  const searchLabel = label(lang, ["ابحث عن تاجر", "Search for a merchant"]);
  const inactive = label(lang, unavailable);

  useLayoutEffect(() => {
    const restoreFilters = () => {
      const entry = window.history.state?.investorDemoDirectoryEntry;
      setFilters(directoryFilters.get(entry) ?? initialDirectoryFilters);
    };
    restoreFilters();
    window.addEventListener("popstate", restoreFilters);
    return () => window.removeEventListener("popstate", restoreFilters);
  }, []);

  function updateFilters(change: Partial<typeof initialDirectoryFilters>) {
    // Store only an opaque entry ID in history. User input stays in memory.
    const state = window.history.state;
    const entry = state?.investorDemoDirectoryEntry ?? crypto.randomUUID();
    if (entry !== state?.investorDemoDirectoryEntry) {
      window.history.replaceState({ ...state, investorDemoDirectoryEntry: entry }, "");
    }
    const updated = { ...filters, ...change };
    directoryFilters.set(entry, updated);
    setFilters(updated);
  }

  useLayoutEffect(() => {
    if (!selected) trigger.current?.focus({ preventScroll: true });
  }, [selected]);

  return (
    <div
      className={styles.demo}
      lang={lang}
      dir={lang === "ar" ? "rtl" : "ltr"}
    >
      <header className={`${styles.heading} ${styles.between}`}>
        <div>
          <h1>{label(lang, ["استكشف المتاجر", "Explore stores"])}</h1>
          <p>
            {label(lang, [
              "اكتشف متاجر واعدة بناءً على الأداء والنمو",
              "Discover promising stores based on performance and growth",
            ])}
          </p>
        </div>
        <button
          type="button"
          className={styles.control}
          disabled
          title={inactive}
        >
          {label(lang, ["طلب عرض سعر", "Request a quote"])}
        </button>
      </header>
      <div className={styles.filters}>
        <label className={styles.search}>
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            aria-label={searchLabel}
            placeholder={`${searchLabel} ...`}
            value={query}
            onChange={(event) => updateFilters({ query: event.target.value })}
          />
        </label>
        <div className={styles.filter}>
          <span id={categoryLabelId}>
            {label(lang, ["التصنيف", "Category"])}
          </span>
          <Choice
            aria-labelledby={categoryLabelId}
            value={category}
            onChange={(event) => updateFilters({ category: event.target.value })}
          >
            <option value="">{label(lang, all)}</option>
            {categories.map((item, index) => (
              <option key={item[1]} value={index}>
                {label(lang, item)}
              </option>
            ))}
          </Choice>
        </div>
        <div className={styles.filter}>
          <span id={cityLabelId}>{label(lang, ["الموقع", "Location"])}</span>
          <Choice
            aria-labelledby={cityLabelId}
            value={city}
            onChange={(event) => updateFilters({ city: event.target.value })}
          >
            <option value="">{label(lang, all)}</option>
            {cities.map((item, index) => (
              <option key={item[1]} value={index}>
                {label(lang, item)}
              </option>
            ))}
          </Choice>
        </div>
        <button
          type="button"
          className={styles.control}
          disabled
          title={inactive}
        >
          {label(lang, ["نطاق الإيرادات: أي سعر", "Revenue range: Any"])}
        </button>
        <button
          type="button"
          className={styles.control}
          disabled
          title={inactive}
        >
          <SlidersHorizontal size={16} aria-hidden="true" />
          {label(lang, ["تصفية متقدمة", "Advanced filters"])}
        </button>
      </div>
      <div className={styles.between}>
        <div
          className={styles.chips}
          aria-label={label(lang, ["التصنيفات", "Categories"])}
          role="group"
        >
          {[all, ...categories].map((item, index) => {
            const value = index === 0 ? "" : String(index - 1);
            return (
              <button
                key={item[1]}
                type="button"
                className={styles.control}
                aria-pressed={category === value}
                onClick={() => updateFilters({ category: value })}
              >
                {label(lang, item)}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className={styles.control}
          disabled
          title={inactive}
        >
          {label(lang, ["الأحدث", "Newest"])}
        </button>
      </div>
      <div className={styles.storeGrid}>
        {filtered.map((store) => (
          <StoreCard
            key={store.id}
            lang={lang}
            store={store}
            onOpen={(button) => {
              trigger.current = button;
              setSelected(store);
            }}
          />
        ))}
      </div>
      {filtered.length === 0 && (
        <p className={styles.empty} role="status">
          {label(lang, ["لا توجد متاجر مطابقة", "No matching stores"])}
        </p>
      )}
      <footer
        className={styles.pagination}
        aria-label={label(lang, ["ترقيم الصفحات", "Pagination"])}
      >
        <p role="status">
          {filtered.length > 0
            ? label(lang, [
                `عرض 1 إلى ${filtered.length} من ${filtered.length} نتائج`,
                `Showing 1–${filtered.length} of ${filtered.length} results`,
              ])
            : label(lang, ["0 نتائج", "0 results"])}
        </p>
        <div className={styles.pageButtons}>
          <button type="button" disabled className={styles.control}>
            <ChevronLeft size={16} aria-hidden="true" />
            {label(lang, ["السابق", "Previous"])}
          </button>
          <span className={styles.currentPage} aria-current="page">
            1
          </span>
          <button type="button" disabled className={styles.control}>
            {label(lang, ["التالي", "Next"])}
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
        <button
          type="button"
          disabled
          className={styles.control}
          title={inactive}
        >
          {label(lang, ["عرض 10", "Show 10"])}
        </button>
      </footer>
      <p className={styles.notice}>
        {label(lang, [
          "خيارات الحفظ والفرز والتصفية الإضافية وترقيم الصفحات غير متاحة في العرض التجريبي",
          "Saving, sort, additional filters and pagination are unavailable in the demo",
        ])}
      </p>
      {selected && (
        <PlanDrawer
          lang={lang}
          store={selected}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
