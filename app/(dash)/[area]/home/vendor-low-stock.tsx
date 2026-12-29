"use client";

import styles from "../../../../components/dashboards/vendor-home.module.css";
import { LowStockCard } from "../../../../components/store/low-stock-card";
import type { Threshold } from "../../../../lib/server/supplier-stock";
import { FactoryProtected } from "./factory-protected-request";
import css from "./vendor-low-stock.module.css";

/** The low-stock number of a vendor's store. What was typed stays while FactoryProtected takes the card away to check the session. */
export function VendorLowStock({ storeName, ...card }: {
  lang: "ar" | "en";
  account: string;
  store: string;
  storeName: string;
  threshold: Threshold;
  mayEdit: boolean;
}) {
  return <>
    <FactoryProtected><p className={styles.caption}><bdi>{storeName}</bdi></p></FactoryProtected>
    <LowStockCard {...card} side="vendor" css={css} Shield={FactoryProtected} />
  </>;
}
