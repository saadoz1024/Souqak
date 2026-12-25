"use client";
import { ImageOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { Locale } from "../../lib/catalog";
import { countProducts } from "../../lib/count";
import { price } from "../../lib/price";
import { pageNumbers } from "../../lib/search-results";
import type { CatalogSearch, PublicProduct } from "../../lib/server/catalog-search";
import type { Basket } from "../../lib/server/shopper-basket";
import { refusedWords, type ShopProduct } from "../../lib/shop-basket";
import {
  branchesAddress, categoryName, followWords, inWords, pictureAddress, setFollow, sorts, storeAddress, type Store, type Wanted,
} from "../../lib/store-page";
import type { Visitor } from "../../lib/visitor";
import { StoreHeader } from "./header";
import { useShopBasket } from "./shop-basket";
import css from "./store-page.module.css";

type Say = (ar: string, en: string) => string;
type Labels = React.ComponentProps<typeof StoreHeader>["categories"];

/** W033, the public page of one store, and W034, its products, as soon as the address names a category. */
export function StorePage({ lang, store, arrivals, wanted, found, products, pictures, categoryPictures, categories, visitor, owner, first }: {
  lang: Locale;
  store: Store;
  /** The newest products of the store. Empty: the band is left out. */
  arrivals: PublicProduct[];
  /** Null: the store itself. Else the products that the address asks for, and what the catalogue found. */
  wanted: Wanted | null;
  found: CatalogSearch | "failed" | null;
  /** The whole public list: the basket on this device forgets a product that is not in it. */
  products: ShopProduct[];
  pictures: Record<string, string | null>;
  categoryPictures: Record<string, string | null>;
  categories: Labels;
  visitor: Visitor;
  /** The account this page was drawn for, null for a guest. */
  owner: string | null;
  first: Basket | null;
}) {
  const t: Say = (ar, en) => lang === "ar" ? ar : en;
  const basket = useShopBasket({ lang, products, visitor, owner, first });
  const [toast, say] = useToast();
  const here = storeAddress(store.handle, wanted);
  const cards = (list: PublicProduct[]) => list.map(product => (
    <Card key={product.slug} product={product} picture={pictures[product.slug]} lang={lang} t={t}
      saved={basket.saved.includes(product.slug)} full={(basket.items[product.slug] ?? 0) >= 99} save={() => basket.toggle(product.slug)}
      add={async () => { if (await basket.add(product.slug)) say(t("أُضيف إلى السلة", "Added to the basket")); }} />
  ));

  return (
    <>
      <StoreHeader lang={lang} categories={categories} basket={basket.loaded ? basket.count : null} visitor={visitor} here={here} />
      <main className={css.page}>
        <StoreTop lang={lang} store={store} visitor={visitor} owner={owner} here={here} say={say} hero={!wanted} />
        {wanted
          ? <Products lang={lang} t={t} store={store} wanted={wanted} found={found} cards={cards} />
          : <Overview lang={lang} t={t} store={store} arrivals={arrivals} categoryPictures={categoryPictures} cards={cards} />}
      </main>
      <Toast lang={lang} refused={basket.refused} words={toast} />
    </>
  );
}

/** Words that go away by themselves after a moment. */
export function useToast(): [string, (words: string) => void] {
  const [toast, setToast] = useState("");
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(timer);
  }, [toast]);
  return [toast, setToast];
}

/** What just happened, or why the basket did not change. */
export function Toast({ lang, refused, words }: { lang: Locale; refused: Parameters<typeof refusedWords>[0] | null; words: string }) {
  return (
    <p className={css.toast} role="status">
      {refused ? refusedWords(refused, lang) : words}
      {refused === "other_account" && <> <button type="button" onClick={() => location.reload()}>{lang === "ar" ? "حمّل الصفحة من جديد" : "Load the page again"}</button></>}
    </p>
  );
}

