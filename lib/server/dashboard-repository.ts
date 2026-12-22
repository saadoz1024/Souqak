import type { DemoArea, DemoHome, DemoKpi, DemoTab } from "../demo-contract.ts";

// Trusted server adapter only. Re-resolve the current session and selection
// for each call. Bind query to its non-owner, read-only scoped transaction.
export interface DashboardTransaction {
  accountId: string;
  merchantId: string;
  asOf: string; // Riyadh business date
  query(sql: string, values: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

type Activity = { id: null } | {
  id: string; tab: string; status: string; date: string;
  title_ar: string; title_en: string; detail_ar: string; detail_en: string;
  quantity: number | null; amount_halalas: string | null;
};

const lists: Record<DemoArea, DemoTab[]> = {
  vendor: [
    { id: "orders", label: { ar: "الطلبات", en: "Orders" }, items: [] },
    { id: "products", label: { ar: "المنتجات", en: "Products" }, items: [] },
    { id: "notifications", label: { ar: "الإشعارات", en: "Notifications" }, items: [] },
  ],
  supplier: [
    { id: "quotes", label: { ar: "عروض الأسعار", en: "Quotations" }, items: [] },
    { id: "orders", label: { ar: "الطلبات", en: "Orders" }, items: [] },
    { id: "products", label: { ar: "المنتجات", en: "Products" }, items: [] },
    { id: "notifications", label: { ar: "الإشعارات", en: "Notifications" }, items: [] },
  ],
  investor: [
    { id: "stores", label: { ar: "المتاجر", en: "Stores" }, items: [] },
    { id: "opportunities", label: { ar: "الفرص", en: "Opportunities" }, items: [] },
    { id: "notifications", label: { ar: "الإشعارات", en: "Notifications" }, items: [] },
  ],
  factory: [
    { id: "requests", label: { ar: "طلبات التصنيع", en: "Manufacturing requests" }, items: [] },
    { id: "quotes", label: { ar: "عروض الأسعار", en: "Quotes" }, items: [] },
    { id: "products", label: { ar: "المنتجات", en: "Products" }, items: [] },
    { id: "notifications", label: { ar: "الإشعارات", en: "Notifications" }, items: [] },
  ],
};

// K1 home logic kept independent of the demo fixture graph.
const day = 86_400_000;
const toDate = (time: number) => new Date(time).toISOString().slice(0, 10);
function areaOf(action: unknown): DemoArea | null {
  switch (action) {
    case "vendor.home.read": return "vendor";
    case "supplier.home.read": return "supplier";
    case "investor.home.read": return "investor";
    case "factory.home.read": return "factory";
    default: return null;
  }
}

function cards(area: DemoArea, tabs: DemoTab[]): DemoKpi[] {
  function count(tab: string, status: string, ar: string, en: string): DemoKpi {
    const rows = tabs.find(group => group.id === tab)!.items;
    return {
      id: tab + "-" + status, tab, status, label: { ar, en }, unit: "count",
      value: rows.filter(item => item.status === status).length,
    };
  }
  switch (area) {
    case "vendor": return [
      count("orders", "new", "طلبات جديدة", "New orders"),
      count("orders", "processing", "قيد التنفيذ", "Processing"),
      count("orders", "completed", "طلبات مكتملة", "Completed orders"),
      count("products", "published", "منتجات منشورة", "Published products"),
    ];
    case "supplier": return [
      count("quotes", "new", "طلبات تسعير جديدة", "New quote requests"),
      count("quotes", "processing", "عروض قيد الإعداد", "Quotes in progress"),
      count("orders", "pending", "طلبات معلقة", "Pending orders"),
      count("products", "low", "مخزون منخفض", "Low stock"),
    ];
    case "investor": return [
      count("opportunities", "new", "فرص جديدة", "New opportunities"),
      count("stores", "saved", "متاجر محفوظة", "Saved stores"),
      count("stores", "watching", "متاجر قيد المتابعة", "Stores tracked"),
      count("opportunities", "reviewed", "فرص تمت مراجعتها", "Reviewed opportunities"),
    ];
    case "factory": return [
      count("requests", "new", "طلبات جديدة", "New requests"),
      count("requests", "review", "قيد المراجعة", "Under review"),
      count("requests", "ready", "جاهزة للتسعير", "Ready to quote"),
      count("requests", "completed", "طلبات مكتملة", "Completed requests"),
    ];
  }
}

// A denied gate produces no rows. An authorized empty list produces one
// null ID. Both authorization and the data share one statement snapshot.
const sql = `
  WITH allowed AS (
    SELECT 1 WHERE NOT EXISTS (
      SELECT FROM unnest($4::text[]) AS required(tab)
      WHERE (dashboard.reader($1,$2,required.tab) = $3::text) IS NOT TRUE
    )
  )
  SELECT a.id,a.tab,a.status,to_char(a.occurred,'YYYY-MM-DD') AS date,
         a.title_ar,a.title_en,a.detail_ar,a.detail_en,a.quantity,a.amount_halalas::text
  FROM allowed LEFT JOIN dashboard.activity a
    ON a.merchant_id=$1 AND a.area=$2 AND a.active AND a.tab=ANY($4::text[])
    AND a.occurred <= $5::date AND ($6::date IS NULL OR a.occurred >= $6)
  ORDER BY a.occurred DESC,a.id COLLATE "C"`;

export async function readDashboard(tx: DashboardTransaction | null, input: unknown): Promise<DemoHome | null> {
  if (!tx?.accountId || !tx.merchantId || !input || typeof input !== "object" ||
      Object.getPrototypeOf(input) !== Object.prototype) return null;
  const keys = Reflect.ownKeys(input);
  if (keys.some(key => key !== "action" && key !== "period")) return null;
  const area = areaOf(Object.getOwnPropertyDescriptor(input, "action")?.value);
  const period: unknown = keys.includes("period") ? Object.getOwnPropertyDescriptor(input, "period")?.value : "30d";
  if (!area || (period !== "7d" && period !== "30d" && period !== "90d" && period !== "all")) return null;
  const { asOf } = tx;
  const end = Date.parse(asOf);
  const tabs = lists[area].map<DemoTab>(({ id, label }) => ({ id, label: { ...label }, items: [] }));
  let start = period === "all" ? end : end - (Number(period.slice(0, -1)) - 1) * day;
  try {
    if (toDate(end) !== asOf) throw Error();
    const { rows } = await tx.query(sql, [tx.merchantId, area, tx.accountId, tabs.map(t => t.id),
      asOf, period === "all" ? null : toDate(start)]);
    if (!rows.length) return null;
    for (const row of rows as Activity[]) {
      if (row.id === null) continue;
      const tab = tabs.find(group => group.id === row.tab);
      if (!tab) throw Error();
      if (period === "all") start = Math.min(start, Date.parse(row.date));
      tab.items.push({
        id: row.id, date: row.date, status: row.status,
        title: { ar: row.title_ar, en: row.title_en }, detail: { ar: row.detail_ar, en: row.detail_en },
        ...(row.quantity !== null && { quantity: row.quantity }),
        ...(row.amount_halalas !== null && { amountHalalas: Number(row.amount_halalas) }),
      });
    }
    const dates = new Map<string, number>();
    for (const item of tabs[0].items) dates.set(item.date, (dates.get(item.date) ?? 0) + 1);
    const series = Array.from({ length: (end - start) / day + 1 }, (_, index) => {
      const date = toDate(start + index * day);
      return { date, value: dates.get(date) ?? 0 };
    });
    return { area, period, asOf, illustrative: true, kpis: cards(area, tabs), series, tabs };
  } catch {
    throw new Error("Dashboard unavailable");
  }
}
