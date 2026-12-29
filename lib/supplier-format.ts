// How the supplier's lists and forms write amounts, days and numbers of pieces.
import type { Locale } from "./catalog.ts";

export const pageSizes = ["10", "20", "50"];

/** "3 قطع", "350 قطعة" and "1 piece": the Arabic word changes with the number. */
export function countPieces(count: number, lang: Locale): string {
  const digits = count.toLocaleString("en-US");
  if (lang === "en") return `${digits} ${count === 1 ? "piece" : "pieces"}`;
  if (count === 1) return "قطعة واحدة";
  if (count === 2) return "قطعتان";
  const last = count % 100;
  return `${digits} ${last >= 3 && last <= 10 ? "قطع" : "قطعة"}`;
}

export function money(minor: number, lang: Locale): string {
  const digits = (minor / 100).toLocaleString("en-US", { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 });
  return `${digits} ${lang === "ar" ? "ر.س" : "SAR"}`;
}

/** The day in Riyadh. */
export const day = (at: string, lang: Locale) => new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB",
  { day: "2-digit", month: "long", year: "numeric", timeZone: "Asia/Riyadh" }).format(new Date(at));