/** The cover, the name, the figures and what a person can do with a store. The page of its branches shows it too. */
export function StoreTop({ lang, store, visitor, owner, here, say, hero = true }: {
  lang: Locale; store: Store; visitor: Visitor; owner: string | null; here: string; say: (words: string) => void; hero?: boolean;
}) {
  const t: Say = (ar, en) => lang === "ar" ? ar : en;
  const [followed, setFollowed] = useState(store.followed ?? false);
  const [busy, setBusy] = useState(false);
  const name = inWords(store.name, lang), about = inWords(store.description, lang);
  const cover = pictureAddress(store.coverFileId), logo = pictureAddress(store.logoFileId);
  const rating = store.rating?.average ?? null;

  async function follow() {
    if (busy || !owner || !store.id) return;
    setBusy(true);
    const answer = await setFollow(owner, store.id, !followed);
    setBusy(false);
    if ("problem" in answer) return say(followWords(answer.problem, lang));
    setFollowed(answer.followed);
    say(answer.followed ? t("صرت تتابع المتجر", "You now follow this store") : t("توقفت عن متابعة المتجر", "You no longer follow this store"));
  }
  async function share() {
    const url = new URL(storeAddress(store.handle), location.href).href;
    try {
      if (navigator.share) return await navigator.share({ title: name, url });
      await navigator.clipboard.writeText(url);
      say(t("تم نسخ رابط المتجر", "Store link copied"));
    } catch (error) {
      if ((error as Error).name !== "AbortError") say(t("لم يُنسخ الرابط. انسخه يدويًا: ", "The link was not copied. Copy it by hand: ") + url);
    }
  }

  return (
    <>
      {hero && (cover || about) && (
        <section className={css.hero} data-cover={cover ? "" : undefined} aria-label={t("عن المتجر", "About the store")}>
          {about && <p className={css.about}>{about}</p>}
          {cover && <Picture className={css.cover} src={cover} instead={<span className={css.cover} />} />}
        </section>
      )}
      <section className={css.bar} data-hero={hero && (cover || about) ? "" : undefined} aria-labelledby="store-name">
        <span className={css.mark}><Picture src={logo} instead={<b aria-hidden="true">{[...name.trim()][0]}</b>} /></span>
        <div className={css.text}>
          <h1 id="store-name">{hero ? name : <Link href={storeAddress(store.handle)}>{name}</Link>}</h1>
          <p className={css.facts}>
            <span>{countProducts(store.productCount, lang)}</span>
            {rating !== null && <span className={css.rate}><Star /><b>{rating.toFixed(1)}</b> {t("التقييم", "rating")}</span>}
          </p>
        </div>
        <div className={css.actions}>
          {store.id && (visitor === "out"
            ? <a className={`${css.act} ${css.follow}`} href={"/sign-in?next=" + encodeURIComponent(here)}><Plus />{t("سجّل الدخول للمتابعة", "Sign in to follow")}</a>
            : owner && <button type="button" className={`${css.act} ${css.follow}`} aria-pressed={followed} aria-disabled={busy || undefined} onClick={follow}>
              {!followed && <Plus />}{followed ? t("متابَع", "Following") : t("متابعة", "Follow")}</button>)}
          {store.branchCount > 0 && <Link className={css.act} href={branchesAddress(store.handle)} aria-current={here === branchesAddress(store.handle) ? "page" : undefined}><Pin />{t("فروع المتجر", "Store branches")}</Link>}
          <button type="button" className={`${css.act} ${css.square}`} aria-label={t("مشاركة المتجر", "Share the store")} onClick={share}>
            <svg viewBox="0 0 24 24" {...line} strokeWidth="1.6"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" /></svg>
          </button>
        </div>
      </section>
    </>
  );
}

/** A picture, or what stands in its place: there is none, or the browser could not load it. */
export function Picture({ src, instead, lazy, className }: { src: string | null | undefined; instead: React.ReactNode; lazy?: boolean; className?: string }) {
  const [lost, lose] = useState<string | null>(null);
  if (!src || src === lost) return instead;
  // It may have failed before this code ran, and then the browser tells nobody again.
  return <img ref={img => { if (img?.complete && !img.naturalWidth) lose(src); }} src={src} alt="" className={className} loading={lazy ? "lazy" : undefined} onError={() => lose(src)} />;
}

