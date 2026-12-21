"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useSearchParams } from "next/navigation";
import {
  ArrowUpRight,
  ArrowLeftRight,
  Bell,
  Boxes,
  ChevronLeft,
  ClipboardList,
  Factory,
  FileText,
  Handshake,
  House,
  LayoutGrid,
  PackageSearch,
  RefreshCw,
  Store,
  TrendingUp,
} from "lucide-react";
import type { DemoArea, DemoHome, DemoPeriod } from "../../lib/demo-contract";
import {
  readHome,
  readSuppliers,
  readFactories,
  readComparison,
} from "./session";
import SupplierExplore from "./supplier-explore";
import InvestorExplore from "./investor-explore";
import VendorHome from "./vendor-home";
import type { VendorOverviewArtwork } from "../vendor-overview/artwork";
import SupplierHome from "./supplier-home";
import FactoryHome from "./factory-home";
import InvestorHome from "./investor-home";
import styles from "./role-home.module.css";

const views = {
  vendor: VendorHome,
  supplier: SupplierHome,
  factory: FactoryHome,
  investor: InvestorHome,
};
const icons: Record<string, typeof House> = {
  home: House,
  orders: ClipboardList,
  quotes: FileText,
  requests: Factory,
  products: Boxes,
  stores: Store,
  notifications: Bell,
  opportunities: TrendingUp,
  suppliers: Handshake,
  factories: Factory,
  compare: ArrowLeftRight,
};
const periods = {
  "7d": ["٧ أيام", "7 days"],
  "30d": ["٣٠ يومًا", "30 days"],
  "90d": ["٩٠ يومًا", "90 days"],
  all: ["الكل", "All time"],
} as const;

type State = { key: string; revision: number; data: DemoHome | "denied" | "failed" };

