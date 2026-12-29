"use client";
import { Boxes, ChevronDown, CircleCheck, CircleHelp, PackageX, Search, X } from "lucide-react";
import { useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import type { ProductList } from "../../lib/server/products";
import { countPieces, money } from "../../lib/supplier-format";
import { inventoryAddress, readInventory, stockChoices, stockState, stockWords, type InventoryAddress, type StockFigures, type StockState } from "../../lib/supplier-inventory";
import { Pager, useList } from "./supplier-list";
import shared from "./products.module.css";
import drawer from "./supplier-drawer.module.css";
import css from "./supplier-inventory.module.css";

const tones: Record<StockState, string> = { in: shared.on!, out: shared.out!, unknown: shared.off! };
const shownAs: Record<ProductList["items"][number]["status"], readonly [ar: string, en: string]> = {
  published: ["منشور", "Published"], waiting: ["بانتظار المراجعة", "Waiting for review"], draft: ["مسودة", "Draft"], archived: ["مؤرشف", "Archived"],
};
const figureIcons = [["all", Boxes], ["in", CircleCheck], ["out", PackageX], ["unknown", CircleHelp]] as const;

/** The supplier's products and how many of each are in stock, S009. Nothing here changes a product or a number. */
export function SupplierInventory({ lang, store, storeName, address, list, figures }: {
  lang: Locale;
  store: string;
  storeName: { ar: string; en: string };
  address: InventoryAddress;
  list: ProductList;
  /** Of the whole store, whatever is searched. */
  figures: StockFigures;
}) {
  const [message, setMessage] = useState<string[]>([]);
  const top = useRef<HTMLHeadingElement>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { items, total, page, size } = list;
  const href = (now: InventoryAddress, change: Partial<InventoryAddress>) => inventoryAddress(store, now, change);
  const { waiting, chosen, words, clear, panel, go, type } = useList({ lang, address, list, page, rows: items.map(({ id }) => id).join(), href, read: readInventory, say: setMessage });
  const figureWords = { all: t("كل المنتجات", "All products"), in: t(...stockWords.in), out: t(...stockWords.out), unknown: t("لم تُدخل كميتها", "No quantity entered") };

  return (
    <div className={shared.page}>
      <div className={shared.head}>
        <div>
          <h1 ref={top} className={css.title} tabIndex={-1}>{t("المنتجات", "Products")}</h1>
          <p><bdi className={shared.storeName}>{storeName[lang]}</bdi> · {t("الكمية الموجودة في المخزون من كل منتج", "How many of each product are in stock")}</p>
        </div>
      </div>

      <ul className={drawer.figures}>
        {figureIcons.map(([name, Icon]) => (
          <li key={name} className={css.figure} data-state={name}><span className={drawer.round + " " + css.round}><Icon size={24} strokeWidth={1.5} aria-hidden="true" /></span>
            <span><span>{figureWords[name]}</span><b><bdi>{figures[name].toLocaleString("en-US")}</bdi></b></span></li>
        ))}
      </ul>

      <form className={shared.filters} role="search" aria-label={t("البحث والتصفية", "Search and filter")} onSubmit={event => { event.preventDefault(); go({}, true); }}>
        <div className={shared.row}>
          <label className={shared.find}><Search size={20} strokeWidth={1.5} aria-hidden="true" />
            <input type="search" name="search" value={words.search} maxLength={100} enterKeyHint="search" onChange={event => type("search", event.target.value)}
              aria-label={t("ابحث باسم المنتج", "Search by product name")} placeholder={t("ابحث باسم المنتج", "Search by product name")} /></label>
          <label className={shared.pick + " " + css.choice}><span>{t("المخزون:", "Stock:")}</span>
            <select value={chosen.stock} onChange={event => go({ stock: event.target.value })}>
              <option value="">{t("الكل", "All")}</option>
              {stockChoices.map(state => <option key={state} value={state}>{t(...stockWords[state])}</option>)}
            </select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></label>
        </div>
      </form>

      <section ref={panel} className={waiting ? shared.panel + " " + shared.waiting : shared.panel} aria-label={t("قائمة المنتجات", "Product list")} aria-busy={waiting}>
        {items.length ? (
          <table className={shared.list + " " + css.list} role="table" aria-label={t("المنتجات", "Products")}>
            <thead role="rowgroup"><tr role="row">
              {[t("المنتج", "Product"), t("السعر", "Price"), t("الكمية في المخزون", "Quantity in stock"), t("المخزون", "Stock"), t("النشر", "Listing")]
                .map(name => <th role="columnheader" scope="col" key={name}>{name}</th>)}
            </tr></thead>
            <tbody role="rowgroup">
              {items.map(one => {
                const state = stockState(one.stock);
                return (
                  <tr role="row" key={one.id} data-product={one.id} data-state={state}>
                    <td role="cell"><span className={css.name}><b><bdi>{lang === "ar" ? one.nameAr : one.nameEn}</bdi></b><small><bdi>#{one.number}</bdi></small></span></td>
                    <td role="cell" data-l={t("السعر", "Price")}><bdi>{money(one.priceMinor, lang)}</bdi></td>
                    <td role="cell" data-l={t("الكمية في المخزون", "Quantity in stock")}>{one.stock === null
                      ? <span className={css.none}>{t("لم تُدخل بعد", "Not entered yet")}</span> : <span>{countPieces(one.stock, lang)}</span>}</td>
                    <td role="cell" data-l={t("المخزون", "Stock")}><span className={shared.pill + " " + tones[state]}>{t(...stockWords[state])}</span></td>
                    <td role="cell" data-l={t("النشر", "Listing")}><span>{t(...shownAs[one.status])}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : address.search || address.stock ? (
          <div className={shared.empty}><p>{t("لا توجد منتجات مطابقة. غيّر البحث أو حالة المخزون.", "No product matches. Change the search or the stock.")}</p>
            <button type="button" className={drawer.clear} onClick={() => { clear({ stock: "" }); top.current?.focus(); }}>{t("عرض كل المنتجات", "Show all products")}</button></div>
        ) : <p className={shared.empty}>{t("لا توجد منتجات في هذا المتجر بعد.", "This store has no products yet.")}</p>}
      </section>

      <Pager lang={lang} page={page} size={size} total={total} shown={items.length} chosen={chosen.size} to={n => href(address, { page: n })} go={go} />

      <div className={shared.messageBox} role="status">
        {message.length > 0 && (
          <div className={shared.message}>
            <ul>{message.map(line => <li key={line}>{line}</li>)}</ul>
            <button type="button" aria-label={t("إغلاق الرسالة", "Close message")} onClick={() => { setMessage([]); top.current?.focus({ preventScroll: true }); }}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button>
          </div>
        )}
      </div>
    </div>
  );
}
