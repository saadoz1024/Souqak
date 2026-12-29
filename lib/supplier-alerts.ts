// The supplier's alerts: the address of the list, the periods, and how a time is written.
import type { Locale } from "./catalog.ts";

/** In days, today included. Empty stands for all the time. */
export const periods = ["1", "7", "30", "90"] as const;
export const periodWords: Record<string, readonly [ar: string, en: string]> = {
  "": ["كل الوقت", "All time"],
  "1": ["اليوم", "Today"],
  "7": ["آخر 7 أيام", "Last 7 days"],
  "30": ["آخر 30 يومًا", "Last 30 days"],
  "90": ["آخر 90 يومًا", "Last 90 days"],
};
export const states = ["unread", "read"] as const;
export const stateWords: Record<string, readonly [ar: string, en: string]> = {
  "": ["الكل", "All"], unread: ["غير مقروء", "Unread"], read: ["مقروء", "Read"],
};

/** `before` is the last alert of the page before this one, `alert` the open one. The list has no search and no page
 * numbers: `search`, `page` and `size` never change and stand here only for useList(). */
export type AlertAddress = { status: string; period: string; before: string; alert: string; search: string; page: string; size: string };
const names = ["status", "period", "before", "alert"] as const;
const isId = (value: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);

/** Reads the address. A value that the list does not know counts as not chosen, so an old link still opens. */
export function readAlerts(params: URLSearchParams): AlertAddress {
  const [status, period, before, alert] = names.map(name => params.get(name)?.trim().toLowerCase() ?? "") as [string, string, string, string];
  return {
    status: (states as readonly string[]).includes(status) ? status : "",
    period: (periods as readonly string[]).includes(period) ? period : "",
    before: isId(before) ? before : "", alert: isId(alert) ? alert : "",
    search: "", page: "1", size: "20",
  };
}

/** The address after a change. Another status or period starts again at the newest alert. */
export function alertsAddress(store: string, now: AlertAddress, change: Partial<AlertAddress>): string {
  const again = "status" in change || "period" in change ? { before: "" } : {};
  const next = { ...now, ...again, ...change }, params = new URLSearchParams({ store });
  for (const name of names) if (next[name]) params.set(name, next[name]);
  return "/supplier/notifications?" + params;
}

/** When a period begins: at midnight in Riyadh, which has no summer time. */
export function periodStart(period: string, now: number): string | null {
  if (!period) return null;
  const today = new Date(now + 3 * 3_600_000);
  today.setUTCDate(today.getUTCDate() - Number(period) + 1);
  return today.toISOString().slice(0, 10) + "T00:00:00+03:00";
}

/** Day and time in Riyadh. */
export const moment = (at: string, lang: Locale) => new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB",
  { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Riyadh" }).format(new Date(at));
