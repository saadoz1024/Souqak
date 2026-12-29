import {
  ArrowRight,
  ChartNoAxesCombined,
  Factory,
  Store,
  Truck,
} from "lucide-react";
import styles from "./directory.module.css";

const workspaces = [
  {
    id: "vendor",
    icon: Store,
    title: ["التاجر", "Vendor"],
    description: [
      "أدر المنتجات وتابع الطلبات وابحث عن مورّدين.",
      "Manage products, follow orders and find suppliers.",
    ],
  },
  {
    id: "supplier",
    icon: Truck,
    title: ["المورّد", "Supplier"],
    description: [
      "راجع عروض الأسعار والطلبات وتابع توفّر المنتجات.",
      "Review quotes, track orders and check product availability.",
    ],
  },
  {
    id: "investor",
    icon: ChartNoAxesCombined,
    title: ["المستثمر", "Investor"],
    description: [
      "قارن الفرص وتابع المتاجر المحفوظة ونشاطها.",
      "Compare opportunities and follow saved stores.",
    ],
  },
  {
    id: "factory",
    icon: Factory,
    title: ["المصنع", "Factory"],
    description: [
      "تتبّع طلبات التصنيع وعروض الأسعار والمنتجات.",
      "Track production requests, quotes and products.",
    ],
  },
];

// Original illustration. It contains no catalog data or third-party artwork.
function SupplyRoute() {
  return (
    <svg
      viewBox="0 0 550 260"
      className={styles.illustration}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="awning" x2=".3" y2="1">
          <stop stopColor="#c0a3ff" />
          <stop offset="1" stopColor="#8660df" />
        </linearGradient>
        <linearGradient id="van" x2=".2" y2="1">
          <stop stopColor="#fff" />
          <stop offset="1" stopColor="#ddd9fa" />
        </linearGradient>
        <g id="wheel">
          <circle r="19" fill="#221740" />
          <circle r="10" fill="#c0b3ea" />
          <circle r="5" fill="#706099" />
        </g>
        <g id="box">
          <path fill="#f5aa55" d="M0 0h48v42H0z" />
          <path fill="#ffc980" d="M0 0h48l-9-9H8z" />
          <path fill="#ffdfba" d="M19 0l2-9h6l2 9v14H19z" />
          <path stroke="#a45330" strokeWidth="2" d="M6 33h13m-13 4h7" />
          <path fill="#bf672f" opacity=".4" d="M46 0h2v42H0v-2h46z" />
        </g>
      </defs>
      <path
        d="M-10 228h557M68 230v-91h63V94h46M471 227V113h24v-9h17v9h18v114"
        stroke="#967bc7"
        strokeWidth="2"
        opacity=".5"
        fill="none"
      />
      <circle cx="371" cy="166" r="150" fill="#c4a6ff" opacity=".14" />
      <path
        d="M28 111C54 26 150 25 202 64s87-44 152-36"
        fill="none"
        stroke="#e4ceff"
        opacity=".75"
        strokeWidth="2"
        strokeDasharray="5 7"
      />
      <path
        d="M55 32c0 16-21 34-21 34S13 48 13 32a21 21 0 1142 0"
        fill="#ffb85e"
        transform="translate(10 37) scale(.78)"
      />
      <circle cx="36.5" cy="61" r="6" fill="#542e84" />
      <path
        d="m480 33 4 10 10 4-10 4-4 10-4-10-10-4 10-4ZM240 27l3 7 7 3-7 3-3 7-3-7-7-3 7-3Z"
        fill="#f5ddff"
      />
      <ellipse
        cx="287"
        cy="234"
        rx="248"
        ry="11"
        fill="#231237"
        opacity=".45"
      />
      <path d="M272 80h205v148H272z" fill="url(#van)" />
      <path d="M270 85h207v9H270z" fill="#b6a7db" />
      <path d="M376 21 498 78v12H252V78z" fill="#ebe6ff" />
      <path
        d="m253 78 123-57 121 57"
        fill="none"
        stroke="#bda1ff"
        strokeWidth="12"
        strokeLinejoin="round"
      />
      <path d="M303 119h143v109H303z" fill="#39235f" />
      <path d="M297 106h155v31H297z" fill="url(#awning)" />
      <path
        d="M305 113h139m-139 8h139m-139 8h139"
        stroke="#6845be"
        strokeWidth="2"
      />
      <g fill="#865fd3">
        <rect x="355" y="53" width="42" height="16" rx="5" />
        <path d="M278 149h16v6h-16zm177 0h16v6h-16z" />
      </g>
      <use href="#box" x="333" y="186" />
      <use href="#box" x="385" y="186" />
      <use href="#box" x="359" y="135" />
      <path d="M122 103q0-12 12-12h161q12 0 12 12v111H122Z" fill="url(#van)" />
      <path d="M135 132H88q-13 0-20 14l-20 40v34h87z" fill="#a384fa" />
      <path d="M88 144h35v37H64l15-31q3-6 9-6" fill="#34245d" />
      <path
        d="m84 147-14 30h9l14-30m7 0-15 30h4l15-30"
        opacity=".35"
        fill="#fff"
      />
      <rect x="43" y="203" width="270" height="16" rx="5" fill="#7752d6" />
      <path fill="#ffce81" d="M48 190h13v9H48zm251-4h8v13h-8z" />
      <rect x="110" y="188" width="13" height="4" rx="2" fill="#563582" />
      <g fill="#6d45b7" transform="translate(189 116)">
        <path d="m5 17 28-14 29 14-29 15zM4 22l27 14v29L4 51zm32 14 27-14v29L36 65z" />
        <path d="M-18 30H0v4h-18zm-9 10H0v4h-27z" />
      </g>
      <use href="#wheel" x="92" y="218" />
      <use href="#wheel" x="257" y="218" />
      <use href="#box" x="454" y="186" />
      <path
        d="M505 225q12-44 24-40 12 5-24 40m0 0q-19-48-5-50 12 0 5 50"
        fill="#85d9c5"
      />
    </svg>
  );
}

