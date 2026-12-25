"use client";
import { ImageOff, Search } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { searchProducts, type Locale } from "../../lib/catalog";
import { price } from "../../lib/price";
import { compareRows, inWords, offerOf, productAddress, readCompared, storeOf, type Compared } from "../../lib/product-page";
import type { ShopProduct } from "../../lib/shop-basket";
import { changed, moved } from "./question";
import css from "./product-compare.module.css";

/** Three products stand beside each other, as drawn. */
const room = 3;
/** So many of the found products are shown. Another word brings others. */
const shown = 6;

/** This product beside one or two that the person picks (W026). The server knows no similar products, so none is proposed. */
export function ProductCompare({ lang, here, products, pictures }: {
  lang: Locale; here: Compared; products: ShopProduct[]; pictures: Record<string, string | null>;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [others, setOthers] = useState<Compared[]>([]);
  const [words, setWords] = useState("");
  const [loading, load] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const working = useRef(false), place = useRef<HTMLDivElement>(null), list = useRef<HTMLUListElement>(null), id = useId();
  const all = [here, ...others];
  const rest = products.filter(({ slug }) => !all.some(({ product }) => product.slug === slug));
  const asked = words.trim(), found = asked ? searchProducts(rest, { q: asked }) : [], near = found.slice(0, shown);

  const below = [...near.map(({ slug }) => slug), problem].join(" "), drawn = useRef({ others, below });
  useLayoutEffect(() => {
    const before = drawn.current;
    drawn.current = { others, below };
    if (before.others !== others) {
      changed();
      // The button that was pressed is gone, and the keyboard's place with it.
      if (document.activeElement === document.body) place.current!.focus({ preventScroll: true });
    } else if (before.below !== below) moved(list.current);
  }, [others, below]);

  async function add(slug: string) {
    if (working.current) return;
    working.current = true;
    load(slug);
    setProblem(null);
    const answer = await readCompared(slug);
    working.current = false;
    load(null);
    if ("problem" in answer) return setProblem(answer.problem === "gone" ? t("لم يعد هذا المنتج معروضًا للبيع. اختر غيره.", "This product is no longer for sale. Choose another one.")
      : t("تعذّر تحميل هذا المنتج الآن. حاول مرة أخرى.", "This product could not be loaded now. Try again."));
    setOthers(now => [...now, answer]);
    // What was typed meanwhile stays.
    setWords(now => now === words ? "" : now);
  }

  const columns = all.map(({ product, details }) => ({ product, offer: offerOf(product, details, {}), store: storeOf(product, lang) }));
  const row = (key: number | string, label: string, cells: React.ReactNode[]) => (
    <tr role="row" key={key}>
      <th role="rowheader" scope="row"><bdi>{label}</bdi></th>
      {cells.map((cell, at) => <td role="cell" key={at} data-name={inWords(all[at]!.product.name, lang)}>{cell === null ? <span className={css.silent}>{t("لم يذكره المتجر", "Not given by the store")}</span> : <bdi>{cell}</bdi>}</td>)}
    </tr>
  );
  const rows = compareRows(all, lang);

  return (
    <div className={css.place} ref={place} tabIndex={-1} role="group" aria-label={t(`عدد المنتجات في المقارنة: ${all.length}`, `Products in the comparison: ${all.length}`)}>
      {others.length === room - 1 ? <p className={css.hint}>{t("تقارن الآن ثلاثة منتجات. أزل واحدًا منها لتختار غيره.", "You are comparing three products. Remove one to choose another.")}</p>
        : !rest.length ? <p className={css.hint}>{t("لا يوجد منتج آخر في المتجر للمقارنة الآن.", "There is no other product in the shop to compare with now.")}</p>
        : (
          <div className={css.picker}>
            <label htmlFor={id + "words"}>{others.length ? t("أضف منتجًا آخر إلى المقارنة", "Add another product to the comparison") : t("اختر منتجًا لتقارنه بهذا المنتج", "Choose a product to compare with this one")}</label>
            <div className={css.find}>
              <Search size={20} strokeWidth={1.5} aria-hidden="true" />
              <input id={id + "words"} type="search" value={words} maxLength={200} autoComplete="off" enterKeyHint="search" placeholder={t("اكتب اسم المنتج أو علامته", "Type its name or brand")}
                aria-describedby={id + "found"} onChange={event => setWords(event.target.value)} />
            </div>
            <p className={css.hint} id={id + "found"} role="status">
              {!asked ? null : !found.length ? t("لا يوجد في المتجر ما يطابق هذه الكلمات.", "Nothing in the shop matches these words.")
                : found.length > shown ? t(`يظهر ${shown} من ${found.length}. اكتب المزيد لتضييق النتائج.`, `${shown} of ${found.length} are shown. Type more to narrow them down.`)
                : t(`عدد النتائج: ${found.length}`, `Results: ${found.length}`)}
            </p>
            {near.length > 0 && (
              <ul className={css.found} role="list" ref={list}>
                {near.map(({ slug, name, priceHalalas }) => (
                  <li key={slug}>
                    <button type="button" aria-disabled={!!loading || undefined} aria-busy={loading === slug || undefined} onClick={() => void add(slug)}>
                      <Shot picture={pictures[slug] ?? null} size={20} />
                      <span>{inWords(name, lang)}</span>
                      {loading === slug ? <small>{t("جارٍ التحميل…", "Loading…")}</small> : <bdi dir="ltr">{price(priceHalalas)}</bdi>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      <div role="alert">{problem && <p className={css.problem}>{problem}</p>}</div>

      {others.length > 0 && (
        // The roles are written out, because a table that becomes cards on a phone loses its own.
        <table className={css.compare} role="table" aria-label={t("مقارنة المنتجات", "Comparison of products")}>
          <thead role="rowgroup">
            <tr className={css.pictures} role="row">
              <td role="cell" />
              {columns.map(({ product: { slug, name } }, at) => (
                <td role="cell" key={slug}>
                  <Shot picture={pictures[slug] ?? null} size={32} />
                  {at > 0 && (
                    <button type="button" className={css.remove} aria-label={t("أزل من المقارنة: ", "Remove from the comparison: ") + inWords(name, lang)} onClick={() => setOthers(now => now.filter(({ product }) => product.slug !== slug))}>
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
                    </button>
                  )}
                </td>
              ))}
            </tr>
            <tr className={css.names} role="row">
              <th role="columnheader" scope="col">{t("المواصفات الرئيسية", "Key specifications")}</th>
              {columns.map(({ product: { slug, name } }, at) => <th role="columnheader" scope="col" key={slug}>{at ? <a href={productAddress(slug)}>{inWords(name, lang)}</a> : <bdi>{inWords(name, lang)}</bdi>}</th>)}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map(({ label, cells }, at) => row(at, label, cells))}
            {row("price", t("السعر", "Price"), columns.map(({ offer }) => (
              <>{offer.from && t("من ", "From ")}<bdi dir="ltr">{price(offer.priceMinor)}</bdi>{offer.state === "sold_out" && <span className={css.silent}> {t("نفد الآن", "Out of stock now")}</span>}</>
            )))}
            {columns.some(({ store }) => store) && row("store", t("يبيعه", "Sold by"), columns.map(({ store }) => store))}
          </tbody>
        </table>
      )}
      {others.length > 0 && !rows.length && <p className={css.hint}>{t("لم يضف أي من المتاجر مواصفات لهذه المنتجات بعد.", "None of the stores has added specifications for these products yet.")}</p>}
    </div>
  );
}

const Shot = ({ picture, size }: { picture: string | null; size: number }) =>
  <span className={css.shot} aria-hidden="true">{picture ? <img src={picture} alt="" /> : <ImageOff size={size} strokeWidth={1.2} />}</span>;
