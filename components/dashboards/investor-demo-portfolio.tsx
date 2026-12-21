"use client";

import type { DemoHome } from "../../lib/demo-contract";

import Link from "next/link";
import { useId, useLayoutEffect, useRef, useState } from "react";
import {
  Bell,
  ChartNoAxesCombined,
  Check,
  ChevronLeft,
  ChevronRight,
  EllipsisVertical,
  Eye,
  Heart,
  LockKeyhole,
  MapPin,
  MessageCircle,
  Search,
  SlidersHorizontal,
  Star,
  Store,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Choice } from "../choice";
import Drawer from "./drawer";
import styles from "./investor-demo-portfolio.module.css";

type Lang = "ar" | "en";
type View = "portfolio" | "directory" | "comparison" | "analytics" | "chat";
type Props = { lang: Lang; hrefFor: (view: View) => string; watchlist?: DemoHome };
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
type DemoStore = (typeof stores)[number] | { id: string; name: Label; detail: Label };

function watchlistStores(data: DemoHome): DemoStore[] {
  return (data.tabs.find(tab => tab.id === "stores")?.items ?? []).map(item => ({
    id: item.id,
    name: [item.title.ar, item.title.en],
    detail: [item.detail.ar, item.detail.en],
  }));
}

const unavailable: Label = [
  "غير متاح في العرض التجريبي",
  "Unavailable in the demo",
];
const all: Label = ["الكل", "All"];
const showAll: Label = ["عرض الكل", "Show all"];
const country: Label = ["المملكة العربية السعودية", "Saudi Arabia"];
const sar: Label = ["ر.س", "SAR"];
const kpis = [
  {
    name: ["المتاجر في قائمتك", "Stores on your list"],
    value: "23",
    icon: Store,
  },
  {
    name: ["متوسط النمو الشهري", "Average monthly growth"],
    value: "+18%",
    icon: TrendingUp,
  },
  { name: ["إجمالي الإيرادات", "Total revenue"], value: "2,567", icon: Wallet },
  {
    name: ["فرص جديدة", "New opportunities"],
    value: "124",
    icon: ChartNoAxesCombined,
  },
] as const;
const shortcuts = [
  {
    name: ["استكشف متجر جديد", "Explore stores"],
    description: ["ابحث عن فرص استثمارية", "Find investment opportunities"],
    icon: Store,
    view: "directory",
  },
  {
    name: ["المتاجر المحفوظة", "Saved stores"],
    description: ["عرض ومتابعة المتاجر", "View and follow stores"],
    icon: Star,
    view: null,
  },
  {
    name: ["مقارنة المتاجر", "Compare stores"],
    description: ["قارن أداء المتاجر", "Compare store performance"],
    icon: ChartNoAxesCombined,
    view: "comparison",
  },
  {
    name: ["الرسائل", "Messages"],
    description: ["فتح المحادثات", "Open conversations"],
    icon: MessageCircle,
    view: "chat",
  },
] as const;
const columns: Label[] = [
  ["التاجر", "Merchant"],
  ["الفئة", "Category"],
  ["التقييم", "Rating"],
  ["نمو (30 يوم)", "Growth (30 days)"],
  ["الإيرادات الشهرية", "Monthly revenue"],
  ["المتابعون", "Followers"],
  ["الإجراءات", "Actions"],
];
const activity = [
  [
    ["ارتفع نمو متجر", "Store growth increased"],
    ["ارتفع نمو دار السوسن بنسبة 12%", "Iris House growth increased by 12%"],
  ],
  [
    ["متجر جديد", "New store"],
    ["تمت إضافة متجر للمراقبة", "A store was added to the watchlist"],
  ],
  [
    ["تم استلام دفعة", "Payment received"],
    ["دفعة تجريبية بقيمة 120 ر.س", "Sample payment of SAR 120"],
  ],
  [
    ["رسالة جديدة", "New message"],
    ["رسالة من دار السوسن", "A message from Iris House"],
  ],
] as const;
const chartSeries = [
  {
    name: ["النمو (%)", "Growth (%)"],
    color: "#487d36",
    points:
      "0,160 45,142 90,154 135,119 180,126 225,113 270,125 315,97 360,111 405,88 450,94 495,71 540,83 585,59 630,63",
  },
  {
    name: ["الطلبات", "Orders"],
    color: "#bb5749",
    points:
      "0,147 45,106 90,120 135,92 180,109 225,81 270,95 315,66 360,77 405,56 450,69 495,43 540,52 585,42 630,29",
  },
  {
    name: ["الإيرادات (ر.س)", "Revenue (SAR)"],
    color: "#7444a4",
    points:
      "0,113 45,90 90,103 135,73 180,80 225,53 270,69 315,51 360,59 405,33 450,45 495,25 540,36 585,20 630,11",
  },
] as const;