export function RoleHome({
  area,
  lang,
  recordLabel,
  vendorOverviewArtwork,
}: {
  area: DemoArea;
  lang: "ar" | "en";
  recordLabel: string;
  vendorOverviewArtwork?: VendorOverviewArtwork;
}) {
  const ar = lang === "ar";
  const params = useSearchParams();
  const requested = params.get("period");
  const period: DemoPeriod =
    requested === "7d" || requested === "90d" || requested === "all"
      ? requested
      : "30d";
  const [request, setRequest] = useState<State>();
  const [pair, setPair] = useState<[string, string]>();
  const [revision, refresh] = useState(0);
  const key = area + period;
  const response = request?.key === key ? request.data : undefined;
  const data = typeof response === "object" ? response : undefined;
  const asOf = data?.asOf;
  const compare = useCallback(
    () => (asOf ? readComparison(period, asOf) : Promise.resolve(null)),
    [period, asOf],
  );
  const content = useRef<HTMLDivElement>(null);
  const lastTab = useRef(params.get("tab") || "home");
  // Notifications carry no record data. Refresh the current period without
  // unmounting local filters or losing the selected status in history.
  useEffect(() => {
    if (area !== "vendor") return;
    const update = () => refresh((n) => n + 1);
    // Commit the pending state before the session check unhides the workspace.
    const returned = () => flushSync(update);
    const channel =
      typeof BroadcastChannel === "undefined"
        ? null
        : new BroadcastChannel("souqak-catalog");
    if (channel)
      channel.onmessage = (event) => {
        if (event.data === "refresh") update();
      };
    window.addEventListener("souqak-session-returned", returned);
    return () => {
      channel?.close();
      window.removeEventListener("souqak-session-returned", returned);
    };
  }, [area]);
  useEffect(() => {
    let current = true;
    async function load() {
      try {
        const result = await readHome(area, period);
        if (current) setRequest({ key, revision, data: result ?? "denied" });
      } catch {
        if (current) setRequest({ key, revision, data: "failed" });
      }
    }
    void load();
    return () => {
      current = false;
    };
  }, [key, area, period, revision]);

  const tabs = [
    { id: "home", label: { ar: "الرئيسية", en: "Overview" } },
    ...(data?.tabs ?? []),
    ...(area === "vendor"
      ? [{ id: "suppliers", label: { ar: "المورّدون", en: "Find suppliers" } }]
      : []),
    ...(area === "supplier"
      ? [{ id: "factories", label: { ar: "المصانع", en: "Find factories" } }]
      : []),
    ...(area === "investor"
      ? [
          {
            id: "compare",
            label: { ar: "مقارنة المتاجر", en: "Compare stores" },
          },
        ]
      : []),
  ];
  const tab = tabs.find((t) => t.id === params.get("tab"))?.id ?? "home";
  const status = params.get("status") ?? "";
  const View = views[area];
  function navigate(id: string, nextStatus = "", nextPeriod = period) {
    const query = new URLSearchParams();
    if (id !== "home") query.set("tab", id);
    if (nextStatus) query.set("status", nextStatus);
    if (nextPeriod !== "30d") query.set("period", nextPeriod);
    const next = location.pathname + (query.size ? "?" + query : "");
    if (next !== location.pathname + location.search)
      history.pushState(null, "", next);
  }
  useEffect(() => {
    if (!data) return;
    if (lastTab.current !== tab) {
      lastTab.current = tab;
      content.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }, [data, tab]);

  return (
    <div className={styles.frame}>
      <div className={styles.rail}>
        <a className={styles.back} href="/dashboards">
          <LayoutGrid size={18} />
          {ar ? "لوحات التحكم" : "Dashboards"}
          <ChevronLeft size={15} />
        </a>
        <nav aria-label={ar ? "التنقل في اللوحة" : "Dashboard navigation"}>
          {tabs.map(({ id, label }) => {
            const Icon = icons[id] ?? PackageSearch;
            return (
              <button
                key={id}
                type="button"
                data-testid={"nav-" + id}
                aria-current={id === tab ? "page" : undefined}
                onClick={() => navigate(id)}
              >
                <Icon size={18} />
                {label[lang]}
              </button>
            );
          })}
        </nav>
        <a className={styles.shop} href="/">
          <Store size={18} />
          {ar ? "المتجر" : "Storefront"}
        </a>
      </div>
      <div className={styles.work}>
        <div className={styles.toolbar}>
          <a
            className={styles.record}
            data-testid="protected-record"
            href={"/" + area}
          >
            {recordLabel}
            <ArrowUpRight size={17} />
          </a>
          {tab !== "suppliers" && tab !== "factories" && (
            <div
              className={styles.period}
              role="group"
              aria-label={ar ? "الفترة" : "Period"}
            >
              {(Object.keys(periods) as DemoPeriod[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  data-testid={"period-" + p}
                  aria-pressed={period === p}
                  onClick={() => navigate(tab, status, p)}
                >
                  {periods[p][ar ? 0 : 1]}
                </button>
              ))}
            </div>
          )}
        </div>
        {data ? (
          <>
            <div
              ref={content}
              tabIndex={-1}
              data-testid="home-view"
              data-period={period}
              data-tab={tab}
            >
              {area === "supplier" && tab === "factories" ? (
                <SupplierExplore
                  lang={lang}
                  period={period}
                  load={readFactories}
                />
              ) : area === "investor" && tab === "compare" ? (
                <InvestorExplore
                  lang={lang}
                  period={period}
                  load={compare}
                  selection={pair}
                  onSelection={setPair}
                />
              ) : (
                <View
                  lang={lang}
                  data={data}
                  tab={tab}
                  status={status}
                  onTab={navigate}
                  vendorOverviewArtwork={vendorOverviewArtwork}
                  onPeriod={(p) => navigate(tab, status, p)}
                  loadSuppliers={readSuppliers}
                  {...(area === "vendor" && tab === "products"
                    ? { productsRevalidating: request?.revision !== revision }
                    : {})}
                />
              )}
            </div>
          </>
        ) : (
          <div className={styles.notice}>
            <h1>{ar ? "لوحة التحكم" : "Dashboard"}</h1>
            {response === undefined ? (
              <p role="status">
                {ar ? "جارٍ تحميل البيانات…" : "Loading dashboard…"}
              </p>
            ) : (
              <p role="alert">
                {response === "denied"
                  ? ar
                    ? "لا يمكنك عرض هذه اللوحة."
                    : "You can’t view this dashboard."
                  : ar
                    ? "تعذّر تحميل البيانات."
                    : "Couldn’t load dashboard data."}
              </p>
            )}
            {response === "failed" && (
              <button
                type="button"
                onClick={() => {
                  setRequest(undefined);
                  refresh((n) => n + 1);
                }}
              >
                <RefreshCw size={18} />
                {ar ? "إعادة المحاولة" : "Retry"}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
