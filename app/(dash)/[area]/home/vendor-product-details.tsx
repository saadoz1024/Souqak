import type { ReactNode } from "react";
import { Coins, Eye, ShoppingBag, SquarePen, Trash2 } from "lucide-react";
import type { Locale } from "../../../../lib/catalog";
import { categories } from "../../../../lib/labels";
import { readVendorProduct, type VendorProduct } from "../../../../lib/server/products";
import { countPieces, money } from "../../../../lib/supplier-format";
import drawer from "../../../../components/store/supplier-drawer.module.css";
import type { VendorPage } from "./vendor-page";
import { VendorProductDrawer, VendorProductGallery, VendorProductLink, VendorProductText } from "./vendor-product-drawer";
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
  return { drawer: <VendorProductDetails lang={lang} product={found.ok ? found.value : null} store={page.member.merchantId} back={back} /> };
}

/** V054, to read. Null: this store has no such product, and nothing says why. */
export function VendorProductDetails({ lang, product, store, back }: { lang: Locale; product: VendorProduct | null; store: string; back: string }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (!product) return <VendorProductDrawer lang={lang} closeHref={back}>
    <p role="status">{t("لم نعثر على هذا المنتج.", "We couldn’t find this product.")}</p>
  </VendorProductDrawer>;
  const name = lang === "ar" ? product.nameAr : product.nameEn;
  const category = (product.categoryNames ?? categories.find(({ slug }) => slug === product.category))?.[lang];
  const edit = t("تعديل المنتج", "Edit product");
  const remove = t("حذف المنتج", "Delete product");
  const unavailable = t("غير متاح هنا", "Unavailable here");
  const metrics = [
    { label: t("الطلبات", "Orders"), Icon: ShoppingBag },
    { label: t("المشاهدات", "Views"), Icon: Eye },
    { label: t("إجمالي المبيعات", "Total sales"), Icon: Coins },
  ];
  const actions = <>
    <button type="button" className={own.edit} disabled aria-describedby="product-action-note">
      <SquarePen size={18} aria-hidden="true" />{edit}
    </button>
    <button type="button" className={own.remove} disabled aria-describedby="product-action-note">
      <Trash2 size={18} aria-hidden="true" />{remove}
    </button>
  </>;
  return <VendorProductDrawer lang={lang} closeHref={`${back}#product-${product.id}`} number={product.number} footer={actions}>
    <div className={own.productIdentity}>
      <div className={own.identity}>
        <div className={own.name}>
          <h3><bdi>{name}</bdi></h3>
          {product.sku && <p className={drawer.small}><bdi>SKU: {product.sku}</bdi></p>}
          <span className={list.status} data-status={product.status}>{statuses[product.status][lang]}</span>
        </div>
        <div className={own.identityActions} aria-hidden="true" data-testid="product-action-icons">
          <span className={own.remove}>
            <Trash2 size={18} aria-hidden="true" />
          </span>
          <span className={own.edit}>
            <SquarePen size={18} aria-hidden="true" />
          </span>
        </div>
      </div>
      <p className={drawer.small} id="product-action-note">{t("يمكن عرض التفاصيل فقط. التعديل والحذف غير متاحين هنا.",
        "Editing and deleting are unavailable in this drawer.")}</p>
      <VendorProductGallery key={product.id} lang={lang} ids={product.pictureIds} name={name} store={store} />
    </div>
    <section className={own.section}>
      <h3>{t("معلومات المنتج", "Product information")}</h3>
      <dl className={`${drawer.facts} ${own.facts}`}>
        <div><dt>{t("السعر", "Price")}</dt><dd><bdi>{money(product.priceMinor, lang)}</bdi></dd></div>
        <div><dt>{t("المخزون", "Stock")}</dt><dd>{product.stock === null ? unavailable : <bdi>{countPieces(product.stock, lang)}</bdi>}</dd></div>
        {category && <div className={drawer.wide}><dt>{t("الفئة", "Category")}</dt><dd><bdi>{category}</bdi></dd></div>}
        <div className={drawer.wide}>
          <dt>{t("المواصفات", "Specifications")}</dt>
          <dd>{product.specifications.length ? <dl className={own.specifications}>
            {product.specifications.map((fact, index) => <div key={index}>
              <dt><bdi>{lang === "ar" ? fact.labelAr : fact.labelEn}</bdi></dt>
              <dd><bdi>{fact.yes === null ? (lang === "ar" ? fact.textAr : fact.textEn)
                : fact.yes ? t("نعم", "Yes") : t("لا", "No")}</bdi></dd>
            </div>)}
          </dl> : unavailable}</dd>
        </div>
      </dl>
    </section>
    <section className={own.section}>
      <h3>{t("الوصف", "Description")}</h3>
      <VendorProductText lang={lang} text={lang === "ar" ? product.descriptionAr : product.descriptionEn} />
    </section>
    <section className={`${own.section} ${own.statistics}`} aria-labelledby="product-statistics-title">
      <div className={own.statisticsHead}>
        <h3 id="product-statistics-title">{t("إحصائيات المنتج", "Product statistics")}</h3>
        <p className={own.period}>{t("الفترة غير متاحة", "Period unavailable")}</p>
      </div>
      <dl className={own.metrics}>
        {metrics.map(({ label, Icon }) => <div key={label}>
          <dt><Icon size={16} aria-hidden="true" />{label}</dt>
          <dd>{unavailable}</dd>
        </div>)}
      </dl>
    </section>
  </VendorProductDrawer>;
}
