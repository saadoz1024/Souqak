import { useId, useLayoutEffect, useRef } from "react";
import { Check, Columns2, X } from "lucide-react";
import type { Locale, Product } from "../lib/catalog";
import { visibleLabels } from "../lib/labels";
import { money } from "./basket";
import styles from "./product-cards.module.css";

export function CompareButton({
  product,
  lang,
  first,
  onSelect,
}: {
  product: Product;
  lang: Locale;
  first?: Product;
  onSelect: () => void;
}) {
  const selected = first?.slug === product.slug;
  const opens = first && !selected;
  const Icon = selected ? Check : Columns2;
  const label = lang === "ar"
    ? opens ? "قارن الآن" : "قارن"
    : opens ? "Compare now" : "Compare";
  return (
    <button
      type="button"
      className={styles.compare}
      data-testid={`compare-${product.slug}`}
      aria-label={`${label}: ${product.name[lang]}`}
      aria-pressed={opens ? undefined : selected}
      aria-haspopup={opens ? "dialog" : undefined}
      onClick={(event) => {
        if (opens) event.currentTarget.focus({ preventScroll: true });
        onSelect();
      }}
    >
      <Icon aria-hidden="true" size={16} />
      {label}
      {selected && <bdi dir="ltr" aria-hidden="true">1/2</bdi>}
    </button>
  );
}

export function ProductCompare({
  pair,
  lang,
  onClose,
}: {
  pair: [Product, Product];
  lang: Locale;
  onClose: () => void;
}) {
  const titleId = useId();
  const modal = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const facts = useRef<HTMLDivElement>(null);
  const ar = lang === "ar";
  const { stores, categories } = visibleLabels(pair);
  const [first, second] = pair;
  const lowerPrice = first.priceHalalas === second.priceHalalas
    ? undefined
    : first.priceHalalas < second.priceHalalas ? first : second;
  const higherRating = first.rating <= 0 || second.rating <= 0 || first.rating === second.rating
    ? undefined
    : first.rating > second.rating ? first : second;

  useLayoutEffect(() => {
    const dialog = modal.current;
    if (!dialog) return;
    const trigger = document.activeElement;
    dialog.showModal();
    close.current?.focus();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) {
        trigger.focus({ preventScroll: true });
      }
    };
  }, []);

  function row(
    label: string,
    read: (product: Product) => string | undefined,
    highlight?: { product: Product; label: string },
  ) {
    return (
      <tr>
        <th scope="row">{label}</th>
        {pair.map((product) => (
          <td key={product.slug}>
            <bdi>{read(product) ?? "—"}</bdi>
            {highlight?.product === product && (
              <span className={styles.comparisonHint}>{highlight.label}</span>
            )}
          </td>
        ))}
      </tr>
    );
  }

  return (
    <dialog
      className={styles.dialog}
      ref={modal}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        if (event.shiftKey && event.target === close.current) {
          event.preventDefault();
          facts.current?.focus();
        } else if (!event.shiftKey && event.target === facts.current) {
          event.preventDefault();
          close.current?.focus();
        }
      }}
    >
      <div className={styles.heading}>
        <h2 id={titleId}>{ar ? "مقارنة المنتجين" : "Compare products"}</h2>
        <button
          type="button"
          ref={close}
          className="icon"
          aria-label={ar ? "إغلاق المقارنة" : "Close comparison"}
          onClick={onClose}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      <div
        className={styles.facts}
        ref={facts}
        tabIndex={0}
        role="region"
        aria-label={ar ? "تفاصيل المنتجين" : "Product details"}
      >
        <table aria-labelledby={titleId}>
          <thead>
            <tr>
              <th scope="col">{ar ? "المنتج" : "Product"}</th>
              {pair.map((p) => (
                <th key={p.slug} scope="col">
                  <div className={styles.comparisonPhoto}>
                    <img src={p.image} alt="" />
                  </div>
                  <bdi>{p.name[lang]}</bdi>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {row(
              ar ? "السعر" : "Price",
              (p) => money(p.priceHalalas, lang),
              lowerPrice && { product: lowerPrice, label: ar ? "السعر الأقل" : "Lower price" },
            )}
            {pair.some((p) => p.originalHalalas > p.priceHalalas) &&
              row(ar ? "التوفير" : "Savings", (p) =>
                p.originalHalalas > p.priceHalalas
                  ? money(p.originalHalalas - p.priceHalalas, lang)
                  : undefined,
              )}
            {row(
              ar ? "التقييم" : "Rating",
              (p) => p.rating > 0 ? `${p.rating} / 5` : ar ? "بلا تقييم" : "Unrated",
              higherRating && { product: higherRating, label: ar ? "التقييم الأعلى" : "Higher rating" },
            )}
            {row(ar ? "العلامة" : "Brand", (p) => p.brand)}
            {row(ar ? "القسم" : "Category", (p) =>
              categories.find((c) => c.slug === p.category)?.[lang],
            )}
            {row(ar ? "المتجر" : "Store", (p) =>
              stores.find((store) => store.slug === p.store)?.[lang],
            )}
          </tbody>
        </table>
      </div>
    </dialog>
  );
}
