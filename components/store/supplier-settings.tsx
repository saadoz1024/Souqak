"use client";
import type { Locale } from "../../lib/catalog";
import type { Threshold } from "../../lib/server/supplier-stock";
import { LowStockCard } from "./low-stock-card";
import shared from "./products.module.css";
import css from "./supplier-settings.module.css";

/** The supplier's settings. */
export function SupplierSettings({ storeName, ...card }: {
  lang: Locale;
  /** For whom the page was opened. */
  account: string;
  store: string;
  storeName: { ar: string; en: string };
  threshold: Threshold;
  mayEdit: boolean;
}) {
  return (
    <div className={shared.page}>
      <div className={shared.head}><div><h1>{card.lang === "ar" ? "إعدادات المتجر" : "Store settings"}</h1><p><bdi className={shared.storeName}>{storeName[card.lang]}</bdi></p></div></div>
      <LowStockCard {...card} side="supplier" css={css} />
    </div>
  );
}