function StorePerformance({ lang }: { lang: Lang }) {
  const headingId = useId();
  const descriptionId = useId();
  const gradientId = useId();
  const heading = label(lang, [
    "أداء المتاجر في آخر 30 يوم",
    "Store performance over the last 30 days",
  ]);

  return (
    <section className={`${styles.panel} ${styles.performance}`} aria-labelledby={headingId}>
      <div className={styles.performanceHeader}>
        <h2 id={headingId}>{heading}</h2>
        <ul className={styles.legend} role="list" aria-label={label(lang, ["سلاسل الرسم البياني", "Chart series"])}>
          {[...chartSeries].reverse().map(({ name, color }) => (
            <li key={name[1]}>
              <i style={{ backgroundColor: color }} aria-hidden="true" />
              {label(lang, name)}
            </li>
          ))}
        </ul>
        <button
          type="button"
          className={styles.control}
          disabled
          title={label(lang, unavailable)}
        >
          {label(lang, ["آخر 30 يوم", "Last 30 days"])}
        </button>
      </div>
      <div className={styles.chart} dir="ltr">
        <ul className={styles.axis} aria-hidden="true">
          {[1000, 900, 800, 700, 600, 500].map((tick) => (
            <li key={tick}>{number(tick)}</li>
          ))}
        </ul>
        <svg
          viewBox="0 0 630 180"
          preserveAspectRatio="none"
          role="img"
          aria-labelledby={headingId}
          aria-describedby={descriptionId}
        >
          <defs>
            {chartSeries.map(({ name, color }, index) => (
              <linearGradient key={name[1]} id={`${gradientId}-${index}`} x2="0" y2="100%">
                <stop stopColor={color} stopOpacity="0.2" />
                <stop offset="100%" stopColor={color} stopOpacity="0" />
              </linearGradient>
            ))}
          </defs>
          {[0, 36, 72, 108, 144, 180].map((y) => (
            <line key={y} x1="0" x2="630" y1={y} y2={y} stroke="#e9ebf0" />
          ))}
          {chartSeries.map(({ name, points }, index) => (
            <polygon key={name[1]} points={`${points} 630,180 0,180`} fill={`url(#${gradientId}-${index})`} />
          ))}
          {chartSeries.map(({ name, color, points }) => (
            <polyline
              key={name[1]}
              points={points}
              fill="none"
              stroke={color}
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        <ul className={styles.days} aria-hidden="true">
          {Array.from({ length: 15 }, (_, index) => (index + 1) * 2).map(
            (day) => (
              <li key={day}>{day}</li>
            ),
          )}
        </ul>
      </div>
      <p className={styles.chartDescription} id={descriptionId}>
        {label(lang, [
          "يعرض الرسم بيانات تجريبية على مدى 30 يوماً. ترتفع الإيرادات والطلبات والنمو إجمالاً مع بعض التراجع خلال الفترة.",
          "This chart uses sample data for 30 days. Revenue, orders and growth rise overall, with some dips along the way.",
        ])}
      </p>
    </section>
  );
}

export function InvestorDemoPortfolio({ lang, hrefFor, watchlist }: Props) {
  const tableId = useId();
  const inactive = label(lang, unavailable);
  const rows = watchlist ? watchlistStores(watchlist) : stores.slice(0, 7);
  const notices = watchlist?.tabs.find(tab => tab.id === "notifications")?.items;
  const visibleActivity = watchlist ? (notices ?? []).map(item => ({
    id: item.id, title: item.title[lang], detail: item.detail[lang],
    date: new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(item.date)),
  })) : activity.map(([title, description]) => ({
    id: title[1], title: label(lang, title), detail: label(lang, description),
    date: label(lang, ["منذ 5 دقائق", "5 minutes ago"]),
  }));
  const values = watchlist ? [
    number(rows.length), "—", "—", number(watchlist.kpis.find(kpi => kpi.id === "opportunities-new")?.value ?? 0),
  ] : kpis.map(kpi => kpi.value);

  return (
    <div
      className={styles.demo}
      lang={lang}
      dir={lang === "ar" ? "rtl" : "ltr"}
    >
      <header className={styles.heading}>
        <h1>{label(lang, ["أهلاً يوسف", "Welcome, Youssef"])}</h1>
        <p>
          {label(lang, [
            "تابع أفضل المتاجر لنساعدك في اتخاذ قرارات استثمارية ذكية",
            "Follow top stores to make informed investment decisions",
          ])}
        </p>
      </header>
      <dl className={styles.kpis}>
        {kpis.map(({ name, icon: Icon }, index) => (
          <div key={name[1]} className={styles.kpi}>
            <dt>
              {label(lang, name)}
              <span className={styles.iconDisc} aria-hidden="true"><Icon size={22} /></span>
            </dt>
            <dd>
              <bdi>{values[index]}</bdi>
              {!watchlist && index === 2 && <> {label(lang, sar)}</>}
            </dd>
          </div>
        ))}
      </dl>
      <section className={styles.panel}>
        <h2>{label(lang, ["إجراءات سريعة", "Quick actions"])}</h2>
        <div className={styles.shortcuts}>
          {shortcuts.map(({ name, description, icon: Icon, view }) => {
            const content = (
              <>
                <span className={styles.iconDisc}>
                  <Icon size={20} aria-hidden="true" />
                </span>
                <span>
                  <strong>{label(lang, name)}</strong>
                  <small>{label(lang, description)}</small>
                </span>
              </>
            );
            return view ? (
              <Link key={name[1]} className={styles.shortcut} href={hrefFor(view)} prefetch={false}>
                {content}
              </Link>
            ) : (
              <button
                key={name[1]}
                type="button"
                className={styles.shortcut}
                disabled
                title={inactive}
              >
                {content}
              </button>
            );
          })}
        </div>
      </section>
      <section className={styles.tablePanel} aria-labelledby={tableId}>
        <div className={styles.tableTitle}>
          <h2 id={tableId}>
            {label(lang, [
              "المتاجر في قائمتك الاستثمارية",
              "Stores in your portfolio",
            ])}
          </h2>
          <button
            type="button"
            className={styles.textButton}
            disabled
            title={inactive}
          >
            {label(lang, showAll)}
          </button>
        </div>
        <table className={styles.table} role="table" aria-labelledby={tableId}>
          <thead role="rowgroup">
            <tr role="row">
              {columns.map((column) => (
                <th key={column[1]} scope="col" role="columnheader">
                  {label(lang, column)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((store) => {
              const metrics = "category" in store ? [
                label(lang, categories[store.category]),
                store.rating.toFixed(1),
                <bdi key="growth">+{store.growth}%</bdi>,
                <span key="revenue">
                  <bdi>{number(store.revenue)}</bdi> {label(lang, sar)}
                </span>,
                <bdi key="followers">
                  {(store.followers / 1000).toFixed(1)}K
                </bdi>,
              ] : ["—", "—", "—", "—", "—"];
              return (
                <tr key={store.id} role="row">
                  <th scope="row" role="rowheader">
                    <strong>{label(lang, store.name)}</strong>
                    <small>{label(lang, "detail" in store ? store.detail : cities[store.city])}</small>
                  </th>
                  {metrics.map((metric, index) => (
                    <td
                      key={columns[index + 1][1]}
                      role="cell"
                      className={index === 2 ? styles.growth : undefined}
                    >
                      <span className={styles.cellLabel} aria-hidden="true">
                        {label(lang, columns[index + 1])}
                      </span>
                      {metric}
                    </td>
                  ))}
                  <td role="cell">
                    <span className={styles.cellLabel} aria-hidden="true">
                      {label(lang, columns[6])}
                    </span>
                    <span className={styles.rowActions}>
                      <button
                        type="button"
                        disabled
                        title={inactive}
                        aria-label={label(lang, [
                          "عرض التاجر",
                          "View merchant",
                        ])}
                      >
                        <Eye size={16} />
                      </button>
                      <button
                        type="button"
                        disabled
                        title={inactive}
                        aria-label={label(lang, ["المزيد", "More actions"])}
                      >
                        <EllipsisVertical size={16} />
                      </button>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className={styles.notice} role="status">
          {label(lang, ["لا توجد متاجر في قائمة المتابعة", "Your watchlist is empty"])}
        </p>}
        <p className={styles.notice}>
          {label(lang, [
            "عرض القائمة الكاملة وإجراءات المتاجر غير متاحة في العرض التجريبي",
            "The full list and merchant actions are unavailable in the demo",
          ])}
        </p>
      </section>
      <div className={styles.lower}>
        {watchlist ? <section className={styles.panel}>
          <h2>{label(lang, ["أداء المتاجر", "Store performance"])}</h2>
          <p className={styles.notice}>{inactive}</p>
        </section> : <StorePerformance lang={lang} />}
        <section className={styles.panel}>
          <div className={styles.between}>
            <h2>{label(lang, ["الإشعارات", "Notifications"])}</h2>
            <button
              type="button"
              className={styles.textButton}
              disabled
              title={inactive}
            >
              {label(lang, showAll)}
            </button>
          </div>
          <ul className={styles.activity}>
            {visibleActivity.map(({ id, title, detail, date }) => (
              <li key={id}>
                <Bell size={16} aria-hidden="true" />
                <div>
                  <strong>{title}</strong>
                  <small>{detail}</small>
                  <small>{date}</small>
                </div>
              </li>
            ))}
          </ul>
          {visibleActivity.length === 0 && <p className={styles.notice} role="status">
            {label(lang, ["لا توجد إشعارات", "No notifications"])}
          </p>}
        </section>
      </div>
    </div>
  );
}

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
          {"detail" in store ? label(lang, store.detail) : <>
            <MapPin size={15} aria-hidden="true" />
            {label(lang, country)}
          </>}
        </p>
        <dl className={styles.storeMetrics}>
          <div>
            <dt>{label(lang, ["المتابعون", "Followers"])}</dt>
            <dd dir="ltr">{"followers" in store ? (store.followers / 1000).toFixed(1) + "K" : "—"}</dd>
          </div>
          <div>
            <dt>{label(lang, ["التقييم", "Rating"])}</dt>
            <dd>
              <Star className={styles.star} size={15} aria-hidden="true" />
              {"rating" in store ? store.rating.toFixed(1) : "—"}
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

const directoryPageSize = 10;
const initialDirectoryState = { query: "", category: "", city: "", page: 1 };
const directoryEntries = new Map<string, typeof initialDirectoryState>();

export function InvestorDemoDirectory({ lang, watchlist }: Props) {
  const [directoryState, setDirectoryState] = useState(initialDirectoryState);
  const { query, category, city } = directoryState;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const categoryLabelId = useId();
  const cityLabelId = useId();
  const search = query.trim().toLocaleLowerCase(lang);
  const candidates = watchlist ? watchlistStores(watchlist) : stores;
  const selected = candidates.find(store => store.id === selectedId);
  const filtered = candidates.filter(
    (store) =>
      (!category || ("category" in store && String(store.category) === category)) &&
      (!city || ("city" in store && String(store.city) === city)) &&
      store.name.some((name) => name.toLocaleLowerCase(lang).includes(search)),
  );
  const total = filtered.length;
  const lastPage = Math.max(1, Math.ceil(total / directoryPageSize));
  const page = Math.min(directoryState.page, lastPage);
  const start = (page - 1) * directoryPageSize;
  const end = Math.min(start + directoryPageSize, total);
  const searchLabel = label(lang, ["ابحث عن تاجر", "Search for a merchant"]);
  const inactive = label(lang, unavailable);

  useLayoutEffect(() => {
    const restoreEntry = () => {
      const entry = window.history.state?.investorDemoDirectoryEntry;
      setDirectoryState(directoryEntries.get(entry) ?? initialDirectoryState);
    };
    restoreEntry();
    window.addEventListener("popstate", restoreEntry);
    return () => window.removeEventListener("popstate", restoreEntry);
  }, []);

  function saveDirectoryState(updated: typeof initialDirectoryState) {
    // Store only an opaque entry ID in history. User input stays in memory.
    const state = window.history.state;
    const entry = state?.investorDemoDirectoryEntry ?? crypto.randomUUID();
    if (entry !== state?.investorDemoDirectoryEntry) {
      window.history.replaceState({ ...state, investorDemoDirectoryEntry: entry }, "");
    }
    directoryEntries.set(entry, updated);
    setDirectoryState(updated);
  }

  function updateFilters(change: Partial<Omit<typeof initialDirectoryState, "page">>) {
    const updated = { ...directoryState, ...change };
    if (updated.query === query && updated.category === category && updated.city === city) return;
    saveDirectoryState({ ...updated, page: 1 });
  }

  function goToPage(nextPage: number) {
    if (nextPage < 1 || nextPage > lastPage) return;
    saveDirectoryState({ ...directoryState, page: nextPage });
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
            disabled={!!watchlist}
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
            disabled={!!watchlist}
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
                disabled={!!watchlist && value !== ""}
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
        {filtered.slice(start, end).map((store) => (
          <StoreCard
            key={store.id}
            lang={lang}
            store={store}
            onOpen={(button) => {
              trigger.current = button;
              setSelectedId(store.id);
            }}
          />
        ))}
      </div>
      {total === 0 && (
        <p className={styles.empty}>
          {label(lang, ["لا توجد متاجر مطابقة", "No matching stores"])}
        </p>
      )}
      <footer
        className={styles.pagination}
        aria-label={label(lang, ["ترقيم الصفحات", "Pagination"])}
      >
        <p role="status">
          {total > 0
            ? label(lang, [
                `عرض ${number(start + 1)} إلى ${number(end)} من ${number(total)} نتيجة`,
                `Showing ${number(start + 1)}–${number(end)} of ${number(total)} results`,
              ])
            : label(lang, ["0 نتائج", "0 results"])}
        </p>
        <div className={styles.pageButtons}>
          <button
            type="button"
            aria-disabled={page === 1}
            className={styles.control}
            onClick={() => goToPage(page - 1)}
          >
            <ChevronLeft size={16} aria-hidden="true" />
            {label(lang, ["السابق", "Previous"])}
          </button>
          <span className={styles.currentPage} aria-current="page">
            {number(page)}
          </span>
          <button
            type="button"
            aria-disabled={page === lastPage}
            className={styles.control}
            onClick={() => goToPage(page + 1)}
          >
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
          {label(lang, [`عرض ${directoryPageSize}`, `Show ${directoryPageSize}`])}
        </button>
      </footer>
      <p className={styles.notice}>
        {label(lang, [
          "خيارات الحفظ والفرز والتصفية الإضافية غير متاحة في العرض التجريبي",
          "Saving, sort and additional filters are unavailable in the demo",
        ])}
      </p>
      {selected && (
        <PlanDrawer
          lang={lang}
          store={selected}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}
