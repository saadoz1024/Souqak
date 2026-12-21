import type { Locale } from "../lib/catalog";
import styles from "./product-warnings.module.css";

export function ProductWarnings({ lang }: { lang: Locale }) {
  return (
    <p className={styles.unavailable}>
      {lang === "ar"
        ? "معلومات التحذيرات لهذا المنتج غير متاحة."
        : "Warning information for this product is unavailable."}
    </p>
  );
}