/** `stored`: the accounts' database is there, so the dashboards show no samples. */
export function Directory({ lang, stored = false }: { lang: "ar" | "en"; stored?: boolean }) {
  const ar = lang === "ar";
  const i = ar ? 0 : 1;
  return (
    <section className={styles.directory}>
      <div className={styles.top}>
        <h1>{ar ? "لوحات التحكم" : "Dashboards"}</h1>
        <a href="/">
          <Store size={18} />
          {ar ? "العودة إلى المتجر" : "Back to storefront"}
        </a>
      </div>
      <div className={styles.banner}>
        <div className={styles.copy}>
          <p>{ar ? "للتجّار" : "For vendors"}</p>
          <h2>
            {ar ? "ابحث عن مورّد لمتجرك" : "Find a supplier for your store"}
          </h2>
          <p>
            {ar
              ? "استكشف المنتجات وقارن المورّدين حسب المدينة والفئة."
              : "Explore products and compare suppliers by city and category."}
          </p>
          <a href="/vendor/home?tab=suppliers" data-testid="supplier-discovery">
            <span>{ar ? "تصفّح المورّدين" : "Browse suppliers"}</span>
            <ArrowRight size={19} />
          </a>
        </div>
        <SupplyRoute />
      </div>
      <h2>{ar ? "اختر لوحة التحكم" : "Choose your workspace"}</h2>
      <div className={styles.grid}>
        {workspaces.map(({ id, title, description, icon: Icon }) => (
          <a
            key={id}
            href={`/${id}/home`}
            data-area={id}
            onPointerMove={(event) => {
              if (event.pointerType !== "mouse") return;
              const el = event.currentTarget;
              const bounds = el.getBoundingClientRect();
              el.style.setProperty("--x", event.clientX - bounds.left + "px");
              el.style.setProperty("--y", event.clientY - bounds.top + "px");
            }}
          >
            <span className={styles.icon}>
              <Icon size={26} strokeWidth={1.7} />
            </span>
            <h3>{title[i]}</h3>
            <span className={styles.description}>{description[i]}</span>
            <ArrowRight className={styles.arrow} size={21} />
          </a>
        ))}
      </div>
      <p className={styles.note}>
        {stored
          ? ar
            ? "يعتمد ما يظهر لك على صلاحيات حسابك. لا يغيّر اختيار اللوحة صلاحياتك."
            : "What you see depends on your account’s permissions. Opening a dashboard does not change your permissions."
          : ar
            ? "بيانات تجريبية للمعاينة فقط. لا يغيّر اختيار اللوحة صلاحياتك."
            : "Sample data only. Opening a dashboard does not change your permissions."}
      </p>
    </section>
  );
}
