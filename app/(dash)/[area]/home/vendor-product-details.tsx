import type { ReactNode } from "react";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import type { Locale } from "../../../../lib/catalog";
import type { VendorPage } from "./vendor-page";

/** The way from a row of the list to the page of its product. Null until that page is built: the rows then have no
 * column for it. `nameId` is the element with the name of the product. */
export const ProductLink: null | ((props: { lang: Locale; href: string; id: string; nameId: string }) => ReactNode) = null;

/** What the address opens with "product" in it: `view` in the place of the list, or `drawer` over it. Every ID gets the same
 * answer until VEN-014 builds the page. `asked` is the raw value, `back` the list with its search, status, period, page and
 * chosen products. */
export async function openProduct({ lang, back, page: { show } }: {
  lang: Locale;
  asked: string | string[];
  back: string;
  page: Extract<VendorPage, { open: true }>;
}): Promise<{ view: ReactNode } | { drawer: ReactNode }> {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return { view: show(<div className={styles.empty}>
    <p role="alert">{t("لم نجد هذا المنتج.", "We couldn’t find this product.")}</p>
    <a className={styles.secondary} data-testid="back" href={back}>{t("العودة إلى المنتجات", "Back to products")}</a>
  </div>) };
}
