import { FigureIcon } from "../../../../components/store/dashboard-icons";
import figures from "../../../../components/store/products.module.css";
import type { Locale } from "../../../../lib/catalog";
import type { FoundProducts } from "../../../../lib/server/products";
import own from "./vendor-product-summary.module.css";

export function VendorProductSummary({ lang, counts }: {
  lang: Locale;
  counts: FoundProducts["counts"];
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const cards = [
    { icon: "hidden", tone: figures.yellow, label: t("غير منشور", "Not published"), value: counts.draft + counts.waiting },
    { icon: "done", tone: figures.green, label: t("منشور", "Published"), value: counts.published },
    { icon: "bag", tone: figures.tall, label: t("إجمالي المنتجات", "All products"), value: counts.all },
  ] as const;

  return <div>
    <ul role="list" aria-label={t("ملخص المنتجات", "Product summary")} aria-describedby="product-summary-scope"
      className={`${figures.figures} ${own.summary}`} data-n={cards.length}>
      {cards.map(({ icon, tone, label, value }) => (
        <li key={icon} className={`${figures.figure} ${tone}`}>
          <FigureIcon name={icon} size={76} className={figures.mark} cut={figures.cut} />
          <span className={figures.round}><FigureIcon name={icon} size={27} soft={figures.soft} /></span>
          <span className={figures.figureText}><span>{label}</span><b><bdi>{value.toLocaleString("en-US")}</bdi></b></span>
        </li>
      ))}
    </ul>
    <p className={own.scope} id="product-summary-scope">{t(
      "تتبع الأعداد البحث بالاسم والفترة وتستثني المنتجات المؤرشفة. غير المنشور يشمل المسودات والمنتجات بانتظار الموافقة.",
      "Counts follow the name search and period and exclude archived products. Not published includes drafts and products awaiting approval.")}</p>
  </div>;
}
