// The home of a vendor's store (V010 before it opens, V053 afterwards). Server only.
// Every part has its own right and its own answer. What was refused or could not be read is never shown as 0.
import type { Locale } from "./catalog.ts";
import { readOverview } from "./server/ledger.ts";
import { listNotices, type Notice } from "./server/notifications.ts";
import { readOpening, type Opening } from "./server/opening.ts";
import { listProducts } from "./server/products.ts";
import { storeFigures } from "./server/reports.ts";
import type { Member } from "./server/request.ts";
import { searchStoreOrders, type StoreOrderPage } from "./server/store-orders.ts";
import { readPage } from "./server/store-settings.ts";
import { day } from "./vendor-orders.ts";

/** What one read gave, or why it gave nothing. */
export type Part<T> = { value: T; why?: undefined } | { value?: undefined; why: "denied" | "failed" };

/** In halalas. `onTheWay` was earned and cannot be taken out yet, `inTransfer` is on its way to the bank. */
export type Money = { available: number; onTheWay: number; inTransfer: number; simulated: boolean };

export type Home = {
  opening: Part<Opening>;
  orders: Part<Pick<StoreOrderPage, "all" | "orders">>;
  money: Part<Money>;
  products: Part<number>;
  /** Of the last year, in halalas. The server has no number for all time. */
  sales: Part<number>;
  /** Null when the store has written none. */
  email: Part<string | null>;
  notices: Part<Notice[]>;
};

type Read<T> = Promise<{ ok: true; value: T } | { ok: false; code: string }>;

async function part<A, T>(name: keyof Home, read: Read<A>, pick: (answer: A) => T): Promise<Part<T>> {
  try {
    const found = await read;
    return found.ok ? { value: pick(found.value) } : { why: found.code === "denied" ? "denied" : "failed" };
  } catch (error) {
    console.error(`The store's home could not read "${name}":`, (error as { code?: unknown } | null)?.code ?? "without a code");
    return { why: "failed" };
  }
}

/** One year of days in Riyadh, which has no summer time. Today is the last of them. */
export function lastYear(now: number): { from: string; to: string } {
  const at = (days: number) => new Date(now + 3 * 3_600_000 - days * 86_400_000).toISOString().slice(0, 10);
  return { from: at(364), to: at(0) };
}

export async function readHome(member: Member, now = Date.now()): Promise<Home> {
  const [opening, orders, money, products, sales, email, notices] = await Promise.all([
    part("opening", readOpening(member), answer => answer),
    part("orders", searchStoreOrders(member, { size: "5" }), answer => ({ all: answer.all, orders: answer.orders })),
    part("money", readOverview(member) as Read<unknown>, answer => {
      const { availableMinor, onTheWayMinor, inTransferMinor, simulated } =
        answer as { availableMinor: number; onTheWayMinor: number; inTransferMinor: number; simulated: boolean };
      return { available: availableMinor, onTheWay: onTheWayMinor, inTransfer: inTransferMinor, simulated };
    }),
    part("products", listProducts(member, { size: "1" }), ({ counts }) => counts.all),
    part("sales", storeFigures(member, lastYear(now)), figures => figures.sales.minor),
    part("email", readPage(member), ({ page }) =>
      (page as { profile?: { contact?: { email?: string | null } | null } | null } | null)?.profile?.contact?.email || null),
    part("notices", listNotices(member, { size: "4" }), ({ items }) => items),
  ]);
  return { opening, orders, money, products, sales, email, notices };
}

/** V010: the vendor has never opened this store. One that Souqak has stopped is not being set up. */
export const settingUp = ({ opening }: Pick<Home, "opening">, active: boolean) =>
  active && !!opening.value && !opening.value.open && !opening.value.openedAt;

export function stepsLeft(count: number, lang: Locale): string {
  if (lang === "en") return count === 1 ? "1 step is left before you open your store and start selling." : `${count} steps are left before you open your store and start selling.`;
  return (count === 1 ? "بقيت خطوة واحدة" : count === 2 ? "بقيت خطوتان" : `بقيت ${count} خطوات`) + " لتفتح متجرك وتبدأ البيع.";
}

/** "منذ سبتمبر 2026" and "Since September 2026". */
export const since = (at: string, lang: Locale) => (lang === "ar" ? "منذ " : "Since ") + new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB",
  { month: "long", year: "numeric", timeZone: "Asia/Riyadh" }).format(new Date(at));

/** "منذ 5 دقائق" and "5 minutes ago". The day itself once a week has passed. */
export function ago(at: string, now: number, lang: Locale): string {
  const minutes = Math.floor((now - Date.parse(at)) / 60_000);
  if (minutes < 1) return lang === "ar" ? "الآن" : "Just now";
  if (minutes >= 7 * 1440) return day(at, lang);
  const [count, unit] = minutes < 60 ? [minutes, "minute" as const] : minutes < 1440 ? [Math.floor(minutes / 60), "hour" as const] : [Math.floor(minutes / 1440), "day" as const];
  // Arabic says "قبل 5 دقائق" here, and the drawing "منذ 5 دقائق".
  return new Intl.RelativeTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB").format(-count, unit).replace(/^قبل/, "منذ");
}