type Cards = (list: PublicProduct[]) => React.ReactNode;

function Overview({ lang, t, store, arrivals, categoryPictures, cards }: {
  lang: Locale; t: Say; store: Store; arrivals: PublicProduct[]; categoryPictures: Record<string, string | null>; cards: Cards;
}) {
  const [words, setWords] = useState("");
  const asked = words.trim().toLocaleLowerCase();
  const shown = store.categories.filter(({ id }) => !asked || categoryName(id, lang).toLocaleLowerCase().includes(asked));
  if (!store.productCount) return (
    <section className={css.band}><h2>{t("لا منتجات بعد", "No products yet")}</h2>
      <p className={css.none}>{t("لم يعرض هذا المتجر منتجات للبيع حتى الآن.", "This store has not put any products on sale yet.")}</p></section>
  );
  return (
    <>
      {arrivals.length > 0 && <Arrivals lang={lang} t={t}>{cards(arrivals)}</Arrivals>}
      <section className={css.band} aria-labelledby="cats-title">
        <div className={css.head}>
          <h2 id="cats-title">{t("فئات المتجر", "Store categories")}</h2>
          {store.id && <Link className={css.all} href={storeAddress(store.handle, { category: null })}>{t("عرض كل المنتجات", "View all products")}</Link>}
          {store.categories.length > 1 && (
            <label className={css.pill}><span className="spoken">{t("ابحث في الفئات", "Search the categories")}</span>
              <input type="search" value={words} placeholder={t("ابحث في الفئة", "Search the categories")} onChange={event => setWords(event.target.value)} /><Glass /></label>
          )}
        </div>
        <p className={css.none} role="status">{!shown.length && t("لا توجد فئة بهذا الاسم.", "No category has this name.")}</p>
        <ul className={css.cats}>
          {shown.map(({ id, productCount }) => {
            const picture = categoryPictures[id], label = categoryName(id, lang);
            return (
              <li key={id} className={css.cat}>
                <div className={css["cat-art"]}><Picture src={picture} lazy instead={<ImageOff size={40} strokeWidth={1.2} aria-hidden="true" />} /></div>
                <h3 id={"cat-" + id}>{label}</h3>
                <p>{countProducts(productCount, lang)}</p>
                {store.id && <Link className={css.explore} id={"see-" + id} aria-labelledby={`see-${id} cat-${id}`} href={storeAddress(store.handle, { category: id })}>{t("استكشاف المنتجات", "Explore products")}</Link>}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}

/** The newest products in one row that moves sideways. Its buttons go away when everything is in sight. */
function Arrivals({ lang, t, children }: { lang: Locale; t: Say; children: React.ReactNode }) {
  const rail = useRef<HTMLUListElement>(null);
  const [edge, setEdge] = useState({ start: true, end: true });
  function look() {
    const row = rail.current;
    if (!row) return;
    // Arabic counts from the right, below zero.
    const at = Math.abs(row.scrollLeft), most = row.scrollWidth - row.clientWidth;
    setEdge({ start: at <= 1, end: at >= most - 1 });
  }
  useEffect(() => {
    look();
    addEventListener("resize", look);
    return () => removeEventListener("resize", look);
  }, []);
  const move = (way: 1 | -1) => rail.current?.scrollBy({
    left: way * (lang === "ar" ? -1 : 1) * rail.current.clientWidth * 0.8,
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });
  return (
    <section className={`${css.band} ${css.arrivals}`} aria-labelledby="new-title">
      <div className={css.head}>
        <h2 id="new-title">{t("وصولات جديدة", "New arrivals")}</h2>
        {!(edge.start && edge.end) && (
          <div className={css.arrows}>
            <button type="button" aria-label={t("السابق", "Previous")} aria-disabled={edge.start || undefined} onClick={() => move(-1)}><Way to={lang === "ar" ? "right" : "left"} /></button>
            <button type="button" aria-label={t("التالي", "Next")} aria-disabled={edge.end || undefined} onClick={() => move(1)}><Way to={lang === "ar" ? "left" : "right"} /></button>
          </div>
        )}
      </div>
      <ul className={css.rail} ref={rail} tabIndex={0} aria-labelledby="new-title" onScroll={look}>{children}</ul>
    </section>
  );
}

/** Where a page of the store stands: home, the store, and the page itself. */
export function Path({ lang, store, title }: { lang: Locale; store: Store; title: string }) {
  const t: Say = (ar, en) => lang === "ar" ? ar : en;
  const next = <Way to={lang === "ar" ? "left" : "right"} />;
  return (
    <nav className={css.path} aria-label={t("مسار الصفحة", "Breadcrumb")}>
      <Link href="/">{t("الرئيسية", "Home")}</Link>{next}
      <Link href={storeAddress(store.handle)}>{inWords(store.name, lang)}</Link>{next}
      <span aria-current="page">{title}</span>
    </nav>
  );
}

function Products({ lang, t, store, wanted, found, cards }: {
  lang: Locale; t: Say; store: Store; wanted: Wanted; found: CatalogSearch | "failed" | null; cards: Cards;
}) {
  const router = useRouter();
  const [waiting, start] = useTransition();
  const title = wanted.category ? categoryName(wanted.category, lang) : t("كل المنتجات", "All products");
  const go = (next: Partial<Wanted>) => start(() => router.push(storeAddress(store.handle, { ...wanted, page: 1, ...next }), { scroll: false }));
  const names: Record<string, string> = {
    "": t("الافتراضي", "Default"), "price-asc": t("الأقل سعراً", "Lowest price"), "price-desc": t("الأعلى سعراً", "Highest price"), rating: t("أعلى تقييم", "Highest rated"),
  };
  const items = found && found !== "failed" ? found.items : [];
  // The search page has every filter. It knows a store by the word on its products.
  const filters = items[0] && "/search?" + new URLSearchParams({ store: items[0].store, ...(wanted.category && { category: wanted.category }) });
  return (
    <section className={css.band} aria-labelledby="col-title" aria-busy={waiting || undefined}>
      <Path lang={lang} store={store} title={title} />
      <div className={css.head}>
        <h2 id="col-title">{title}</h2>
        {found && found !== "failed" && <p className={css.count} role="status">{countProducts(found.total, lang)}</p>}
        {filters && <Link className={css.all} href={filters}>{t("المزيد من الفلاتر", "More filters")}</Link>}
      </div>
      <form className={css.tools} role="search" onSubmit={event => { event.preventDefault(); go({ q: String(new FormData(event.currentTarget).get("q") ?? "").trim() }); }}>
        <label className={css.pill}><span className="spoken">{t("ابحث في منتجات المتجر", "Search the store's products")}</span>
          <input key={wanted.q} type="search" name="q" maxLength={200} defaultValue={wanted.q} placeholder={t("ابحث في منتجات المتجر", "Search the store's products")} />
          <button type="submit" aria-label={t("بحث", "Search")}><Glass /></button></label>
        <label className={css.sort}><span>{t("ترتيب حسب", "Sort by")}</span>
          <select value={wanted.sort} onChange={event => go({ sort: event.target.value })}>{sorts.map(value => <option key={value} value={value}>{names[value]}</option>)}</select></label>
      </form>
      {!found || found === "failed" ? (
        <p className={css.none} role="alert">{t("تعذّر تحميل المنتجات الآن. ", "The products could not be loaded. ")}<a href="">{t("حاول مرة أخرى", "Try again")}</a></p>
      ) : !items.length ? (
        <p className={css.none} role="status">{t("لا توجد منتجات بهذا الاختيار. ", "No products match this choice. ")}
          <Link href={storeAddress(store.handle, { category: null })}>{t("عرض كل المنتجات", "View all products")}</Link></p>
      ) : (
        <>
          <ul className={css.cards}>{cards(items)}</ul>
          {found.pages > 1 && <Pages t={t} lang={lang} page={found.page} pages={found.pages} href={page => storeAddress(store.handle, { ...wanted, page })} />}
        </>
      )}
    </section>
  );
}

function Card({ product, picture, lang, t, saved, full, save, add }: {
  product: PublicProduct; picture?: string | null; lang: Locale; t: Say; saved: boolean; full: boolean; save: () => void; add: () => void;
}) {
  const id = "product-" + product.slug, href = "/product/" + product.slug;
  const off = product.originalHalalas > product.priceHalalas ? Math.round((1 - product.priceHalalas / product.originalHalalas) * 100) : 0;
  const closed = full || product.soldOut;
  return (
    <li className={css.card} data-testid="product-card">
      <div className={css.art}>
        <a href={href} tabIndex={-1} aria-hidden="true"><Picture src={picture} lazy instead={<ImageOff size={40} strokeWidth={1.2} />} /></a>
        {off > 0 && <p className={css.sale}>{t(`خصم ${off}%`, `${off}% off`)}</p>}
        <button type="button" className={css.like} aria-pressed={saved} aria-label={t("أضف إلى المفضلة", "Add to favourites")} aria-describedby={id} onClick={save}>
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5" /></svg>
        </button>
      </div>
      <div className={css.body}>
        <p className={css.stats}>{product.rating > 0 && <span className={css.rate}><Star /><span className="spoken">{t("التقييم", "Rating")}</span> {product.rating.toFixed(1)}</span>}
          {product.soldOut && <span>{t("نفد", "Sold out")}</span>}</p>
        <h3 id={id}><a href={href}>{inWords(product.name, lang)}</a></h3>
        <div className={css.buy}>
          <p><strong><bdi dir="ltr">{price(product.priceHalalas)}</bdi></strong>{off > 0 && <> <s><bdi dir="ltr">{price(product.originalHalalas)}</bdi></s></>}</p>
          <button type="button" className={css.add} aria-disabled={closed || undefined} aria-label={t("أضف إلى السلة", "Add to basket")} aria-describedby={id} onClick={() => { if (!closed) add(); }}><Plus /></button>
        </div>
      </div>
    </li>
  );
}

function Pages({ t, lang, page, pages, href }: { t: Say; lang: Locale; page: number; pages: number; href: (page: number) => string }) {
  return (
    <nav className={css.pages} aria-label={t("صفحات النتائج", "Result pages")}>
      {page > 1 && <Link href={href(page - 1)}><Way to={lang === "ar" ? "right" : "left"} />{t("السابق", "Previous")}</Link>}
      <ul>{pageNumbers(page, pages).map((n, i) => <li key={n || "dots" + i}>{!n ? <span aria-hidden="true">...</span>
        : n === page ? <span aria-current="page">{n}</span> : <Link href={href(n)}>{n}</Link>}</li>)}</ul>
      {page < pages && <Link href={href(page + 1)}>{t("التالي", "Next")}<Way to={lang === "ar" ? "left" : "right"} /></Link>}
    </nav>
  );
}

const line = { width: 20, height: 20, fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
const Way = ({ to }: { to: "left" | "right" }) => <svg viewBox="0 0 24 24" {...line} width={16} height={16}><path d={to === "left" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"} /></svg>;
const Plus = () => <svg viewBox="0 0 24 24" {...line}><path d="M5 12h14M12 5v14" /></svg>;
export const Glass = () => <svg viewBox="0 0 24 24" {...line}><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>;
export const Pin = () => <svg viewBox="0 0 24 24" {...line}><path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 0 1 16 0" /><circle cx="12" cy="10" r="3" /></svg>;
const Star = () => <svg viewBox="0 0 24 24" width="18" height="18" fill="#ffbe4c" aria-hidden="true"><path d="m12 2 3 6.3 6.9 1-5 4.8 1.2 6.9-6.1-3.3L5.900 21l1.200-6.900-5-4.800 6.900-1z" /></svg>;
