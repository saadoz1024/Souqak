import type { DemoPeriod } from "../../lib/demo-contract.ts";
import type { ComparedStore, StoreComparison } from "../../lib/demo-discovery-contract.ts";

type Language = "ar" | "en";
export type ComparisonLoader = () => Promise<StoreComparison | null>;
export type ComparisonPair = [string, string];

function findPair({ items }: StoreComparison, [firstId, secondId]: ComparisonPair) {
  const first = items.find(store => store.id === firstId);
  const second = items.find(store => store.id === secondId);
  return first && second && firstId !== secondId ? [first, second] : null;
}

export async function readComparison(
  load: ComparisonLoader,
  period: DemoPeriod,
  requiredPair?: ComparisonPair,
) {
  try {
    const data = await load();
    if (data === null) return "denied";
    if (data.period !== period || !data.illustrative || data.source !== "synthetic-order-samples") {
      return "failed";
    }
    return requiredPair && !findPair(data, requiredPair) ? "missing" : data;
  } catch {
    return "failed";
  }
}

export async function readInvestorReport(
  load: ComparisonLoader,
  period: DemoPeriod,
  pair: ComparisonPair,
  signal: AbortSignal,
) {
  if (signal.aborted) return;
  const data = await readComparison(load, period);
  if (signal.aborted) return;
  if (typeof data === "string") return data;

  const stores = findPair(data, pair);
  return stores ? { stores, projection: data } : "missing";
}

export function comparisonDate(value: string, lang: Language) {
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  }).format(new Date(value));
}

export const metrics = [
  { key: "orderCount", ar: "عدد الطلبات", en: "Order count" },
  { key: "totalHalalas", ar: "إجمالي قيمة الطلبات", en: "Total order value" },
  { key: "averageOrderHalalas", ar: "متوسط قيمة الطلب", en: "Average order value" },
  { key: "activeDays", ar: "الأيام النشطة", en: "Active days" },
] as const;

export function comparisonCell(store: ComparedStore, key: typeof metrics[number]["key"], lang: Language) {
  const ar = lang === "ar";
  if (!store.available) return ar ? "غير متاح" : "Unavailable";
  if (key === "averageOrderHalalas" && store.orderCount === 0) {
    return ar ? "لا ينطبق" : "Not applicable";
  }
  const value = store[key];
  if (value === null || store.orderCount === null) return ar ? "لا توجد بيانات" : "No coverage";
  const locale = ar ? "ar-SA-u-nu-arab" : "en";
  if (key === "totalHalalas" || key === "averageOrderHalalas") {
    const halalas = BigInt(value);
    const fraction = (halalas % 100n).toLocaleString(locale, { minimumIntegerDigits: 2 });
    return new Intl.NumberFormat(locale, { style: "currency", currency: "SAR" })
      .formatToParts(halalas / 100n)
      .map(part => part.type === "fraction" ? fraction : part.value)
      .join("");
  }
  return value.toLocaleString(locale);
}

export function reportCoverage(store: ComparedStore, lang: Language) {
  const ar = lang === "ar";
  if (!store.available) return ar ? "غير متاح" : "Unavailable";
  if (store.orderCount === null) return ar ? "لا توجد بيانات" : "No coverage";
  if (store.totalHalalas === null || store.activeDays === null ||
    (store.orderCount > 0 && store.averageOrderHalalas === null)) {
    return ar ? "تغطية جزئية" : "Partial coverage";
  }
  return ar ? "تغطية متاحة" : "Covered";
}
