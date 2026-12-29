import type { Locale } from "./catalog.ts";

/** "3 منتجات", "11 منتجًا" and "1 product": the Arabic word changes with the number. */
export function countProducts(count: number, lang: Locale): string {
  const digits = count.toLocaleString("en-US");
  if (lang === "en") return `${digits} ${count === 1 ? "product" : "products"}`;
  if (count === 1) return "منتج واحد";
  if (count === 2) return "منتجان";
  const last = count % 100;
  return `${digits} ${last >= 3 && last <= 10 ? "منتجات" : last >= 11 ? "منتجًا" : "منتج"}`;
}
