import type { ReactNode } from "react";
import type { Locale } from "../../../../lib/catalog";
import { categories } from "../../../../lib/labels";
import { readVendorProduct, type VendorProduct } from "../../../../lib/server/products";
import { money } from "../../../../lib/supplier-format";
import drawer from "../../../../components/store/supplier-drawer.module.css";
import type { VendorPage } from "./vendor-page";
import { VendorProductDrawer, VendorProductLink, VendorProductText } from "./vendor-product-drawer";
import own from "./vendor-product-drawer.module.css";
import { statuses } from "./vendor-products";
import list from "./vendor-products.module.css";

/** The way from a row of the list to its product. `nameId` is the element with the name of the product. */
export const ProductLink = VendorProductLink;

/** What the address opens with "product" in it: a product over the list, or a page that takes the place of both.
 * `asked` is the raw value, `back` the list with its search, status, period, page and chosen products. */
export async function openProduct({ lang, asked, back, page }: {
  lang: Locale;
  asked: string | string[];
  back: string;
  page: Extract<VendorPage, { open: true }>;
}): Promise<{ view: ReactNode } | { drawer: ReactNode }> {
  const found = await readVendorProduct(page.member, asked);
  if (!found.ok && found.code === "denied") return { view: page.denied() };
  if (!found.ok && found.code !== "missing") return { view: page.failed() };
  return { drawer: <VendorProductDetails lang={lang} product={found.ok ? found.value : null} back={back} /> };
}

/** V054, to read. The frame also draws pictures, the stock, figures, editing and deleting, which are not part of VEN-014.
 * Null: this store has no such product, and nothing says why. */
export function VendorProductDetails({ lang, product, back }: { lang: Locale; product: VendorProduct | null; back: string }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (!product) return <VendorProductDrawer lang={lang} closeHref={back}>
    <p role="status">{t("لم نعثر على هذا المنتج.", "We couldn’t find this product.")}</p>
  </VendorProductDrawer>;
  const category = (product.categoryNames ?? categories.find(({ slug }) => slug === product.category))?.[lang];
  return <VendorProductDrawer lang={lang} closeHref={`${back}#product-${product.id}`} number={product.number}>
    <div className={own.name}>
      <h3><bdi>{lang === "ar" ? product.nameAr : product.nameEn}</bdi></h3>
      {product.sku && <p className={drawer.small}><bdi>SKU: {product.sku}</bdi></p>}
      <span className={list.status} data-status={product.status}>{statuses[product.status][lang]}</span>
    </div>
    <h3>{t("معلومات المنتج", "Product information")}</h3>
    <dl className={`${drawer.facts} ${own.facts}`}>
      <div className={category ? undefined : drawer.wide}><dt>{t("السعر", "Price")}</dt><dd><bdi>{money(product.priceMinor, lang)}</bdi></dd></div>
      {category && <div><dt>{t("الفئة", "Category")}</dt><dd><bdi>{category}</bdi></dd></div>}
    </dl>
    <h3>{t("الوصف", "Description")}</h3>
    <VendorProductText lang={lang} text={lang === "ar" ? product.descriptionAr : product.descriptionEn} />
  </VendorProductDrawer>;
}
