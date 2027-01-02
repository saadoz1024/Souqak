export const customerListAction = "vendor.customers.read";
export const customerHistoryAction = "vendor.customer.history.read";

export type VendorReviewScope = Readonly<{ merchantId: string; action: string; parentId: string }>;
export type VendorReviewResult<T> = { kind: "ok"; data: T } | { kind: "denied" | "invalid" | "unavailable" };
type City = Readonly<{ en: string; ar: string }>;
type Activity = "recent" | "inactive" | "unknown";
type EventKind = "placed" | "fulfilled" | "returned";
type Order = Readonly<{ customerRef: string; placed: string; fulfilled?: string; returned?: string }>;
type Customer = Readonly<{ customerRef: string; city: City | null; historyCovered: boolean }>;
export type CustomerFixture = Readonly<{
  merchantId: string;
  storeId: string;
  customers: readonly Customer[];
  orders: readonly Order[];
}>;
export interface CustomersSource {
  load(merchantId: string): Promise<CustomerFixture | null>;
}
type List = { rows: { customerRef: string; city: City | null; activity: Activity }[] };
type History = { events: { date: string; kind: EventKind }[] };

const eventKinds = ["placed", "fulfilled", "returned"] as const;
const asOf = Date.parse("2026-12-15T00:00:00Z");
// Use explicit ISO-order fields to compare days independently of the local process timezone.
const isoDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit",
});
const reportingDay = Date.parse(isoDay.format(asOf));
const dayMs = 86_400_000;

function dateWithin(time: number, days: number) {
  if (!Number.isFinite(time) || time > asOf) return null;
  const date = isoDay.format(time);
  return Date.parse(date) >= reportingDay - (days - 1) * dayMs ? date : null;
}

function activity(orders: readonly Order[]): Activity {
  const times = orders.map(order => Date.parse(order.placed)).filter(time => time <= asOf);
  if (!times.length) return "unknown";
  return times.some(time => dateWithin(time, 30)) ? "recent" : "inactive";
}

export async function readCustomers(
  { merchantId, action, parentId }: VendorReviewScope, input: Record<string, unknown>, source: CustomersSource,
): Promise<VendorReviewResult<List | History | null>> {
  if (action !== customerListAction && action !== customerHistoryAction) return { kind: "denied" };
  if (Object.keys(input).length) return { kind: "invalid" };
  try {
    const snapshot = await source.load(merchantId);
    if (!snapshot || snapshot.merchantId !== merchantId) return { kind: "denied" };
    const orders = Map.groupBy(snapshot.orders, order => order.customerRef);
    if (action === customerListAction) {
      if (snapshot.storeId !== parentId) return { kind: "denied" };
      return { kind: "ok", data: { rows: snapshot.customers.map(({ customerRef, city }) => ({
        customerRef, city: city && { en: city.en, ar: city.ar }, activity: activity(orders.get(customerRef) ?? []),
      })) } };
    }
    const matches = snapshot.customers.filter(customer => customer.customerRef === parentId);
    if (matches.length !== 1) return { kind: "denied" };
    if (!matches[0]!.historyCovered) return { kind: "ok", data: null };
    const events = (orders.get(parentId) ?? []).flatMap(order => eventKinds.flatMap(kind => {
      const time = Date.parse(order[kind] ?? "");
      const date = dateWithin(time, 90);
      return date ? [{ date, kind, time }] : [];
    }));
    events.sort((left, right) => right.time - left.time);
    return { kind: "ok", data: { events: events.map(({ date, kind }) => ({ date, kind })) } };
  } catch {
    return { kind: "unavailable" };
  }
}
